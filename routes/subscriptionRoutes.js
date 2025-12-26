import express from "express";
import { 
  getSubscriptionStatus, 
  createSubscriptionPaymentIntent, 
  confirmSubscriptionPayment,
  getPaymentHistory
} from "../controllers/subscriptionController.js";
import { authenticate, requireRole } from "../middleware/auth.js";

const router = express.Router();

// All subscription routes are protected and restricted to owners
router.use(authenticate);
router.use(requireRole("owner"));

router.get("/status", getSubscriptionStatus);
router.post("/create-payment-intent", createSubscriptionPaymentIntent);
router.post("/confirm-payment", confirmSubscriptionPayment);
router.get("/history", getPaymentHistory);

export default router;
