import Stripe from "stripe";
import Subscription from "../models/Subscription.js";
import Salon from "../models/salon.js";
import Appointment from "../models/appointment.js";
import { asyncHandler, AppError } from "../middleware/errorhandler.js";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const PRICE_PER_BOOKING = 120; // LKR 120 per booking

// Get current month's subscription status and fee
export const getSubscriptionStatus = asyncHandler(async (req, res) => {
  const salon = await Salon.findOne({ ownerId: req.user._id });

  if (!salon) {
    throw new AppError("Salon not found for this owner", 404);
  }

  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();

  // Get booking count for the current month
  const startOfMonth = new Date(year, month - 1, 1);
  const endOfMonth = new Date(year, month, 0, 23, 59, 59);

  const bookingCount = await Appointment.countDocuments({
    salonId: salon._id,
    createdAt: { $gte: startOfMonth, $lte: endOfMonth },
    status: { $nin: ["cancelled", "expired"] }, // Only count valid bookings
  });

  const totalAmount = bookingCount * PRICE_PER_BOOKING;

  // Find or create subscription record for this month
  let subscription = await Subscription.findOne({
    salonId: salon._id,
    month,
    year,
  });

  if (!subscription) {
    subscription = await Subscription.create({
      salonId: salon._id,
      ownerId: req.user._id,
      month,
      year,
      bookingCount,
      pricePerBooking: PRICE_PER_BOOKING,
      totalAmount,
      billingCycleStart: startOfMonth,
      billingCycleEnd: endOfMonth,
    });
  } else {
    // Update booking count and amount if not paid yet
    if (subscription.status !== "paid") {
      subscription.bookingCount = bookingCount;
      subscription.totalAmount = totalAmount;
      await subscription.save();
    }
  }

  res.json({
    success: true,
    data: {
      salon,
      subscription,
      pricing: {
        pricePerBooking: PRICE_PER_BOOKING,
      },
    },
  });
});

// Create payment intent for subscription
export const createSubscriptionPaymentIntent = asyncHandler(async (req, res) => {
  const { subscriptionId } = req.body;

  const subscription = await Subscription.findById(subscriptionId).populate("salonId");

  if (!subscription) {
    throw new AppError("Subscription record not found", 404);
  }

  if (subscription.ownerId.toString() !== req.user._id.toString()) {
    throw new AppError("Unauthorized access to this subscription", 403);
  }

  if (subscription.status === "paid") {
    throw new AppError("Subscription is already paid", 400);
  }

  if (subscription.totalAmount <= 0) {
    throw new AppError("No amount due for this month", 400);
  }

  // Calculate amount in cents for Stripe
  const amount = Math.round(subscription.totalAmount * 100);

  try {
    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency: "lkr",
      metadata: {
        subscriptionId: subscription._id.toString(),
        salonId: subscription.salonId._id.toString(),
        ownerId: req.user._id.toString(),
        type: "subscription_payment",
      },
      description: `Subscription payment for ${subscription.salonId.name} - ${subscription.month}/${subscription.year}`,
    });

    subscription.stripePaymentIntentId = paymentIntent.id;
    await subscription.save();

    res.json({
      success: true,
      data: {
        clientSecret: paymentIntent.client_secret,
        amount: subscription.totalAmount,
      },
    });
  } catch (error) {
    console.error("Stripe payment intent error:", error);
    throw new AppError("Failed to create payment intent", 500);
  }
});

// Confirm subscription payment
export const confirmSubscriptionPayment = asyncHandler(async (req, res) => {
  const { paymentIntentId, subscriptionId } = req.body;

  const subscription = await Subscription.findById(subscriptionId);

  if (!subscription) {
    throw new AppError("Subscription record not found", 404);
  }

  try {
    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);

    if (paymentIntent.status === "succeeded") {
      subscription.status = "paid";
      subscription.paymentDate = new Date();
      await subscription.save();

      // Update salon subscription status
      const salon = await Salon.findById(subscription.salonId);
      if (salon) {
        salon.subscriptionStatus = "active";
        // Set expiry to 1 month from now
        const expiryDate = new Date();
        expiryDate.setMonth(expiryDate.getMonth() + 1);
        salon.subscriptionExpiresAt = expiryDate;
        salon.lastSubscriptionPaymentDate = new Date();
        await salon.save();
      }

      res.json({
        success: true,
        message: "Subscription payment confirmed successfully",
        data: subscription,
      });
    } else {
      throw new AppError("Payment not completed", 400);
    }
  } catch (error) {
    console.error("Payment confirmation error:", error);
    throw new AppError("Failed to confirm payment", 500);
  }
});

// Get payment history
export const getPaymentHistory = asyncHandler(async (req, res) => {
  const salon = await Salon.findOne({ ownerId: req.user._id });

  if (!salon) {
    throw new AppError("Salon not found", 404);
  }

  const history = await Subscription.find({
    salonId: salon._id,
    status: "paid",
  }).sort({ year: -1, month: -1 });

  res.json({
    success: true,
    data: history,
  });
});
