import { z } from 'zod';
import { Booking, Equipment } from '../models/index.js';
import {
  attentionCounts,
  scheduledUtilization,
  istMidnight,
} from '../services/reportMetrics.js';
import { BUSINESS_TIMEZONE, rentalDays, today } from '@fieldwork/shared/rental';

const range = z.object({ from: z.iso.date(), to: z.iso.date() }).strict();

async function scheduleRows(from, to, page, size = 20) {
  const filter = {
    startDate: { $lte: to },
    endDate: { $gte: from },
    status: { $in: ['Pending', 'Approved', 'Confirmed'] },
  };
  const total = await Booking.countDocuments(filter);
  const current = Math.min(page, Math.max(1, Math.ceil(total / size)));
  const rows = await Booking.find(filter)
    .select('equipmentName startDate endDate units status')
    .sort({ startDate: 1, _id: 1 })
    .skip((current - 1) * size)
    .limit(size)
    .lean();
  return {
    schedule: rows,
    schedulePage: current,
    scheduleTotal: total,
    scheduleSize: size,
  };
}

export async function reportSchedule(req, res) {
  const { from, to, page, limit } = range
    .extend({
      page: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
      limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    })
    .parse(req.query);
  rentalDays(from, to);
  res.json(await scheduleRows(from, to, page, limit));
}

async function paymentSummary(start, end) {
  const range = { $gte: start, $lt: end };
  const outstanding = {
    status: { $in: ['Approved', 'Confirmed'] },
    paymentStatus: { $in: ['unpaid', 'pending', 'failed', null] },
    createdAt: range,
  };
  const [result] = await Booking.aggregate([
    {
      $match: {
        $or: [
          { paidAt: range },
          { refundedAt: range },
          { 'priorCollections.at': range },
          outstanding,
        ],
      },
    },
    {
      $set: {
        received: {
          $cond: [
            { $gt: ['$paidAmountCents', 0] },
            '$paidAmountCents',
            { $cond: ['$paidAt', '$totalCents', 0] },
          ],
        },
      },
    },
    {
      $facet: {
        days: [
          {
            $project: {
              events: {
                $concatArrays: [
                  {
                    $map: {
                      input: { $ifNull: ['$priorCollections', []] },
                      as: 'receipt',
                      in: { at: '$$receipt.at', collected: '$$receipt.amount' },
                    },
                  },
                  [
                    {
                      at: '$paidAt',
                      collected: {
                        $subtract: ['$received', { $sum: '$priorCollections.amount' }],
                      },
                    },
                    { at: '$refundedAt', refunded: '$received' },
                  ],
                ],
              },
            },
          },
          { $unwind: '$events' },
          { $match: { 'events.at': range } },
          {
            $group: {
              _id: {
                $dateToString: {
                  format: '%Y-%m-%d',
                  date: '$events.at',
                  timezone: BUSINESS_TIMEZONE,
                },
              },
              collected: { $sum: '$events.collected' },
              refunded: { $sum: '$events.refunded' },
            },
          },
          { $sort: { _id: 1 } },
        ],
        balances: [
          { $match: outstanding },
          {
            $group: {
              _id: null,
              total: { $sum: { $max: [0, { $subtract: ['$totalCents', '$received'] }] } },
            },
          },
        ],
      },
    },
  ]);
  const days = result?.days || [];
  const collected = days.reduce((sum, row) => sum + row.collected, 0);
  const refunded = days.reduce((sum, row) => sum + row.refunded, 0);
  return {
    days,
    totals: {
      collected,
      refunded,
      net: collected - refunded,
      awaiting: result?.balances[0]?.total || 0,
    },
  };
}

