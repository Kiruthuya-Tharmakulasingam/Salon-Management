import mongoose from "mongoose";
import Subscription from "./models/Subscription.js";
import Appointment from "./models/appointment.js";
import Salon from "./models/salon.js";
import dotenv from "dotenv";

dotenv.config();

async function testSubscriptionLogic() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("Connected to MongoDB");

    const salon = await Salon.findOne();
    if (!salon) {
      console.log("No salon found to test");
      return;
    }

    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();

    const startOfMonth = new Date(year, month - 1, 1);
    const endOfMonth = new Date(year, month, 0, 23, 59, 59);

    const bookingCount = await Appointment.countDocuments({
      salonId: salon._id,
      createdAt: { $gte: startOfMonth, $lte: endOfMonth },
      status: { $nin: ["cancelled", "expired"] },
    });

    console.log(`Salon: ${salon.name}`);
    console.log(`Current Month: ${month}/${year}`);
    console.log(`Booking Count: ${bookingCount}`);
    console.log(`Expected Fee: Rs. ${bookingCount * 50}`);

    // Check if subscription record exists
    const sub = await Subscription.findOne({ salonId: salon._id, month, year });
    if (sub) {
      console.log("Subscription record found:");
      console.log(`- Amount: Rs. ${sub.totalAmount}`);
      console.log(`- Status: ${sub.status}`);
    } else {
      console.log("No subscription record found for this month yet.");
    }

  } catch (error) {
    console.error("Test failed:", error);
  } finally {
    await mongoose.disconnect();
  }
}

testSubscriptionLogic();
