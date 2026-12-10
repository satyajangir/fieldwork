import { Router } from 'express';
import { createPaymentController } from '../controllers/paymentController.js';
import { requireCustomerOrStaff } from '../middleware/requireAdmin.js';

export function createPaymentRoutes(paymentLimiter, options = {}) {
  const router = Router();
  const { createOrder, verifyPayment, getPaymentStatus, handleWebhook } =
    createPaymentController(options);

  router.post('/create-order', requireCustomerOrStaff, paymentLimiter, createOrder);
  router.post('/verify', requireCustomerOrStaff, paymentLimiter, verifyPayment);
  router.post('/webhook', handleWebhook);
  router.get('/:bookingId', requireCustomerOrStaff, getPaymentStatus);

  return router;
}
