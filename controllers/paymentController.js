import Stripe from "stripe";
import Appointment from "../models/appointment.js";
import { asyncHandler, AppError } from "../middleware/errorhandler.js";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

// Create payment intent for a booking
export const createPaymentIntent = asyncHandler(async (req, res) => {
  const { bookingId } = req.body;

  if (!bookingId) {
    throw new AppError("Booking ID is required", 400);
  }

  // Find the booking
  const booking = await Appointment.findById(bookingId)
    .populate("customerId", "name email")
    .populate("serviceId", "name price")
    .populate("salonId", "name");

  if (!booking) {
    throw new AppError("Booking not found", 404);
  }

  // Verify booking belongs to the user
  const bookingCustomerId = booking.customerId?._id 
    ? booking.customerId._id.toString() 
    : booking.customerId.toString();
  
  if (bookingCustomerId !== req.user._id.toString()) {
    throw new AppError("You can only pay for your own bookings", 403);
  }

  // Check if booking is in pending_payment status
  if (booking.status !== "pending_payment") {
    throw new AppError("This booking is not awaiting payment", 400);
  }

  // Check if payment has already been made
  if (booking.paymentStatus === "paid") {
    throw new AppError("This booking has already been paid", 400);
  }

  // Check if booking has expired
  if (booking.paymentExpiresAt && new Date() > booking.paymentExpiresAt) {
    booking.status = "expired";
    await booking.save();
    throw new AppError("This booking has expired. Please create a new booking.", 400);
  }

  // Calculate amount in smallest currency unit (cents for LKR)
  const amount = Math.round(booking.amount * 100);

  try {
    // Create Stripe payment intent
    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency: "lkr",
      metadata: {
        bookingId: booking._id.toString(),
        customerId: bookingCustomerId,
        salonId: booking.salonId._id ? booking.salonId._id.toString() : booking.salonId.toString(),
        serviceId: booking.serviceId._id ? booking.serviceId._id.toString() : booking.serviceId.toString(),
      },
      description: `Payment for ${booking.serviceId.name} at ${booking.salonId.name}`,
    });

    // Store payment intent ID in booking
    booking.stripePaymentId = paymentIntent.id;
    booking.paymentAmount = booking.amount;
    await booking.save();

    res.json({
      success: true,
      data: {
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
        amount: booking.amount,
      },
    });
  } catch (error) {
    console.error("Stripe payment intent creation error:", error);
    throw new AppError("Failed to create payment intent. Please try again.", 500);
  }
});

// Confirm payment (called after successful payment on frontend)
export const confirmPayment = asyncHandler(async (req, res) => {
  const { paymentIntentId, bookingId } = req.body;

  if (!paymentIntentId || !bookingId) {
    throw new AppError("Payment intent ID and booking ID are required", 400);
  }

  // Find the booking
  const booking = await Appointment.findById(bookingId);

  if (!booking) {
    throw new AppError("Booking not found", 404);
  }

  // Verify booking belongs to the user
  const bookingCustomerId = booking.customerId?._id 
    ? booking.customerId._id.toString() 
    : booking.customerId.toString();
  
  if (bookingCustomerId !== req.user._id.toString()) {
    throw new AppError("You can only confirm payment for your own bookings", 403);
  }

  try {
    // Retrieve payment intent from Stripe to verify
    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);

    if (paymentIntent.status === "succeeded") {
      // Update booking status
      booking.status = "pending"; // Changed from pending_payment to pending (awaiting salon acceptance)
      booking.paymentStatus = "paid";
      booking.paidAt = new Date();
      booking.stripePaymentId = paymentIntent.id;
      booking.paymentAmount = paymentIntent.amount / 100; // Convert back from cents
      await booking.save();

      const populatedBooking = await Appointment.findById(booking._id)
        .populate("customerId", "name email")
        .populate("serviceId", "name price duration")
        .populate("salonId", "name location");

      res.json({
        success: true,
        message: "Payment confirmed successfully",
        data: populatedBooking,
      });
    } else {
      throw new AppError("Payment has not been completed", 400);
    }
  } catch (error) {
    console.error("Payment confirmation error:", error);
    if (error instanceof AppError) throw error;
    throw new AppError("Failed to confirm payment. Please contact support.", 500);
  }
});

// Webhook handler for Stripe events
export const handleWebhook = asyncHandler(async (req, res) => {
  const sig = req.headers["stripe-signature"];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    console.error("Stripe webhook secret not configured");
    throw new AppError("Webhook configuration error", 500);
  }

  let event;

  try {
    // Verify webhook signature
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    console.error("Webhook signature verification failed:", err.message);
    throw new AppError(`Webhook Error: ${err.message}`, 400);
  }

  // Handle the event
  switch (event.type) {
    case "payment_intent.succeeded":
      const paymentIntent = event.data.object;
      await handlePaymentSuccess(paymentIntent);
      break;

    case "payment_intent.payment_failed":
      const failedPayment = event.data.object;
      await handlePaymentFailure(failedPayment);
      break;

    default:
      console.log(`Unhandled event type: ${event.type}`);
  }

  // Return a 200 response to acknowledge receipt of the event
  res.json({ received: true });
});

// Helper function to handle successful payment
async function handlePaymentSuccess(paymentIntent) {
  const bookingId = paymentIntent.metadata.bookingId;

  if (!bookingId) {
    console.error("No booking ID in payment intent metadata");
    return;
  }

  try {
    const booking = await Appointment.findById(bookingId);

    if (!booking) {
      console.error(`Booking not found: ${bookingId}`);
      return;
    }

    // Check if already processed (idempotency)
    if (booking.paymentStatus === "paid" && booking.stripePaymentId === paymentIntent.id) {
      console.log(`Payment already processed for booking: ${bookingId}`);
      return;
    }

    // Update booking
    booking.status = "pending"; // Awaiting salon acceptance
    booking.paymentStatus = "paid";
    booking.paidAt = new Date();
    booking.stripePaymentId = paymentIntent.id;
    booking.paymentAmount = paymentIntent.amount / 100;
    await booking.save();

    console.log(`Payment successful for booking: ${bookingId}`);

    // Create notification for customer
    const Notification = (await import("../models/notification.js")).default;
    await Notification.create({
      userId: booking.customerId,
      appointmentId: booking._id,
      type: "payment_successful",
      message: "Your payment was successful. Your booking is now pending salon confirmation.",
    });
  } catch (error) {
    console.error("Error handling payment success:", error);
  }
}

// Helper function to handle failed payment
async function handlePaymentFailure(paymentIntent) {
  const bookingId = paymentIntent.metadata.bookingId;

  if (!bookingId) {
    console.error("No booking ID in payment intent metadata");
    return;
  }

  try {
    const booking = await Appointment.findById(bookingId);

    if (!booking) {
      console.error(`Booking not found: ${bookingId}`);
      return;
    }

    // Update booking
    booking.paymentStatus = "failed";
    await booking.save();

    console.log(`Payment failed for booking: ${bookingId}`);

    // Create notification for customer
    const Notification = (await import("../models/notification.js")).default;
    await Notification.create({
      userId: booking.customerId,
      appointmentId: booking._id,
      type: "payment_failed",
      message: "Your payment failed. Please try again or contact support.",
    });
  } catch (error) {
    console.error("Error handling payment failure:", error);
  }
}
