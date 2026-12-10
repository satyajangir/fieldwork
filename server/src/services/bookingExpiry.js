import { Booking } from '../models/index.js';
import { APPROVED_PAYMENT_WINDOW_HOURS } from '@fieldwork/shared/rental';
import { recordAuditLog } from './audit.js';

/**
 * Cancels Approved bookings whose payment was not completed within maxAgeMinutes (default 24 hours).
 */
export async function expireAbandonedBookings({
  maxAgeMinutes = APPROVED_PAYMENT_WINDOW_HOURS * 60,
} = {}) {
  const cutoff = new Date(Date.now() - maxAgeMinutes * 60_000);
  const filter = {
    status: 'Approved',
    paymentStatus: { $in: ['unpaid', 'pending', 'failed'] },
    $or: [
      { approvedAt: { $lt: cutoff } },
      { approvedAt: null, updatedAt: { $lt: cutoff } },
    ],
  };
  const candidates = await Booking.find(filter).select('_id equipmentName name').lean();
  if (!candidates.length) return { expiredCount: 0 };

  const result = await Booking.updateMany(
    { _id: { $in: candidates.map((b) => b._id) }, ...filter },
    {
      $set: {
        status: 'Cancelled',
        cancelledAt: new Date(),
        cancellationReason: `Expired: payment not completed within ${APPROVED_PAYMENT_WINDOW_HOURS} hours`,
      },
    }
  );
  const expiredCount = result.modifiedCount || 0;
  if (expiredCount > 0) {
    await recordAuditLog({
      actor: 'system',
      action: 'booking.expired_abandoned',
      entityType: 'booking',
      entityId: String(candidates[0]._id),
      summary: `Expired ${expiredCount} abandoned unpaid booking${expiredCount === 1 ? '' : 's'}`,
      details: {
        expiredCount,
        bookingIds: candidates.map((b) => String(b._id)),
      },
    });
  }
  return { expiredCount };
}
