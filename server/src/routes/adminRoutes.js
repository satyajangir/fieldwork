import { Router } from 'express';
import { createAuthController } from '../controllers/authController.js';
import {
  listBookings,
  exportBookingsCsv,
  createAdminBooking,
  updateBookingStatus,
  updateBookingBilling,
  markBookingPaid,
} from '../controllers/bookingController.js';
import { retryBookingRefund } from '../controllers/paymentController.js';
import { listAuditLogs } from '../controllers/auditController.js';
import {
  dashboardOverview,
  rentalReport,
  reportSchedule,
} from '../controllers/reportController.js';
import {
  createEquipment,
  updateEquipment,
  deleteEquipment,
} from '../controllers/equipmentController.js';
import {
  listUsers,
  createUser,
  updateUser,
  deleteUser,
} from '../controllers/userController.js';
import {
  listAdminReviews,
  moderateReview,
  deleteAdminReview,
  listBlockedWords,
  addBlockedWord,
  deleteBlockedWord,
} from '../controllers/reviewController.js';
import {
  listAdminServiceZones,
  createServiceZone,
  updateServiceZone,
  deleteServiceZone,
} from '../controllers/serviceZoneController.js';
import { requireAuth, requirePermission } from '../middleware/requireAdmin.js';
import { createEquipmentUpload } from '../middleware/upload.js';

export function createAdminRoutes({
  adminEmail,
  adminPasswordHash,
  production,
  loginLimiter,
  uploadsDir,
}) {
  const router = Router();
  const auth = createAuthController({ adminEmail, adminPasswordHash, production });
  const uploadEquipmentImage = createEquipmentUpload(uploadsDir);

  router.post('/login', loginLimiter, auth.login);
  router.get('/session', requireAuth, auth.getSession);
  router.post('/logout', requireAuth, auth.logout);
  router.patch('/profile', requireAuth, auth.updateProfile);
  router.post('/change-password', requireAuth, loginLimiter, auth.changePassword);

  router.get('/bookings', requireAuth, requirePermission('bookings:read'), listBookings);
  router.post(
    '/bookings',
    requireAuth,
    requirePermission('bookings:create'),
    createAdminBooking
  );
  router.get(
    '/bookings/export',
    requireAuth,
    requirePermission('bookings:export'),
    exportBookingsCsv
  );
  router.patch(
    '/bookings/:id',
    requireAuth,
    requirePermission('bookings:write'),
    updateBookingStatus
  );
  router.patch(
    '/bookings/:id/billing',
    requireAuth,
    requirePermission('bookings:billing'),
    updateBookingBilling
  );
  router.post(
    '/bookings/:id/mark-paid',
    requireAuth,
    requirePermission('bookings:billing'),
    markBookingPaid
  );
  router.post(
    '/bookings/:id/retry-refund',
    requireAuth,
    requirePermission('bookings:billing'),
    retryBookingRefund
  );

  router.get('/audit-logs', requireAuth, requirePermission('audit:read'), listAuditLogs);
  router.get(
    '/reports/schedule',
    requireAuth,
    requirePermission('reports:read'),
    reportSchedule
  );
  router.get(
    '/dashboard',
    requireAuth,
    requirePermission('reports:read'),
    dashboardOverview
  );
  router.get('/reports', requireAuth, requirePermission('reports:read'), rentalReport);

  router.post(
    '/equipment',
    requireAuth,
    requirePermission('equipment:write'),
    uploadEquipmentImage,
    createEquipment(uploadsDir)
  );
  router.patch(
    '/equipment/:id',
    requireAuth,
    requirePermission('equipment:write'),
    uploadEquipmentImage,
    updateEquipment(uploadsDir)
  );
  router.delete(
    '/equipment/:id',
    requireAuth,
    requirePermission('equipment:delete'),
    deleteEquipment(uploadsDir)
  );

  router.get('/users', requireAuth, requirePermission('users:manage'), listUsers);
  router.post('/users', requireAuth, requirePermission('users:manage'), createUser);
  router.patch('/users/:id', requireAuth, requirePermission('users:manage'), updateUser);
  router.delete('/users/:id', requireAuth, requirePermission('users:manage'), deleteUser);

  router.get(
    '/reviews',
    requireAuth,
    requirePermission('reviews:read'),
    listAdminReviews
  );
  router.patch(
    '/reviews/:id',
    requireAuth,
    requirePermission('reviews:write'),
    moderateReview
  );
  router.delete(
    '/reviews/:id',
    requireAuth,
    requirePermission('reviews:write'),
    deleteAdminReview
  );
  router.get(
    '/blocked-words',
    requireAuth,
    requirePermission('reviews:read'),
    listBlockedWords
  );
  router.post(
    '/blocked-words',
    requireAuth,
    requirePermission('reviews:write'),
    addBlockedWord
  );
  router.delete(
    '/blocked-words/:id',
    requireAuth,
    requirePermission('reviews:write'),
    deleteBlockedWord
  );

  router.get(
    '/service-zones',
    requireAuth,
    requirePermission('equipment:read'),
    listAdminServiceZones
  );
  router.post(
    '/service-zones',
    requireAuth,
    requirePermission('equipment:write'),
    createServiceZone
  );
  router.patch(
    '/service-zones/:id',
    requireAuth,
    requirePermission('equipment:write'),
    updateServiceZone
  );
  router.delete(
    '/service-zones/:id',
    requireAuth,
    requirePermission('equipment:write'),
    deleteServiceZone
  );

  return router;
}