export async function rentalReport(req, res) {
  const { from, to, limit } = range
    .extend({
      limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    })
    .parse(req.query);
  const length = rentalDays(from, to);
  const start = istMidnight(from);
  const previousStart = new Date(+start - length * 86400000);
  const end = istMidnight(to);
  end.setUTCDate(end.getUTCDate() + 1);
  const day = today();
  const [summary, schedule, attention, utilization, previous, payments] =
    await Promise.all([
      Booking.aggregate([
        { $match: { createdAt: { $gte: start, $lt: end } } },
        {
          $facet: {
            days: [
              {
                $group: {
                  _id: {
                    $dateToString: {
                      format: '%Y-%m-%d',
                      date: '$createdAt',
                      timezone: BUSINESS_TIMEZONE,
                    },
                  },
                  count: { $sum: 1 },
                },
              },
            ],
            statuses: [
              {
                $group: {
                  _id: '$status',
                  count: { $sum: 1 },
                  value: { $sum: '$totalCents' },
                },
              },
            ],
            equipment: [
              { $sort: { createdAt: -1, _id: -1 } },
              {
                $group: {
                  _id: '$equipment',
                  name: { $first: '$equipmentName' },
                  units: { $sum: { $ifNull: ['$units', 1] } },
                },
              },
              { $sort: { units: -1, name: 1, _id: 1 } },
              { $limit: 5 },
            ],
            categories: [
              {
                $lookup: {
                  from: Equipment.collection.name,
                  localField: 'equipment',
                  foreignField: '_id',
                  as: 'eq',
                },
              },
              {
                $group: {
                  _id: { $ifNull: [{ $first: '$eq.category' }, 'Other'] },
                  count: { $sum: 1 },
                  units: { $sum: { $ifNull: ['$units', 1] } },
                  value: { $sum: '$totalCents' },
                },
              },
              { $sort: { value: -1, count: -1, _id: 1 } },
            ],
          },
        },
      ]),
      scheduleRows(from, to, 1, limit),
      attentionCounts(day),
      scheduledUtilization(from, to, day),
      Booking.aggregate([
        { $match: { createdAt: { $gte: previousStart, $lt: start } } },
        {
          $group: { _id: '$status', count: { $sum: 1 }, value: { $sum: '$totalCents' } },
        },
      ]),
      paymentSummary(start, end),
    ]);
  res.json({
    ...summary[0],
    ...schedule,
    attention,
    attentionDay: day,
    utilization,
    previous,
    payments: payments.totals,
    paymentDays: payments.days,
  });
}

async function todaysTasks(kind, day, range) {
  const dateField = kind === 'delivery' ? 'startDate' : 'endDate';
  const due = kind + '.dueAt';
  const rows = await Booking.find({
    status: 'Confirmed',
    [kind + '.completedAt']: null,
    $or: [{ [due]: range }, { [due]: null, [dateField]: day }],
  })
    .select('equipmentName ' + kind)
    .populate(kind + '.assignee', 'name')
    .sort({ [due]: 1, _id: 1 })
    .limit(8)
    .lean();
  return rows.map((row) => ({
    id: row._id,
    kind,
    equipment: row.equipmentName,
    dueAt: row[kind]?.dueAt || null,
    worker: row[kind]?.assignee?.name || null,
  }));
}

export async function dashboardOverview(req, res) {
  const day = today();
  const start = istMidnight(day);
  const end = new Date(+start + 86400000);
  const range = { $gte: start, $lt: end };
  const [attention, requests, completed, payments, deliveries, pickups] =
    await Promise.all([
      attentionCounts(day),
      Booking.countDocuments({ createdAt: range }),
      Booking.countDocuments({ status: 'Completed', returnedAt: range }),
      paymentSummary(start, end),
      todaysTasks('delivery', day, range),
      todaysTasks('pickup', day, range),
    ]);
  const tasks = [...deliveries, ...pickups]
    .sort((a, b) => Number(a.dueAt || 0) - Number(b.dueAt || 0))
    .slice(0, 8);
  res.json({
    day,
    attention,
    requests,
    completed,
    collected: payments.totals.collected,
    tasks,
  });
}
