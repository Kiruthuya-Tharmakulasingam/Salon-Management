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
// Note: Raw body middleware is registered in app.js before express.json()
router.post("/webhook", handleWebhook);

export default router;
