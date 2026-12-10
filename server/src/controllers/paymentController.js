import { canPayOnline, hasPermission } from '@fieldwork/shared/rental';
import { recordCollection } from '../services/paymentHistory.js';
import crypto from 'node:crypto';
import { z } from 'zod';
import { Booking } from '../models/index.js';
import { id } from '../validation/schemas.js';
import {
  getRazorpayClient,
  getRazorpayKeyId,
  getRazorpayKeySecret,
} from '../config/razorpay.js';
import { recordAuditLog } from '../services/audit.js';
import { cancelUnfulfillablePendingBookings } from './bookingController.js';

const createOrderInput = z
  .object({
    bookingId: id.optional(),
    bookingIds: z.array(id).min(1).max(20).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.bookingId || data.bookingIds?.length), {
    message: 'Provide bookingId or bookingIds.',
  });

const verifyPaymentInput = z
  .object({
    bookingId: id,
    razorpay_order_id: z.string().trim().min(1, 'Missing Razorpay order ID.'),
    razorpay_payment_id: z.string().trim().min(1, 'Missing Razorpay payment ID.'),
    razorpay_signature: z.string().trim().min(1, 'Missing Razorpay signature.'),
  })
  .strict();

function signaturesMatch(payload, signature, secret) {
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signature, 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

function canAccessBooking(req, booking) {
  if (req.user) return hasPermission(req.user.role, 'bookings:billing');
  if (
    req.session?.customerId &&
    booking?.customerId &&
    String(booking.customerId) === String(req.session.customerId)
  ) {
    return true;
  }
  return false;
}

/**
 * Issues a full Razorpay refund for a paid booking, falling back to refund_pending on error.
 */
export async function refundBookingPayment(
  booking,
  { actor = 'system', razorpayClient } = {}
) {
  if (
    !booking ||
    !['paid', 'refund_pending'].includes(booking.paymentStatus) ||
    !booking.razorpayPaymentId
  ) {
    return { refunded: false };
  }
  const refundAmount = booking.paidAmountCents || booking.totalCents;
  if (!Number.isInteger(refundAmount) || refundAmount <= 0) {
    return { refunded: false };
  }
  try {
    const client = razorpayClient || getRazorpayClient();
    const prior = booking.priorCollections || [];
    for (const receipt of prior) {
      if (receipt.paymentId && !receipt.refundId) {
        const refund = await client.payments.refund(receipt.paymentId, {
          amount: receipt.amount,
          notes: { bookingId: String(booking._id) },
        });
        receipt.refundId = refund.id;
        await booking.save();
      }
    }
    const lastAmount =
      refundAmount - prior.reduce((sum, receipt) => sum + receipt.amount, 0);
    const refund = await client.payments.refund(booking.razorpayPaymentId, {
      amount: lastAmount,
      notes: { bookingId: String(booking._id) },
    });
    booking.paymentStatus = 'refunded';
    booking.razorpayRefundId = refund.id;
    booking.refundedAt = new Date();
    booking.refundError = undefined;
    await booking.save();

    await recordAuditLog({
      actor,
      action: 'booking.payment_refunded',
      entityType: 'booking',
      entityId: booking._id,
      summary: `Refunded Razorpay payment ${booking.razorpayPaymentId} for ${booking.equipmentName || 'equipment'}`,
      details: {
        razorpayPaymentId: booking.razorpayPaymentId,
        razorpayRefundId: refund.id,
        amountCents: booking.totalCents,
      },
    });

    return { refunded: true, refundId: refund.id };
  } catch (err) {
    const message = err.error?.description || err.message || 'Refund failed.';
    booking.paymentStatus = 'refund_pending';
    booking.refundError = message;
    await booking.save();

    await recordAuditLog({
      actor,
      action: 'booking.payment_refund_failed',
      entityType: 'booking',
      entityId: booking._id,
      summary: `Refund failed for ${booking.equipmentName || 'equipment'}: ${message}`,
      details: {
        razorpayPaymentId: booking.razorpayPaymentId,
        error: message,
      },
    });

    return { refunded: false, pending: true, error: message };
  }
}

export async function retryBookingRefund(req, res) {
  const booking = await Booking.findById(id.parse(req.params.id));
  if (!booking) {
    return res.status(404).json({ error: 'Booking not found.' });
  }
  if (booking.paymentStatus !== 'refund_pending') {
    return res.status(409).json({ error: 'Booking does not have a pending refund.' });
  }
  const result = await refundBookingPayment(booking, {
    actor: req.user?.email || 'admin',
    razorpayClient: req.app?.locals?.razorpayClient,
  });
  if (result.refunded) {
    return res.json({
      ok: true,
      paymentStatus: 'refunded',
      refundId: result.refundId,
    });
  }
  return res.status(502).json({ error: result.error || 'Refund retry failed.' });
}

/**
 * Factory for Razorpay payment handlers; accepts an optional client override for tests.
 */
export function createPaymentController({ razorpayClient } = {}) {
  async function createOrder(req, res) {
    const parsed = createOrderInput.parse(req.body);
    const targetIds = Array.from(
      new Set(parsed.bookingIds?.length ? parsed.bookingIds : [parsed.bookingId])
    );

    const bookings = await Booking.find({ _id: { $in: targetIds } });
    if (bookings.length !== targetIds.length) {
      return res.status(404).json({ error: 'Booking not found.' });
    }
    for (const booking of bookings) {
      if (!canAccessBooking(req, booking)) {
        return res
          .status(403)
          .json({ error: 'You do not have permission to pay for this booking.' });
      }
      if (booking.status === 'Pending') {
        return res.status(409).json({
          error: 'Your request must be approved by an admin before payment.',
        });
      }
      if (!canPayOnline(booking)) {
        return res
          .status(409)
          .json({ error: 'This booking has no payable approved balance.' });
      }
      const amountDue = Math.max(
        0,
        (booking.totalCents || 0) - (booking.paidAmountCents || 0)
      );
      if (!Number.isInteger(amountDue) || amountDue <= 0) {
        return res.status(400).json({ error: 'Invalid booking amount.' });
      }
    }

    const totalAmount = bookings.reduce(
      (sum, b) => sum + Math.max(0, (b.totalCents || 0) - (b.paidAmountCents || 0)),
      0
    );

    try {
      const client = razorpayClient || getRazorpayClient();
      const order = await client.orders.create({
        amount: totalAmount,
        currency: 'INR',
        receipt: String(bookings[0]._id),
        notes: {
          bookingIds: targetIds.join(','),
          equipmentNames: bookings
            .map((b) => b.equipmentName || '')
            .filter(Boolean)
            .join(', ')
            .slice(0, 200),
        },
      });

      await Booking.updateMany(
        { _id: { $in: targetIds } },
        { $set: { razorpayOrderId: order.id, paymentStatus: 'pending' } }
      );

      return res.status(201).json({
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId: getRazorpayKeyId(),
        bookingId: bookings[0]._id,
        bookingIds: targetIds,
      });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 502;
      return res.status(status).json({
        error: err.error?.description || err.message || 'Unable to create payment order.',
      });
    }
  }

  async function verifyPayment(req, res) {
    const { bookingId, razorpay_order_id, razorpay_payment_id, razorpay_signature } =
      verifyPaymentInput.parse(req.body);

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ error: 'Booking not found.' });
    }
    if (!canAccessBooking(req, booking)) {
      return res
        .status(403)
        .json({ error: 'You do not have permission to verify this payment.' });
    }

    if (
      ['paid', 'refunded', 'refund_pending'].includes(booking.paymentStatus) &&
      booking.razorpayPaymentId === razorpay_payment_id
    ) {
      return res.json({
        ok: true,
        bookingId: booking._id,
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        razorpayPaymentId: booking.razorpayPaymentId,
        paidAt: booking.paidAt,
      });
    }

    if (!booking.razorpayOrderId || booking.razorpayOrderId !== razorpay_order_id) {
      return res.status(400).json({ error: 'Order ID does not match this booking.' });
    }

    const secret = getRazorpayKeySecret();
    if (!secret) {
      return res
        .status(503)
        .json({ error: 'Razorpay payment gateway is not configured.' });
    }

    if (
      !signaturesMatch(
        `${razorpay_order_id}|${razorpay_payment_id}`,
        razorpay_signature,
        secret
      )
    ) {
      if (booking.paymentStatus !== 'paid') {
        booking.paymentStatus = 'failed';
        await booking.save();
      }
      return res.status(400).json({ error: 'Payment signature verification failed.' });
    }

    const relatedBookings = await Booking.find({
      $or: [{ _id: booking._id }, { razorpayOrderId: razorpay_order_id }],
    });
    const paidAt = new Date();
    let expiredCancelled = false;
    for (const item of relatedBookings) {
      item.paymentStatus = 'paid';
      recordCollection(item, paidAt);
      item.razorpayOrderId = razorpay_order_id;
      item.razorpayPaymentId = razorpay_payment_id;
      item.razorpaySignature = razorpay_signature;
      if (item.status === 'Pending' || item.status === 'Approved') {
        item.status = 'Confirmed';
        await item.save();
        await cancelUnfulfillablePendingBookings(item.equipment, item.bookedDays, {
          actor: booking.email || 'customer',
          excludeBookingId: item._id,
        });
      } else if (item.status === 'Cancelled') {
        expiredCancelled = true;
        await item.save();
        await refundBookingPayment(item, {
          actor: 'system:expiry_race',
          razorpayClient,
        });
      } else {
        await item.save();
      }
    }

    if (expiredCancelled) {
      return res.status(409).json({
        error: 'Booking expired before payment completed; payment has been refunded.',
      });
    }

    await recordAuditLog({
      actor: booking.email || 'customer',
      action: 'booking.payment_verified',
      entityType: 'booking',
      entityId: booking._id,
      summary:
        relatedBookings.length > 1
          ? `Verified Razorpay payment for ${relatedBookings.length} equipment bookings`
          : `Verified Razorpay payment for ${booking.equipmentName || 'equipment'}`,
      details: {
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        amountCents: relatedBookings.reduce((sum, b) => sum + (b.totalCents || 0), 0),
        bookingCount: relatedBookings.length,
      },
    });

    return res.json({
      ok: true,
      bookingId: booking._id,
      bookingIds: relatedBookings.map((b) => b._id),
      status: relatedBookings[0]?.status || 'Confirmed',
      paymentStatus: 'paid',
      razorpayPaymentId: razorpay_payment_id,
      paidAt,
    });
  }

  async function getPaymentStatus(req, res) {
    const bookingId = id.parse(req.params.bookingId);
    const booking = await Booking.findById(bookingId)
      .select(
        'customerId status paymentStatus totalCents razorpayOrderId razorpayPaymentId paidAt razorpayRefundId refundedAt'
      )
      .lean();
    if (!booking) {
      return res.status(404).json({ error: 'Booking not found.' });
    }
    if (!canAccessBooking(req, booking)) {
      return res
        .status(403)
        .json({ error: 'You do not have permission to view this payment.' });
    }
    return res.json({
      bookingId: booking._id,
      status: booking.status,
      paymentStatus: booking.paymentStatus || 'unpaid',
      totalCents: booking.totalCents,
      razorpayOrderId: booking.razorpayOrderId || null,
      razorpayPaymentId: booking.razorpayPaymentId || null,
      paidAt: booking.paidAt || null,
      razorpayRefundId: booking.razorpayRefundId || null,
      refundedAt: booking.refundedAt || null,
    });
  }

  async function handleWebhook(req, res) {
    const signature = req.get('x-razorpay-signature');
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || getRazorpayKeySecret();
    if (!secret) {
      return res
        .status(503)
        .json({ error: 'Razorpay webhook secret is not configured.' });
    }
    const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    if (!signature || !signaturesMatch(raw, signature, secret)) {
      return res.status(400).json({ error: 'Invalid webhook signature.' });
    }

    const event = req.body?.event;
    const payment = req.body?.payload?.payment?.entity;
    const orderId = payment?.order_id;
    const paymentId = payment?.id;

    if (orderId && event === 'payment.captured') {
      const bookings = await Booking.find({ razorpayOrderId: orderId });
      const paidAt = new Date();
      for (const b of bookings) {
        if (['paid', 'refunded', 'refund_pending'].includes(b.paymentStatus)) continue;
        b.paymentStatus = 'paid';
        recordCollection(b, paidAt);
        b.razorpayPaymentId = paymentId;
        if (b.status === 'Pending' || b.status === 'Approved') {
          b.status = 'Confirmed';
          await b.save();
          await cancelUnfulfillablePendingBookings(b.equipment, b.bookedDays, {
            actor: 'razorpay:webhook',
            excludeBookingId: b._id,
          });
        } else if (b.status === 'Cancelled') {
          await b.save();
          await refundBookingPayment(b, {
            actor: 'system:expiry_race',
            razorpayClient,
          });
        } else {
          await b.save();
        }
      }
    } else if (orderId && event === 'payment.failed') {
      await Booking.updateMany(
        { razorpayOrderId: orderId, paymentStatus: { $ne: 'paid' } },
        { $set: { paymentStatus: 'failed' } }
      );
    }

    return res.json({ ok: true });
  }

  return { createOrder, verifyPayment, getPaymentStatus, handleWebhook };
}
