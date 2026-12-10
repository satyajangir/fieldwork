import { stockHoldingStatuses } from '@fieldwork/shared/rental';
import { recordCollection } from '../services/paymentHistory.js';
import { attentionFilters } from '../services/reportMetrics.js';
import { z } from 'zod';
import { inspectionHold } from '../services/inspection.js';
import { Equipment, Booking } from '../models/index.js';
import {
  today,
  attentionLabels,
  rentalDays,
  bookedDates,
  statuses,
  canTransitionStatus,
  MAX_PENDING_REQUESTS_PER_PRODUCT,
} from '@fieldwork/shared/rental';
import { id, bookingInput } from '../validation/schemas.js';
import { recordAuditLog } from '../services/audit.js';
import { checkServiceArea } from '../services/serviceZones.js';
import { refundBookingPayment } from './paymentController.js';

import { withEquipmentLock } from '../services/equipmentLock.js';

async function reserveBooking(input, { status = 'Pending' } = {}) {
  if (input.lat != null && input.lng != null) {
    const areaCheck = await checkServiceArea({ lat: input.lat, lng: input.lng });
    if (!areaCheck.allowed) {
      const err = new Error(areaCheck.message);
      err.status = 400;
      throw err;
    }
  }
  const totalDays = rentalDays(input.startDate, input.endDate);
  if (input.startDate < today() || input.endDate > bookedDates(today(), 366).at(-1)) {
    const err = new Error(
      'Choose dates within the next year, starting today or later (IST).'
    );
    err.status = 400;
    throw err;
  }

  return withEquipmentLock(input.equipmentId, async () => {
    const equipment = await Equipment.findById(input.equipmentId).lean();
    if (!equipment) {
      const err = new Error('Equipment not found.');
      err.status = 404;
      throw err;
    }

    const days = bookedDates(input.startDate, totalDays);
    const maintenanceSet = new Set(equipment.maintenanceDates || []);
    if (days.some((d) => maintenanceSet.has(d))) {
      const err = new Error(
        'This equipment is scheduled for maintenance on one or more selected days.'
      );
      err.status = 409;
      throw err;
    }
    const stock = (equipment.quantity ?? 1) - (await inspectionHold(equipment._id));
    const overlapping = await Booking.find({
      equipment: equipment._id,
      status: { $in: stockHoldingStatuses },
      bookedDays: { $in: days },
    })
      .select('bookedDays units -_id')
      .lean();

    const daySet = new Set(days);
    const counts = new Map();
    for (const b of overlapping) {
      const units = b.units ?? 1;
      for (const day of b.bookedDays || []) {
        if (!daySet.has(day)) continue;
        const used = (counts.get(day) || 0) + units;
        if (used + input.units > stock) {
          const err = new Error(
            'Not enough units available for one or more selected days. Choose fewer units or another date range.'
          );
          err.status = 409;
          throw err;
        }
        counts.set(day, used);
      }
    }
    if (input.units > stock) {
      const err = new Error(
        `Only ${stock} unit${stock === 1 ? '' : 's'} available for this equipment.`
      );
      err.status = 409;
      throw err;
    }

    if (status === 'Pending') {
      const pendingOverlapping = await Booking.find({
        equipment: equipment._id,
        status: 'Pending',
        bookedDays: { $in: days },
      })
        .select('customerId email -_id')
        .lean();

      const requesterKey = input.customerId
        ? `cid:${String(input.customerId)}`
        : `email:${String(input.email || '')
            .trim()
            .toLowerCase()}`;
      const distinctRequesters = new Set();
      for (const p of pendingOverlapping) {
        const key = p.customerId
          ? `cid:${String(p.customerId)}`
          : `email:${String(p.email || '')
              .trim()
              .toLowerCase()}`;
        if (key && key === requesterKey) {
          const err = new Error(
            'You already have a pending request for this equipment on these dates.'
          );
          err.status = 409;
          throw err;
        }
        if (key) distinctRequesters.add(key);
      }
      if (distinctRequesters.size >= MAX_PENDING_REQUESTS_PER_PRODUCT) {
        const err = new Error(
          `Request queue is full (maximum ${MAX_PENDING_REQUESTS_PER_PRODUCT} customers can request this equipment for these dates).`
        );
        err.status = 409;
        throw err;
      }
    }

    return Booking.create({
      ...input,
      equipment: equipment._id,
      equipmentName: equipment.name,
      totalDays,
      units: input.units,
      dailyRateCents: equipment.dailyRateCents,
      totalCents: totalDays * equipment.dailyRateCents * input.units,
      bookedDays: days,
      status,
      ...(input.address ? { delivery: { address: input.address } } : {}),
    });
  });
}

