import { Booking, Equipment } from '../models/index.js';
import { inspectionHolds } from './inspection.js';
import {
  APPROVED_PAYMENT_WINDOW_HOURS,
  bookedDates,
  rentalDays,
} from '@fieldwork/shared/rental';

export function istMidnight(day) {
  return new Date(day + 'T00:00:00+05:30');
}

export function attentionFilters(day, now = new Date()) {
  const start = istMidnight(day);
  const expiresAfter = new Date(+now - APPROVED_PAYMENT_WINDOW_HOURS * 3600000);
  const expiresBefore = new Date(+expiresAfter + 6 * 3600000);
  const approvalTime = { $gt: expiresAfter, $lte: expiresBefore };
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return {
    paymentDue: {
      status: 'Approved',
      paymentStatus: { $nin: ['paid', 'refunded', 'refund_pending'] },
      $or: [{ approvedAt: approvalTime }, { approvedAt: null, updatedAt: approvalTime }],
    },
    approvals: { status: 'Pending' },
    deliveries: {
      status: 'Confirmed',
      'delivery.completedAt': null,
      checkedOutAt: null,
      $or: [
        { 'delivery.dueAt': { $gte: start, $lt: end } },
        { 'delivery.dueAt': null, startDate: day },
      ],
    },
    collections: {
      status: 'Confirmed',
      'pickup.completedAt': null,
      returnedAt: null,
      $or: [
        { 'pickup.dueAt': { $lt: start } },
        { 'pickup.dueAt': null, endDate: { $lt: day } },
      ],
    },
    inspections: { damagedUnits: { $gt: 0 } },
  };
}

export async function attentionCounts(day) {
  const entries = await Promise.all(
    Object.entries(attentionFilters(day)).map(async ([key, filter]) => [
      key,
      await Booking.countDocuments(filter),
    ])
  );
  return Object.fromEntries(entries);
}

export async function scheduledUtilization(from, to, day) {
  const dates = bookedDates(from, rentalDays(from, to));
  const [fleet, reservations] = await Promise.all([
    Equipment.find().select('name quantity maintenanceDates').sort({ name: 1 }).lean(),
    Booking.aggregate([
      {
        $match: {
          status: { $in: ['Confirmed', 'Completed'] },
          startDate: { $lte: to },
          endDate: { $gte: from },
        },
      },
      {
        $group: {
          _id: '$equipment',
          scheduled: {
            $sum: {
              $multiply: [
                { $ifNull: ['$units', 1] },
                {
                  $add: [
                    1,
                    {
                      $dateDiff: {
                        startDate: { $toDate: { $max: ['$startDate', from] } },
                        endDate: { $toDate: { $min: ['$endDate', to] } },
                        unit: 'day',
                      },
                    },
                  ],
                },
              ],
            },
          },
        },
      },
    ]),
  ]);
  const holds =
    to >= day ? await inspectionHolds(fleet.map((item) => item._id)) : new Map();
  const scheduled = new Map(reservations.map((row) => [String(row._id), row.scheduled]));
  return fleet.map((item) => {
    const id = String(item._id);
    const maintenance = new Set(item.maintenanceDates);
    const quantity = item.quantity ?? 1;
    let capacity = 0;
    for (const date of dates) {
      if (maintenance.has(date)) continue;
      const held = date >= day ? (holds.get(id) ?? 0) : 0;
      capacity += Math.max(0, quantity - held);
    }
    return { id, name: item.name, scheduled: scheduled.get(id) ?? 0, capacity };
  });
}
