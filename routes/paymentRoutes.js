import express from "express";
import { 
  createPaymentIntent, 
  confirmPayment, 
  handleWebhook 
} from "../controllers/paymentController.js";
import { authenticate } from "../middleware/auth.js";

const router = express.Router();

// Create payment intent (authenticated)
router.post("/create-intent", authenticate, createPaymentIntent);

// Confirm payment (authenticated)
router.post("/confirm", authenticate, confirmPayment);

// Stripe webhook (public, but signature verified in controller)
router.post("/webhook", express.raw({ type: "application/json" }), handleWebhook);

export default router;
