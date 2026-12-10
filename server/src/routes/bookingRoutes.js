import { Router } from 'express';
import { createBatchBooking, createBooking } from '../controllers/bookingController.js';
import { requireCustomerOrStaff } from '../middleware/requireAdmin.js';

export function createBookingRoutes(bookingLimiter) {
  const router = Router();
  router.post('/', requireCustomerOrStaff, bookingLimiter, createBooking);
  router.post('/batch', requireCustomerOrStaff, bookingLimiter, createBatchBooking);
  return router;
}