const deliveryInput = bookingInput.extend({
  address: z.string().trim().min(1, 'Enter a delivery address.').max(300),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export async function createBooking(req, res) {
  const input = deliveryInput.parse(req.body);
  try {
    const booking = await reserveBooking({
      ...input,
      customerId: req.session?.customerId,
    });
    res.status(201).json({
      id: booking._id,
      status: booking.status,
      totalCents: booking.totalCents,
      totalDays: booking.totalDays,
      units: booking.units,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}

const batchBookingInput = deliveryInput
  .omit({ equipmentId: true, startDate: true, endDate: true, units: true })
  .extend({
    items: z
      .array(
        z
          .object({
            equipmentId: id,
            startDate: bookingInput.shape.startDate,
            endDate: bookingInput.shape.endDate,
            units: bookingInput.shape.units,
          })
          .strict()
      )
      .min(1, 'Cart is empty.')
      .max(20, 'Maximum 20 items per checkout.'),
  })
  .strict();

export async function createBatchBooking(req, res) {
  const { items, ...customer } = batchBookingInput.parse(req.body);
  const created = [];
  try {
    for (const item of items) {
      const booking = await reserveBooking({
        ...customer,
        ...item,
        customerId: req.session?.customerId,
      });
      created.push(booking);
    }
    const totalCents = created.reduce((sum, b) => sum + (b.totalCents || 0), 0);
    res.status(201).json({
      bookings: created.map((b) => ({
        id: b._id,
        equipmentName: b.equipmentName,
        startDate: b.startDate,
        endDate: b.endDate,
        status: b.status,
        totalCents: b.totalCents,
        totalDays: b.totalDays,
        units: b.units,
      })),
      totalCents,
    });
  } catch (err) {
    if (created.length > 0) {
      await Booking.deleteMany({ _id: { $in: created.map((b) => b._id) } });
    }
    if (err.status) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}

export async function createAdminBooking(req, res) {
  const input = bookingInput.parse(req.body);
  try {
    const booking = await reserveBooking(input, { status: 'Confirmed' });
    await recordAuditLog({
      actor: req.user?.email || 'admin',
      action: 'booking.created_by_staff',
      entityType: 'booking',
      entityId: booking._id,
      summary: `Created walk-in booking for ${booking.equipmentName} (${booking.name})`,
      details: {
        equipmentName: booking.equipmentName,
        customer: booking.name,
        startDate: booking.startDate,
        endDate: booking.endDate,
        units: booking.units ?? 1,
      },
    });
    res.status(201).json({
      id: booking._id,
      status: booking.status,
      totalCents: booking.totalCents,
      totalDays: booking.totalDays,
      units: booking.units,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}
const bookingQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    status: z.enum(statuses).optional(),
    q: z.string().trim().max(80).optional().default(''),
    startDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use valid calendar dates.')
      .optional(),
    endDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use valid calendar dates.')
      .optional(),
    equipmentId: id.optional(),
    attention: z.enum(Object.keys(attentionLabels)).optional(),
    todayFilter: z.enum(['pickups', 'returns', 'overdue']).optional(),
    sort: z.enum(['newest', 'oldest', 'start_asc', 'total_desc', 'total_asc']).optional(),
  })
  .strict();

const BOOKING_SORTS = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  start_asc: { startDate: 1, _id: -1 },
  total_desc: { totalCents: -1, _id: -1 },
  total_asc: { totalCents: 1, _id: -1 },
};

function buildBookingFilter({
  status,
  q,
  startDate,
  endDate,
  todayFilter,
  attention,
  equipmentId,
}) {
  const filter = {};
  if (equipmentId) filter.equipment = equipmentId;
  if (status) filter.status = status;
  if (todayFilter === 'pickups') {
    filter.startDate = today();
  } else if (todayFilter === 'returns') {
    filter.endDate = today();
  } else if (todayFilter === 'overdue') {
    filter.endDate = { $lt: today() };
    if (!status) filter.status = 'Confirmed';
  } else {
    if (startDate) filter.endDate = { $gte: startDate };
    if (endDate) filter.startDate = { $lte: endDate };
  }
  if (q) {
    const literal = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const or = ['name', 'email', 'phone', 'company', 'equipmentName'].map((field) => ({
      [field]: { $regex: literal, $options: 'i' },
    }));
    if (/^[a-f\d]{24}$/i.test(q)) or.push({ _id: q });
    filter.$or = or;
  }
  if (attention) return { $and: [filter, attentionFilters(today())[attention]] };
  return filter;
}

function csvCell(value) {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function listBookings(req, res) {
  const query = bookingQuerySchema.parse(req.query);
  const filter = buildBookingFilter(query);

  const sortSpec = BOOKING_SORTS[query.sort] || BOOKING_SORTS.newest;
  const [items, total] = await Promise.all([
    Booking.find(filter)
      .select('-bookedDays -__v')
      .sort(sortSpec)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean(),
    Booking.countDocuments(filter),
  ]);
  res.json({ items, total, page: query.page });
}

export async function exportBookingsCsv(req, res) {
  const query = bookingQuerySchema.parse(req.query);
  const filter = buildBookingFilter(query);
  const sortSpec = BOOKING_SORTS[query.sort] || BOOKING_SORTS.newest;
  const items = await Booking.find(filter)
    .select('-bookedDays -__v')
    .sort(sortSpec)
    .limit(5000)
    .lean();

  const header = [
    'Booking ID',
    'Customer',
    'Email',
    'Phone',
    'Company',
    'Equipment',
    'Units',
    'Start Date',
    'End Date',
    'Days',
    'Total (INR)',
    'Status',
    'Created At',
  ];
  const rows = items.map((b) => [
    b._id,
    b.name,
    b.email,
    b.phone,
    b.company || '',
    b.equipmentName || '',
    b.units ?? 1,
    b.startDate,
    b.endDate,
    b.totalDays,
    ((b.totalCents || 0) / 100).toFixed(2),
    b.status,
    b.createdAt ? new Date(b.createdAt).toISOString() : '',
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="bookings-export.csv"');
  res.send(csv);
}
export async function updateBookingStatus(req, res) {
  const input = z
    .object({
      status: z.enum(statuses).optional(),
      inspectionNotes: z.string().trim().max(500).optional(),
    })
    .strict()
    .parse(req.body);

  if (input.status === undefined && input.inspectionNotes === undefined) {
    return res.status(400).json({ error: 'Provide status or inspection notes.' });
  }

  const bookingId = id.parse(req.params.id);
  const target = await Booking.findById(bookingId).select('equipment').lean();
  if (!target) return res.status(404).json({ error: 'Booking not found.' });
  return withEquipmentLock(target.equipment, async () => {
    const item = await Booking.findById(bookingId);
    if (!item) return res.status(404).json({ error: 'Booking not found.' });
    const previousStatus = item.status;
    if (input.status !== undefined && input.status !== item.status) {
      if (!canTransitionStatus(item.status, input.status)) {
        return res.status(400).json({
          error: `Cannot change booking status from ${item.status} to ${input.status}.`,
        });
      }
      if (input.status === 'Approved' && previousStatus === 'Pending') {
        try {
          const eq = await Equipment.findById(item.equipment)
            .select('quantity maintenanceDates')
            .lean();
          if (!eq) {
            const err = new Error('Equipment not found.');
            err.status = 404;
            throw err;
          }
          if (item.bookedDays.some((day) => eq.maintenanceDates.includes(day))) {
            return res.status(409).json({
              error: 'Equipment is scheduled for maintenance during the requested dates.',
            });
          }
          const stock = (eq.quantity ?? 1) - (await inspectionHold(eq._id));
          const allocated = await Booking.find({
            _id: { $ne: item._id },
            equipment: eq._id,
            status: { $in: stockHoldingStatuses },
            bookedDays: { $in: item.bookedDays || [] },
          })
            .select('bookedDays units -_id')
            .lean();
          const daySet = new Set(item.bookedDays || []);
          const counts = new Map();
          for (const b of allocated) {
            const u = b.units ?? 1;
            for (const day of b.bookedDays || []) {
              if (!daySet.has(day)) continue;
              counts.set(day, (counts.get(day) || 0) + u);
            }
          }
          const itemUnits = item.units ?? 1;
          for (const day of daySet) {
            if ((counts.get(day) || 0) + itemUnits > stock) {
              const err = new Error(
                'Not enough units available to approve this request on the selected dates.'
              );
              err.status = 409;
              throw err;
            }
          }
        } catch (err) {
          return res.status(err.status || 409).json({ error: err.message });
        }
        item.approvedAt = new Date();
      }
      item.status = input.status;
      if (item.delivery?.assignee && ['Cancelled', 'Completed'].includes(input.status))
        return res
          .status(409)
          .json({ error: 'Use field operations to complete this assigned rental.' });
      if (input.status === 'Completed' && !item.returnedAt) {
        item.returnedAt = new Date();
      }
      if (input.status === 'Cancelled' && !item.cancelledAt) {
        item.cancelledAt = new Date();
      }
    }
    if (input.inspectionNotes !== undefined) {
      item.inspectionNotes = input.inspectionNotes;
    }

    await item.save();
    if (input.status === 'Cancelled' && previousStatus !== 'Cancelled') {
      await refundBookingPayment(item, { actor: req.user?.email || 'admin' });
    }
    await recordAuditLog({
      actor: req.user?.email || 'admin',
      action:
        input.status !== undefined && input.status !== previousStatus
          ? 'booking.status_updated'
          : 'booking.inspection_updated',
      entityType: 'booking',
      entityId: item._id,
      summary:
        input.status !== undefined && input.status !== previousStatus
          ? `Changed ${item.equipmentName || 'booking'} (${item.name}) from ${previousStatus} to ${item.status}`
          : `Updated inspection notes for ${item.equipmentName || 'booking'} (${item.name})`,
      details: {
        from: previousStatus,
        to: item.status,
        equipmentName: item.equipmentName,
        customer: item.name,
        startDate: item.startDate,
        endDate: item.endDate,
        units: item.units ?? 1,
        inspectionNotes: item.inspectionNotes || '',
      },
    });
    res.json({
      id: item._id,
      status: item.status,
      checkedOutAt: item.checkedOutAt || null,
      returnedAt: item.returnedAt || null,
      inspectionNotes: item.inspectionNotes || '',
    });
  });
}

export async function updateBookingBilling(req, res) {
  const input = z
    .object({
      discountCents: z.number().int().min(0).max(100000000).optional(),
      extraFeeCents: z.number().int().min(0).max(100000000).optional(),
      billingNote: z.string().trim().max(300).optional(),
    })
    .strict()
    .parse(req.body);

  if (
    input.discountCents === undefined &&
    input.extraFeeCents === undefined &&
    input.billingNote === undefined
  ) {
    return res.status(400).json({ error: 'Provide billing adjustments to update.' });
  }

  const item = await Booking.findById(id.parse(req.params.id));
  if (!item) return res.status(404).json({ error: 'Booking not found.' });
  if (
    item.status === 'Cancelled' ||
    ['refunded', 'refund_pending'].includes(item.paymentStatus)
  ) {
    return res
      .status(409)
      .json({ error: 'Cannot adjust billing on a cancelled or refunded booking.' });
  }
  if (
    item.paymentStatus === 'paid' &&
    (input.discountCents !== undefined || input.extraFeeCents !== undefined)
  ) {
    return res
      .status(409)
      .json({ error: 'Cannot adjust charges on an already-paid booking.' });
  }

  const baseCents =
    (item.totalDays || 1) * (item.dailyRateCents || 0) * (item.units || 1);
  if (input.discountCents !== undefined) item.discountCents = input.discountCents;
  if (input.extraFeeCents !== undefined) item.extraFeeCents = input.extraFeeCents;
  if (input.billingNote !== undefined) item.billingNote = input.billingNote;

  item.totalCents = Math.max(
    0,
    baseCents - (item.discountCents || 0) + (item.extraFeeCents || 0)
  );
  await item.save();

  await recordAuditLog({
    actor: req.user?.email || 'admin',
    action: 'booking.billing_updated',
    entityType: 'booking',
    entityId: item._id,
    summary: `Adjusted billing for ${item.equipmentName || 'booking'} (${item.name})`,
    details: {
      discountCents: item.discountCents || 0,
      extraFeeCents: item.extraFeeCents || 0,
      totalCents: item.totalCents,
      billingNote: item.billingNote || '',
    },
  });

  res.json({
    id: item._id,
    discountCents: item.discountCents || 0,
    extraFeeCents: item.extraFeeCents || 0,
    billingNote: item.billingNote || '',
    totalCents: item.totalCents,
  });
}

/**
 * After an Approved booking is paid and Confirmed, auto-cancels any overlapping
 * Pending requests whose requested units can no longer be fulfilled.
 */
export async function cancelUnfulfillablePendingBookings(
  equipmentId,
  targetDays = [],
  { actor = 'system', excludeBookingId } = {}
) {
  if (!equipmentId || !Array.isArray(targetDays) || !targetDays.length) {
    return { cancelledCount: 0 };
  }
  return withEquipmentLock(equipmentId, async () => {
    const equipment = await Equipment.findById(equipmentId)
      .select('quantity name')
      .lean();
    if (!equipment) return { cancelledCount: 0 };
    const stock = (equipment.quantity ?? 1) - (await inspectionHold(equipment._id));

    const allocated = await Booking.find({
      equipment: equipment._id,
      status: { $in: stockHoldingStatuses },
      bookedDays: { $in: targetDays },
    })
      .select('bookedDays units -_id')
      .lean();

    const dayAllocated = new Map();
    for (const b of allocated) {
      const units = b.units ?? 1;
      for (const day of b.bookedDays || []) {
        dayAllocated.set(day, (dayAllocated.get(day) || 0) + units);
      }
    }

    const pendingFilter = {
      equipment: equipment._id,
      status: 'Pending',
      bookedDays: { $in: targetDays },
      ...(excludeBookingId ? { _id: { $ne: excludeBookingId } } : {}),
    };
    const pendingList = await Booking.find(pendingFilter)
      .select('_id bookedDays units name equipmentName')
      .lean();

    const toCancel = [];
    for (const p of pendingList) {
      const pUnits = p.units ?? 1;
      const unfulfillable = (p.bookedDays || []).some(
        (day) => (dayAllocated.get(day) || 0) + pUnits > stock
      );
      if (unfulfillable) {
        toCancel.push(p);
      }
    }

    if (!toCancel.length) return { cancelledCount: 0 };

    const ids = toCancel.map((b) => b._id);
    const result = await Booking.updateMany(
      { _id: { $in: ids }, status: 'Pending' },
      {
        $set: {
          status: 'Cancelled',
          cancelledAt: new Date(),
          cancellationReason:
            'Auto-cancelled: equipment paid and reserved by another customer',
        },
      }
    );

    const cancelledCount = result.modifiedCount || 0;
    if (cancelledCount > 0) {
      await recordAuditLog({
        actor,
        action: 'booking.auto_cancelled_queue',
        entityType: 'booking',
        entityId: String(ids[0]),
        summary: `Auto-cancelled ${cancelledCount} pending request${cancelledCount === 1 ? '' : 's'} for ${equipment.name || 'equipment'} after payment confirmation`,
        details: {
          equipmentId: String(equipment._id),
          cancelledCount,
          bookingIds: ids.map(String),
        },
      });
    }
    return { cancelledCount };
  });
}

export async function markBookingPaid(req, res) {
  const item = await Booking.findById(id.parse(req.params.id));
  if (!item) return res.status(404).json({ error: 'Booking not found.' });
  if (['Cancelled', 'Completed'].includes(item.status)) {
    return res
      .status(409)
      .json({ error: 'Cannot mark a cancelled or completed booking as paid.' });
  }
  if (item.status === 'Pending') {
    return res
      .status(409)
      .json({ error: 'Approve the booking request before marking it paid.' });
  }
  if (item.paymentStatus === 'paid') {
    return res.status(409).json({ error: 'Booking is already paid.' });
  }

  item.paymentStatus = 'paid';
  recordCollection(item, new Date());
  item.razorpayPaymentId = undefined;
  item.status = 'Confirmed';
  await item.save();

  const { cancelledCount } = await cancelUnfulfillablePendingBookings(
    item.equipment,
    item.bookedDays,
    {
      actor: req.user?.email || req.session?.user?.email || 'admin',
      excludeBookingId: item._id,
    }
  );

  await recordAuditLog({
    actor: req.user?.email || req.session?.user?.email || 'admin',
    action: 'booking.marked_paid',
    entityType: 'booking',
    entityId: item._id,
    summary: `Marked ${item.equipmentName || 'booking'} (${item.name}) as paid and Confirmed`,
    details: {
      totalCents: item.totalCents,
      autoCancelledPending: cancelledCount,
    },
  });

  res.json({
    id: item._id,
    status: item.status,
    paymentStatus: item.paymentStatus,
    paidAt: item.paidAt,
    autoCancelledPending: cancelledCount,
  });
}
