import mongoose from "mongoose";

const subscriptionSchema = new mongoose.Schema(
  {
    salonId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Salon",
      required: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    month: {
      type: Number,
      required: true,
    },
    year: {
      type: Number,
      required: true,
    },
    bookingCount: {
      type: Number,
      default: 0,
    },
    pricePerBooking: {
      type: Number,
      required: true,
      default: 120, // Default price in LKR
    },
    totalAmount: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "paid", "failed"],
      default: "pending",
    },
    paymentDate: {
      type: Date,
    },
    stripePaymentIntentId: {
      type: String,
    },
    billingCycleStart: {
      type: Date,
      required: true,
    },
    billingCycleEnd: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

// Ensure one subscription record per salon per month
subscriptionSchema.index({ salonId: 1, month: 1, year: 1 }, { unique: true });

export default mongoose.model("Subscription", subscriptionSchema);
