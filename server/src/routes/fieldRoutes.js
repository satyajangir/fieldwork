import { stockHoldingStatuses } from '@fieldwork/shared/rental';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { Booking, Customer, Equipment, Review, User } from '../models/index.js';
import { requireAuth, requirePermission } from '../middleware/requireAdmin.js';
import { withEquipmentLock } from '../services/equipmentLock.js';
import { inspectionHold } from '../services/inspection.js';
import { recordAuditLog } from '../services/audit.js';
import { refundBookingPayment } from '../controllers/paymentController.js';
import { upsertCustomerReview } from '../controllers/reviewController.js';
import {
  bookedDates,
  MAX_BOOKING_UNITS,
  MAX_CUSTOMER_REQUEST_EDITS,
  MAX_PENDING_REQUESTS_PER_PRODUCT,
  rentalDays,
  today,
} from '@fieldwork/shared/rental';
import { dateString, id } from '../validation/schemas.js';
import { regenerateSession, revokeOtherSessions } from '../services/session.js';

const text = z.string().trim().min(1).max(250);
const login = z
  .object({
    email: z
      .email()
      .max(254)
      .transform((s) => s.toLowerCase()),
    password: z.string().min(1).max(72),
  })
  .strict();
const register = login.extend({
  name: text,
  password: z
    .string()
    .min(10)
    .refine((s) => Buffer.byteLength(s) <= 72),
});
function fail(status, message) {
  throw Object.assign(new Error(message), { status, fieldError: true });
}
function handleErrors(err, req, res, next) {
  if (err.fieldError) return res.status(err.status).json({ error: err.message });
  next(err);
}
export function customerRoutes(limiter, { production = false } = {}) {
  const router = Router();
  router.post('/register', limiter, async (req, res) => {
    const input = register.parse(req.body);
    try {
      await Customer.create({
        name: input.name,
        email: input.email,
        passwordHash: await bcrypt.hash(input.password, 12),
      });
    } catch (err) {
      if (err.code === 11000) fail(409, 'This email is already registered.');
      throw err;
    }
    res.status(201).json({ ok: true });
  });
  router.post('/login', limiter, async (req, res, next) => {
    const input = login.parse(req.body);
    const customer = await Customer.findOne({ email: input.email });
    if (!customer || !(await bcrypt.compare(input.password, customer.passwordHash)))
      fail(401, 'Invalid email or password.');
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.customerId = String(customer._id);
      req.session.save((err) => (err ? next(err) : res.json({ ok: true })));
    });
  });
  router.use((req, res, next) =>
    req.session.customerId ? next() : res.status(401).json({ error: 'Please sign in.' })
  );
  router.get('/session', async (req, res) => {
    const customer = await Customer.findById(req.session.customerId)
      .select('name email phone company address')
      .lean();
    if (!customer) return res.status(401).json({ error: 'Please sign in.' });
    res.json({
      authenticated: true,
      user: {
        id: String(customer._id),
        name: customer.name || '',
        email: customer.email || '',
        phone: customer.phone || '',
        company: customer.company || '',
        address: customer.address || '',
        kind: 'customer',
      },
    });
  });
  router.patch('/profile', async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(2, 'Enter a name.').max(100).optional(),
        phone: z
          .string()
          .trim()
          .regex(/^[+\d() .-]{7,25}$/, 'Enter a valid phone number.')
          .optional(),
        company: z.string().trim().max(150).optional(),
        address: z.string().trim().max(300).optional(),
      })
      .strict()
      .parse(req.body);
    if (
      input.name === undefined &&
      input.phone === undefined &&
      input.company === undefined &&
      input.address === undefined
    ) {
      fail(400, 'Provide profile fields to update.');
    }
    const customer = await Customer.findById(req.session.customerId);
    if (!customer) return res.status(401).json({ error: 'Please sign in.' });
    if (input.name !== undefined) customer.name = input.name;
    if (input.phone !== undefined) customer.phone = input.phone;
    if (input.company !== undefined) customer.company = input.company;
    if (input.address !== undefined) customer.address = input.address;
    await customer.save();
    res.json({
      ok: true,
      user: {
        id: String(customer._id),
        name: customer.name || '',
        email: customer.email || '',
        phone: customer.phone || '',
        company: customer.company || '',
        address: customer.address || '',
        kind: 'customer',
      },
    });
  });
  router.post('/change-password', limiter, async (req, res) => {
    const input = z
      .object({
        currentPassword: z.string().min(1).max(72),
        newPassword: z
          .string()
          .min(10, 'New password must be at least 10 characters.')
          .max(72),
      })
      .strict()
      .parse(req.body);
    const customer = await Customer.findById(req.session.customerId);
    if (!customer) return res.status(401).json({ error: 'Please sign in.' });
    const valid = await bcrypt.compare(input.currentPassword, customer.passwordHash);
    if (!valid) fail(400, 'Current password is incorrect.');
    customer.passwordHash = await bcrypt.hash(input.newPassword, 12);
    await customer.save();
    await regenerateSession(req, (sess) => {
      sess.customerId = String(customer._id);
    });
    await revokeOtherSessions(req, { customerId: String(customer._id) });
    res.json({ ok: true });
  });
  router.post('/logout', (req, res, next) =>
    req.session.destroy((err) =>
      err
        ? next(err)
        : res
            .clearCookie('rental.sid', {
              httpOnly: true,
              secure: production,
              sameSite: 'strict',
            })
            .json({ ok: true })
    )
  );
  router.get('/rentals', async (req, res) => {
    const rawItems = await Booking.find({ customerId: req.session.customerId })
      .select(
        'equipment equipmentName units status editCount startDate endDate totalCents dailyRateCents discountCents extraFeeCents billingNote address paidAmountCents cancellationReason paymentStatus razorpayOrderId razorpayPaymentId paidAt razorpayRefundId refundedAt delivery.address delivery.dueAt delivery.completedAt pickup.dueAt pickup.completedAt serviceRequest'
      )
      .populate('equipment', 'image slug quantity')
      .sort({ createdAt: -1 })
      .lean();
    const reviews = rawItems.length
      ? await Review.find({ booking: { $in: rawItems.map((r) => r._id) } })
          .select('booking rating comment createdAt editedAt')
          .lean()
      : [];
    const reviewByBooking = new Map(reviews.map((r) => [String(r.booking), r]));
    const items = rawItems.map(({ equipment, ...rest }) => ({
      ...rest,
      equipment: equipment && typeof equipment === 'object' ? equipment._id : equipment,
      equipmentImage:
        equipment && typeof equipment === 'object' ? equipment.image || '' : '',
      equipmentSlug:
        equipment && typeof equipment === 'object' ? equipment.slug || '' : '',
      equipmentQuantity:
        equipment && typeof equipment === 'object' ? (equipment.quantity ?? 1) : 1,
      review: reviewByBooking.get(String(rest._id)) || null,
    }));
    res.json({ items });
  });
  router.patch('/:id/request', async (req, res) => {
    const bookingId = id.parse(req.params.id);
    const { startDate, endDate, units } = z
      .object({
        startDate: dateString,
        endDate: dateString,
        units: z.coerce.number().int().min(1).max(MAX_BOOKING_UNITS),
      })
      .strict()
      .parse(req.body || {});

    const totalDays = rentalDays(startDate, endDate);
    if (startDate < today() || endDate > bookedDates(today(), 366).at(-1)) {
      fail(400, 'Choose dates within the next year, starting today or later (IST).');
    }

    const existing = await Booking.findOne({
      _id: bookingId,
      customerId: req.session.customerId,
    });
    if (!existing) fail(404, 'Booking not found.');
    if (existing.status !== 'Pending') {
      fail(409, 'Only pending requests can be edited before approval.');
    }
    const usedEdits = existing.editCount || 0;
    if (usedEdits >= MAX_CUSTOMER_REQUEST_EDITS) {
      fail(
        409,
        `Edit limit reached (${MAX_CUSTOMER_REQUEST_EDITS} edits maximum per request).`
      );
    }

    if (
      existing.startDate === startDate &&
      existing.endDate === endDate &&
      (existing.units ?? 1) === units
    ) {
      return res.json({
        id: existing._id,
        startDate: existing.startDate,
        endDate: existing.endDate,
        totalDays: existing.totalDays,
        units: existing.units ?? 1,
        totalCents: existing.totalCents,
        editCount: usedEdits,
        unchanged: true,
      });
    }

    const days = bookedDates(startDate, totalDays);
    const updated = await withEquipmentLock(existing.equipment, async () => {
      const equipment = await Equipment.findById(existing.equipment);
      if (!equipment) fail(404, 'Equipment not found.');

      const maintenanceSet = new Set(equipment.maintenanceDates || []);
      if (days.some((d) => maintenanceSet.has(d))) {
        fail(
          409,
          'This equipment is scheduled for maintenance on one or more selected days.'
        );
      }

      const stock = (equipment.quantity ?? 1) - (await inspectionHold(equipment._id));
      if (units > stock) {
        fail(
          409,
          `Only ${stock} unit${stock === 1 ? '' : 's'} available for this equipment.`
        );
      }

      const allocated = await Booking.find({
        equipment: equipment._id,
        status: { $in: stockHoldingStatuses },
        bookedDays: { $in: days },
      })
        .select('bookedDays units -_id')
        .lean();

      const daySet = new Set(days);
      const counts = new Map();
      for (const b of allocated) {
        const bUnits = b.units ?? 1;
        for (const day of b.bookedDays || []) {
          if (!daySet.has(day)) continue;
          const used = (counts.get(day) || 0) + bUnits;
          if (used + units > stock) {
            fail(
              409,
              'Not enough units available for one or more selected days. Choose fewer units or another date range.'
            );
          }
          counts.set(day, used);
        }
      }

      const pendingOverlapping = await Booking.find({
        _id: { $ne: existing._id },
        equipment: equipment._id,
        status: 'Pending',
        bookedDays: { $in: days },
      })
        .select('customerId email -_id')
        .lean();

      const requesterKey = existing.customerId
        ? `cid:${String(existing.customerId)}`
        : `email:${String(existing.email || '')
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
          fail(
            409,
            'You already have another pending request for this equipment on these dates.'
          );
        }
        if (key) distinctRequesters.add(key);
      }
      if (distinctRequesters.size >= MAX_PENDING_REQUESTS_PER_PRODUCT) {
        fail(
          409,
          `Request queue is full (maximum ${MAX_PENDING_REQUESTS_PER_PRODUCT} customers can request this equipment for these dates).`
        );
      }

      const dailyRateCents = existing.dailyRateCents || equipment.dailyRateCents;
      const baseCents = totalDays * dailyRateCents * units;
      const totalCents = Math.max(
        0,
        baseCents - (existing.discountCents || 0) + (existing.extraFeeCents || 0)
      );

      const saved = await Booking.findOneAndUpdate(
        {
          _id: existing._id,
          customerId: req.session.customerId,
          status: 'Pending',
          editCount: usedEdits,
        },
        {
          $set: {
            startDate,
            endDate,
            totalDays,
            units,
            bookedDays: days,
            totalCents,
          },
          $inc: { editCount: 1 },
        },
        { returnDocument: 'after' }
      );
      if (!saved) fail(409, 'Request status changed. Refresh and try again.');
      return saved;
    });

    await recordAuditLog({
      actor: updated.email || `customer:${req.session.customerId}`,
      action: 'booking.request_edited_by_customer',
      entityType: 'booking',
      entityId: updated._id,
      summary: `Customer edited pending request for ${updated.equipmentName} (${updated.units} unit${updated.units === 1 ? '' : 's'}, ${updated.startDate} to ${updated.endDate})`,
      details: {
        from: {
          startDate: existing.startDate,
          endDate: existing.endDate,
          units: existing.units,
        },
        to: {
          startDate: updated.startDate,
          endDate: updated.endDate,
          units: updated.units,
        },
        editCount: updated.editCount,
      },
    });

    res.json({
      id: updated._id,
      startDate: updated.startDate,
      endDate: updated.endDate,
      totalDays: updated.totalDays,
      units: updated.units,
      totalCents: updated.totalCents,
      editCount: updated.editCount,
    });
  });
  router.post('/:id/review', upsertCustomerReview);
  router.put('/:id/review', upsertCustomerReview);
  router.post('/:id/cancel', async (req, res) => {
    const bookingId = id.parse(req.params.id);
    const { reason } = z
      .object({ reason: z.string().trim().max(250).optional().default('') })
      .strict()
      .parse(req.body || {});
    const existing = await Booking.findOne({
      _id: bookingId,
      customerId: req.session.customerId,
    });
    if (!existing) fail(404, 'Booking not found.');
    const canSelfCancel =
      existing.status === 'Pending' ||
      (existing.status === 'Confirmed' &&
        !existing.delivery?.completedAt &&
        !existing.delivery?.dueAt &&
        existing.startDate > today());
    if (!canSelfCancel) {
      fail(
        409,
        'This booking cannot be cancelled directly. Submit a cancellation or collection request instead.'
      );
    }
    const booking = await Booking.findOneAndUpdate(
      { _id: bookingId, customerId: req.session.customerId, status: existing.status },
      {
        $set: {
          status: 'Cancelled',
          cancelledAt: new Date(),
          ...(reason ? { cancellationReason: reason } : {}),
        },
        $unset: { 'delivery.assignee': 1 },
      },
      { returnDocument: 'after' }
    );
    if (!booking) fail(409, 'Booking status changed. Refresh and try again.');
    await refundBookingPayment(booking, {
      actor: booking.email || `customer:${req.session.customerId}`,
    });
    await recordAuditLog({
      actor: booking.email || `customer:${req.session.customerId}`,
      action: 'booking.cancelled_by_customer',
      entityType: 'booking',
      entityId: booking._id,
      summary: `Customer cancelled booking for ${booking.equipmentName}${reason ? ` (${reason})` : ''}`,
      details: {
        equipmentName: booking.equipmentName,
        startDate: booking.startDate,
        endDate: booking.endDate,
        reason,
      },
    });
    res.json({ ok: true, status: booking.status });
  });
  router.post('/:id/requests', async (req, res) => {
    const input = z
      .object({
        kind: z.enum(['extension', 'collection', 'cancellation']),
        date: z.iso.date().optional(),
        reason: z.string().trim().max(250).optional().default(''),
      })
      .strict()
      .parse(req.body);
    const filter = {
      _id: id.parse(req.params.id),
      customerId: req.session.customerId,
      status: 'Confirmed',
      'serviceRequest.state': { $ne: 'Pending' },
    };
    const booking = await Booking.findOne(filter);
    if (!booking) fail(409, 'No eligible rental or a request is already pending.');
    if (input.kind === 'cancellation') {
      if (booking.delivery?.completedAt) {
        fail(409, 'Delivered equipment cannot be cancelled. Request collection instead.');
      }
      const reqData = {
        kind: 'cancellation',
        date: booking.startDate,
        state: 'Pending',
        ...(input.reason ? { reason: input.reason } : {}),
      };
      const result = await Booking.updateOne(filter, {
        $set: { serviceRequest: reqData },
      });
      if (!result.modifiedCount) fail(409, 'Rental changed. Refresh and try again.');
      return res.json({ ok: true });
    }
    if (!input.date) fail(400, 'Choose a valid requested date.');
    if (
      input.date < today() ||
      (input.kind === 'extension'
        ? input.date <= booking.endDate
        : input.date > booking.endDate || input.date < booking.startDate)
    )
      fail(400, 'Choose a valid requested date.');
    if (input.kind === 'extension') rentalDays(booking.startDate, input.date);
    const result = await Booking.updateOne(
      { ...filter, endDate: booking.endDate },
      {
        $set: {
          serviceRequest: { kind: input.kind, date: input.date, state: 'Pending' },
        },
      }
    );
    if (!result.modifiedCount) fail(409, 'Rental changed. Refresh and try again.');
    res.json({ ok: true });
  });
  router.post('/:id/requests/withdraw', async (req, res) => {
    const bookingId = id.parse(req.params.id);
    const booking = await Booking.findOneAndUpdate(
      {
        _id: bookingId,
        customerId: req.session.customerId,
        status: 'Confirmed',
        'serviceRequest.state': 'Pending',
      },
      { $unset: { serviceRequest: 1 } },
      { returnDocument: 'after' }
    );
    if (!booking) fail(409, 'No pending request to withdraw.');
    await recordAuditLog({
      actor: booking.email || `customer:${req.session.customerId}`,
      action: 'booking.request_withdrawn',
      entityType: 'booking',
      entityId: booking._id,
      summary: `Customer withdrew pending request for ${booking.equipmentName}`,
    });
    res.json({ ok: true });
  });
  router.use(handleErrors);
  return router;
}

export function fieldRoutes() {
  const router = Router();
  router.use(requireAuth);
  const manager = requirePermission('bookings:write');
  router.get('/', async (req, res) => {
    const staff = req.user.role === 'staff';
    const filter = staff
      ? {
          status: { $ne: 'Cancelled' },
          $or: [{ 'delivery.assignee': req.user.id }, { 'pickup.assignee': req.user.id }],
        }
      : { $or: [{ status: 'Confirmed' }, { damagedUnits: { $gt: 0 } }] };
    const items = await Booking.find(filter)
      .select(
        'equipment equipmentName name phone units startDate endDate status dailyRateCents address placeId lat lng delivery pickup serviceRequest damagedUnits inspectionNotes'
      )
      .sort({ startDate: 1 })
      .lean();
    const eqIds = [
      ...new Set(
        items
          .map((b) => b.equipment)
          .filter(Boolean)
          .map(String)
      ),
    ];
    const eqList = eqIds.length
      ? await Equipment.find({ _id: { $in: eqIds } })
          .select('safety')
          .lean()
      : [];
    const safetyMap = new Map(eqList.map((e) => [String(e._id), e.safety || '']));
    for (const b of items) {
      b.equipmentSafety = safetyMap.get(String(b.equipment)) || '';
      if (staff) {
        for (const kind of ['delivery', 'pickup'])
          if (String(b[kind]?.assignee) !== req.user.id) delete b[kind];
        delete b.serviceRequest;
      }
    }
    let workers = [];
    if (!staff) {
      const rawWorkers = await User.find({ role: 'staff', isActive: true })
        .select('name')
        .sort({ name: 1 })
        .lean();
      const counts = new Map();
      for (const b of items) {
        if (b.status !== 'Confirmed') continue;
        for (const kind of ['delivery', 'pickup']) {
          const t = b[kind];
          if (t?.assignee && !t.completedAt) {
            const k = String(t.assignee);
            counts.set(k, (counts.get(k) || 0) + 1);
          }
        }
      }
      workers = rawWorkers.map((w) => ({
        ...w,
        activeTasks: counts.get(String(w._id)) || 0,
      }));
    }
    res.json({ items, workers });
  });
  router.get('/customers', requirePermission('users:manage'), async (req, res) => {
    const items = await Customer.find().select('name email').sort({ name: 1 }).lean();
    res.json({ items });
  });
  router.get('/customers/:id', requirePermission('users:manage'), async (req, res) => {
    const items = await Booking.find({ customerId: id.parse(req.params.id) })
      .select('equipmentName startDate endDate units status totalCents')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ items });
  });
  router.post('/:id/assign', manager, async (req, res) => {
    const { kind, ...task } = z
      .object({
        kind: z.enum(['delivery', 'pickup']),
        assignee: id,
        address: text,
        contact: text,
        dueAt: z.iso.datetime(),
      })
      .strict()
      .parse(req.body);
    if (!(await User.exists({ _id: task.assignee, role: 'staff', isActive: true })))
      fail(400, 'Choose an active staff member.');
    const booking = await Booking.findOne({
      _id: id.parse(req.params.id),
      status: 'Confirmed',
      [kind + '.completedAt']: null,
    }).lean();
    if (!booking) fail(409, 'This task cannot be assigned.');
    if (booking.paymentStatus !== 'paid') {
      fail(409, 'Payment must be completed before assigning staff.');
    }
    const dueDate = new Date(task.dueAt);
    if (dueDate.getTime() < Date.now() - 60_000) {
      fail(400, `Schedule ${kind} at or after the current time.`);
    }
    const dueDay = today(dueDate);
    const actualDate = kind === 'delivery' ? booking.startDate : booking.endDate;
    const minDay = actualDate > today() ? actualDate : today();
    if (dueDay < minDay) {
      fail(400, `Schedule ${kind} on or after ${minDay}.`);
    }
    if (kind === 'delivery' && dueDay > booking.endDate) {
      fail(400, `Schedule delivery on or before ${booking.endDate}.`);
    }
    const result = await Booking.updateOne(
      {
        _id: booking._id,
        status: 'Confirmed',
        paymentStatus: 'paid',
        [kind + '.completedAt']: null,
      },
      { $set: { [kind]: task } }
    );
    if (!result.matchedCount) fail(409, 'This task cannot be assigned.');
    res.json({ ok: true });
  });
  router.post('/:id/finish', async (req, res) => {
    const { kind, units, damaged, notes } = z
      .object({
        kind: z.enum(['delivery', 'pickup']),
        units: z.number().int().min(1),
        damaged: z.number().int().min(0).default(0),
        notes: z.string().trim().max(500).default(''),
      })
      .strict()
      .parse(req.body);
    const filter = {
      _id: id.parse(req.params.id),
      status: 'Confirmed',
      [kind + '.assignee']: req.user.id,
      [kind + '.completedAt']: null,
    };
    const b = await Booking.findOne(filter);
    if (!b) fail(404, 'Assigned task unavailable.');
    const scheduledDay = b[kind]?.dueAt ? today(new Date(b[kind].dueAt)) : null;
    if (scheduledDay && today() < scheduledDay) {
      fail(409, `Cannot complete ${kind} before its scheduled date (${scheduledDay}).`);
    }
    if (units !== (b.units ?? 1) || damaged > units)
      fail(400, 'Confirm the full assigned quantity and check damaged units.');
    const now = new Date();
    const fields = { [kind + '.completedAt']: now, [kind + '.units']: units };
    if (kind === 'delivery') {
      fields.checkedOutAt = now;
      if (notes) fields['delivery.notes'] = notes;
    } else {
      if (!b.delivery?.completedAt) fail(409, 'Record delivery before collection.');
      if (damaged && !notes) fail(400, 'Describe the damage for inspection.');
      Object.assign(fields, {
        status: 'Completed',
        returnedAt: now,
        damagedUnits: damaged,
        inspectionNotes: notes,
      });
    }
    const result = await Booking.updateOne(filter, { $set: fields });
    if (!result.modifiedCount) fail(409, 'Task already changed.');
    await recordAuditLog({
      actor: req.user.email || req.user.name || 'staff',
      action: kind === 'delivery' ? 'field.delivery_completed' : 'field.pickup_completed',
      entityType: 'booking',
      entityId: b._id,
      summary: `${req.user.name || req.user.email} completed ${kind} for ${b.equipmentName} (${units} unit${units === 1 ? '' : 's'}${damaged ? `, ${damaged} damaged` : ''})`,
      details: { kind, units, damaged, notes },
    });
    res.json({ ok: true });
  });
  router.post('/:id/release', manager, async (req, res) => {
    const result = await Booking.updateOne(
      { _id: id.parse(req.params.id), damagedUnits: { $gt: 0 } },
      { $set: { damagedUnits: 0 } }
    );
    if (!result.modifiedCount) fail(409, 'No inspection hold.');
    res.json({ ok: true });
  });
  router.post('/:id/review', manager, async (req, res) => {
    const { approve, preview } = z
      .object({ approve: z.boolean(), preview: z.boolean().default(false) })
      .strict()
      .parse(req.body);
    let additionalCharge;
    const filter = {
      _id: id.parse(req.params.id),
      status: 'Confirmed',
      'serviceRequest.state': 'Pending',
    };
    const initial = await Booking.findOne(filter);
    if (!initial) fail(409, 'No pending request.');
    await withEquipmentLock(initial.equipment, async () => {
      const b = await Booking.findOne(filter);
      if (!b) fail(409, 'Request already reviewed.');
      const { date, kind, reason } = b.serviceRequest;
      const fields = { 'serviceRequest.state': approve ? 'Approved' : 'Declined' };
      const unsetFields = {};
      if (approve && kind !== 'cancellation' && date < today())
        fail(409, 'Requested date has passed.');
      if (approve && kind === 'cancellation') {
        Object.assign(fields, {
          status: 'Cancelled',
          cancelledAt: new Date(),
          cancellationReason: reason || 'Customer requested cancellation',
        });
        unsetFields['delivery.assignee'] = 1;
      } else if (approve && kind === 'extension') {
        const days = rentalDays(b.startDate, date),
          all = bookedDates(b.startDate, days),
          extra = all.filter((d) => d > b.endDate);
        const eq = await Equipment.findById(b.equipment);
        if (!eq || !extra.length || date > bookedDates(today(), 366).at(-1))
          fail(409, 'Invalid extension.');
        const others = await Booking.find({
          _id: { $ne: b._id },
          equipment: b.equipment,
          status: { $in: stockHoldingStatuses },
          bookedDays: { $in: extra },
        })
          .select('units bookedDays')
          .lean();
        const capacity = (eq.quantity ?? 1) - (await inspectionHold(eq._id));
        for (const day of extra) {
          const used = others.reduce(
            (sum, other) =>
              sum + (other.bookedDays.includes(day) ? (other.units ?? 1) : 0),
            0
          );
          if (eq.maintenanceDates.includes(day) || used + (b.units ?? 1) > capacity)
            fail(409, 'Insufficient availability for the extension.');
        }
        const nextTotalCents = Math.max(
          0,
          days * b.dailyRateCents * (b.units ?? 1) +
            (b.extraFeeCents || 0) -
            (b.discountCents || 0)
        );
        additionalCharge = Math.max(0, nextTotalCents - (b.totalCents || 0));
        Object.assign(fields, {
          endDate: date,
          totalDays: days,
          bookedDays: all,
          totalCents: nextTotalCents,
        });
        if (!preview && b.paymentStatus === 'paid' && additionalCharge > 0) {
          fields.paymentStatus = 'unpaid';
          fields.paidAmountCents = b.paidAmountCents || b.totalCents || 0;
          unsetFields.razorpayOrderId = 1;
        }
      }
      if (preview) {
        additionalCharge = (fields.totalCents ?? b.totalCents) - b.totalCents;
        return;
      }
      const update = { $set: fields };
      if (Object.keys(unsetFields).length) update.$unset = unsetFields;
      const updated = await Booking.findOneAndUpdate(
        { ...filter, 'serviceRequest.date': date },
        update,
        { returnDocument: 'after' }
      );
      if (!updated) fail(409, 'Request changed.');
      if (approve && kind === 'cancellation') {
        await refundBookingPayment(updated, {
          actor: req.user?.email || 'admin',
        });
      }
    });
    res.json({ ok: true, additionalCharge });
  });
  router.use(handleErrors);
  return router;
}
