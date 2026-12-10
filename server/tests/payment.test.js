import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { Equipment, Booking, AuditLog } from '../src/models/index.js';
import { bookedDates, today } from '@fieldwork/shared/rental';

let mongo;
let app;
let admin;
function approve(id) {
  return admin
    .patch('/api/admin/bookings/' + id)
    .set('Origin', origin)
    .send({ status: 'Approved' })
    .expect(200);
}
let equipment;
let bookingId;
let totalCents;
let customerAgent;
let otherCustomerAgent;
const origin = 'http://127.0.0.1:5173';
const testKeyId = 'rzp_test_unit_key';
const testKeySecret = 'rzp_test_unit_secret_123456';

before(async () => {
  process.env.RAZORPAY_KEY_ID = testKeyId;
  process.env.RAZORPAY_KEY_SECRET = testKeySecret;

  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([Equipment.init(), Booking.init(), AuditLog.init()]);

  equipment = await Equipment.create({
    slug: 'payment-test-excavator',
    name: 'Compact Excavator',
    category: 'Power & Electrical',
    description: 'Mini excavator for trenching',
    dailyRateCents: 15000,
    quantity: 2,
  });

  const mockRazorpayClient = {
    orders: {
      create: async (params) => ({
        id: `order_mock_${Date.now()}`,
        amount: params.amount,
        currency: params.currency,
        receipt: params.receipt,
        status: 'created',
      }),
    },
  };

  app = createApp({
    sessionSecret: 'test-secret-with-more-than-thirty-two-characters',
    adminEmail: 'admin@example.com',
    adminPasswordHash: await bcrypt.hash('test-only-long-password', 12),
    origin,
    razorpayClient: mockRazorpayClient,
  });

  admin = request.agent(app);
  await admin
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'admin@example.com', password: 'test-only-long-password' })
    .expect(200);
  customerAgent = request.agent(app);
  otherCustomerAgent = request.agent(app);
  for (const [agent, email, name] of [
    [customerAgent, 'payer@example.com', 'Payment Tester'],
    [otherCustomerAgent, 'otherpayer@example.com', 'Other Payer'],
  ]) {
    await agent
      .post('/api/customer/register')
      .set('Origin', origin)
      .send({ name, email, password: 'strong-customer-password' })
      .expect(201);
    await agent
      .post('/api/customer/login')
      .set('Origin', origin)
      .send({ email, password: 'strong-customer-password' })
      .expect(200);
  }

  const dates = bookedDates(today(), 10);
  const res = await customerAgent
    .post('/api/bookings')
    .set('Origin', origin)
    .send({
      equipmentId: String(equipment._id),
      address: 'Jaipur demo site',
      lat: 26.91,
      lng: 75.8,
      name: 'Payment Tester',
      email: 'payer@example.com',
      phone: '+91 98765 43210',
      startDate: dates[1],
      endDate: dates[3],
    });
  assert.equal(res.status, 201);
  bookingId = res.body.id;
  totalCents = res.body.totalCents;
});

after(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test('unauthenticated booking and payment requests are rejected with 401', async () => {
  const dates = bookedDates(today(), 10);
  const bookRes = await request(app)
    .post('/api/bookings')
    .set('Origin', origin)
    .send({
      equipmentId: String(equipment._id),
      name: 'Guest',
      email: 'guest@example.com',
      phone: '+91 98765 43210',
      startDate: dates[1],
      endDate: dates[2],
    });
  assert.equal(bookRes.status, 401);

  const batchRes = await request(app)
    .post('/api/bookings/batch')
    .set('Origin', origin)
    .send({
      name: 'Guest',
      email: 'guest@example.com',
      phone: '+91 98765 43210',
      items: [
        {
          equipmentId: String(equipment._id),
          startDate: dates[1],
          endDate: dates[2],
          units: 1,
        },
      ],
    });
  assert.equal(batchRes.status, 401);

  const orderRes = await request(app)
    .post('/api/payments/create-order')
    .set('Origin', origin)
    .send({ bookingId });
  assert.equal(orderRes.status, 401);

  const verifyRes = await request(app)
    .post('/api/payments/verify')
    .set('Origin', origin)
    .send({
      bookingId,
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'sig_1',
    });
  assert.equal(verifyRes.status, 401);

  const statusRes = await request(app).get(`/api/payments/${bookingId}`);
  assert.equal(statusRes.status, 401);
});

test('cross-customer payment access and order creation are blocked with 403', async () => {
  const statusRes = await otherCustomerAgent.get(`/api/payments/${bookingId}`);
  assert.equal(statusRes.status, 403);

  const orderRes = await otherCustomerAgent
    .post('/api/payments/create-order')
    .set('Origin', origin)
    .send({ bookingId });
  assert.equal(orderRes.status, 403);

  const verifyRes = await otherCustomerAgent
    .post('/api/payments/verify')
    .set('Origin', origin)
    .send({
      bookingId,
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'sig_1',
    });
  assert.equal(verifyRes.status, 403);
});

test('create-order creates Razorpay order using server-side booking totalCents', async () => {
  await customerAgent
    .post('/api/payments/create-order')
    .set('Origin', origin)
    .send({ bookingId })
    .expect(409);
  await approve(bookingId);
  const res = await customerAgent
    .post('/api/payments/create-order')
    .set('Origin', origin)
    .send({ bookingId });

  assert.equal(res.status, 201);
  assert.ok(res.body.orderId.startsWith('order_mock_'));
  assert.equal(res.body.amount, totalCents);
  assert.equal(res.body.currency, 'INR');
  assert.equal(res.body.keyId, testKeyId);

  const booking = await Booking.findById(bookingId).lean();
  assert.equal(booking.paymentStatus, 'pending');
  assert.equal(booking.razorpayOrderId, res.body.orderId);
});

test('verify rejects invalid signature and marks paymentStatus failed', async () => {
  const booking = await Booking.findById(bookingId).lean();
  const res = await customerAgent
    .post('/api/payments/verify')
    .set('Origin', origin)
    .send({
      bookingId,
      razorpay_order_id: booking.razorpayOrderId,
      razorpay_payment_id: 'pay_mock_bad',
      razorpay_signature: 'invalid_signature',
    });

  assert.equal(res.status, 400);
  const updated = await Booking.findById(bookingId).lean();
  assert.equal(updated.paymentStatus, 'failed');
  assert.equal(updated.status, 'Approved');
});

test('verify accepts valid signature, marks booking paid and Confirmed', async () => {
  const booking = await Booking.findById(bookingId).lean();
  const paymentId = 'pay_mock_valid_123';
  const signature = crypto
    .createHmac('sha256', testKeySecret)
    .update(`${booking.razorpayOrderId}|${paymentId}`)
    .digest('hex');

  const res = await customerAgent
    .post('/api/payments/verify')
    .set('Origin', origin)
    .send({
      bookingId,
      razorpay_order_id: booking.razorpayOrderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    });

  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.paymentStatus, 'paid');
  assert.equal(res.body.status, 'Confirmed');

  const statusRes = await customerAgent.get(`/api/payments/${bookingId}`);
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.body.paymentStatus, 'paid');
  assert.equal(statusRes.body.razorpayPaymentId, paymentId);

  const dupRes = await customerAgent
    .post('/api/payments/create-order')
    .set('Origin', origin)
    .send({ bookingId });
  assert.equal(dupRes.status, 409);
});

test('customer pays only the approved extension balance and retains the first receipt', async () => {
  const before = await Booking.findById(bookingId).lean();
  const nextDay = bookedDates(before.endDate, 2)[1];
  await customerAgent
    .post('/api/customer/' + bookingId + '/requests')
    .set('Origin', origin)
    .send({ kind: 'extension', date: nextDay })
    .expect(200);
  await admin
    .post('/api/admin/field/' + bookingId + '/review')
    .set('Origin', origin)
    .send({ approve: true })
    .expect(200);
  const { body: order } = await customerAgent
    .post('/api/payments/create-order')
    .set('Origin', origin)
    .send({ bookingId })
    .expect(201);
  assert.equal(order.amount, before.dailyRateCents);
  const paymentId = 'pay_extension_mock';
  await customerAgent
    .post('/api/payments/verify')
    .set('Origin', origin)
    .send({
      bookingId,
      razorpay_order_id: order.orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: crypto
        .createHmac('sha256', testKeySecret)
        .update(order.orderId + '|' + paymentId)
        .digest('hex'),
    })
    .expect(200);
  const after = await Booking.findById(bookingId).lean();
  assert.equal(after.status, 'Confirmed');
  assert.equal(after.paidAmountCents, before.paidAmountCents + order.amount);
  assert.equal(after.priorCollections[0].amount, before.paidAmountCents);
  assert.equal(+after.priorCollections[0].at, +before.paidAt);
});

test('batch booking and combined cart payment order verify all bookings', async () => {
  const dates = bookedDates(today(), 15);
  const batchRes = await customerAgent
    .post('/api/bookings/batch')
    .set('Origin', origin)
    .send({
      name: 'Cart Customer',
      email: 'cart@example.com',
      phone: '+91 98765 00000',
      address: '42 Industrial Estate',
      lat: 26.91,
      lng: 75.8,
      items: [
        {
          equipmentId: String(equipment._id),
          startDate: dates[5],
          endDate: dates[6],
          units: 1,
        },
        {
          equipmentId: String(equipment._id),
          startDate: dates[8],
          endDate: dates[9],
          units: 1,
        },
      ],
    });

  assert.equal(batchRes.status, 201);
  assert.equal(batchRes.body.bookings.length, 2);

  const bookingIds = batchRes.body.bookings.map((b) => b.id);
  for (const id of bookingIds) await approve(id);
  const orderRes = await customerAgent
    .post('/api/payments/create-order')
    .set('Origin', origin)
    .send({ bookingIds });

  assert.equal(orderRes.status, 201);
  assert.equal(orderRes.body.amount, batchRes.body.totalCents);

  const paymentId = 'pay_mock_cart_456';
  const signature = crypto
    .createHmac('sha256', testKeySecret)
    .update(`${orderRes.body.orderId}|${paymentId}`)
    .digest('hex');

  const verifyRes = await customerAgent
    .post('/api/payments/verify')
    .set('Origin', origin)
    .send({
      bookingId: bookingIds[0],
      razorpay_order_id: orderRes.body.orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    });

  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.body.bookingIds.length, 2);

  const updated = await Booking.find({ _id: { $in: bookingIds } }).lean();
  assert.ok(updated.every((b) => b.paymentStatus === 'paid' && b.status === 'Confirmed'));
});

test('webhook verifies signature and updates paymentStatus for captured and failed events', async () => {
  const dates = bookedDates(today(), 20);
  const res = await customerAgent
    .post('/api/bookings')
    .set('Origin', origin)
    .send({
      equipmentId: String(equipment._id),
      address: 'Jaipur demo site',
      lat: 26.91,
      lng: 75.8,
      name: 'Webhook Tester',
      email: 'webhook@example.com',
      phone: '+91 98765 11111',
      startDate: dates[12],
      endDate: dates[13],
    });
  assert.equal(res.status, 201);
  const bId = res.body.id;
  await approve(bId);

  const orderRes = await customerAgent
    .post('/api/payments/create-order')
    .set('Origin', origin)
    .send({ bookingId: bId });
  assert.equal(orderRes.status, 201);

  const webhookPayload = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: 'pay_webhook_789',
          order_id: orderRes.body.orderId,
        },
      },
    },
  });
  const sig = crypto
    .createHmac('sha256', testKeySecret)
    .update(webhookPayload)
    .digest('hex');

  const hookRes = await request(app)
    .post('/api/payments/webhook')
    .set('Content-Type', 'application/json')
    .set('x-razorpay-signature', sig)
    .send(webhookPayload);
  assert.equal(hookRes.status, 200);
  assert.equal(hookRes.body.ok, true);

  const updated = await Booking.findById(bId).lean();
  assert.equal(updated.paymentStatus, 'paid');
  assert.equal(updated.status, 'Confirmed');
  assert.equal(updated.razorpayPaymentId, 'pay_webhook_789');

  const badHook = await request(app)
    .post('/api/payments/webhook')
    .set('Content-Type', 'application/json')
    .set('x-razorpay-signature', 'bad_sig')
    .send(webhookPayload);
  assert.equal(badHook.status, 400);
});

test('expireAbandonedBookings cancels overdue unpaid Approved bookings only', async () => {
  const { expireAbandonedBookings } = await import('../src/services/bookingExpiry.js');
  const dates = bookedDates(today(), 25);
  const oldBooking = await Booking.create({
    equipment: equipment._id,
    equipmentName: equipment.name,
    name: 'Old Unpaid',
    email: 'old@example.com',
    phone: '+91 98765 22222',
    startDate: dates[15],
    endDate: dates[16],
    totalDays: 2,
    units: 1,
    dailyRateCents: 15000,
    totalCents: 30000,
    bookedDays: [dates[15], dates[16]],
    status: 'Approved',
    paymentStatus: 'unpaid',
  });
  await Booking.collection.updateOne(
    { _id: oldBooking._id },
    { $set: { approvedAt: new Date(Date.now() - 45 * 60_000) } }
  );

  const recentBooking = await Booking.create({
    equipment: equipment._id,
    equipmentName: equipment.name,
    name: 'Recent Unpaid',
    email: 'recent@example.com',
    phone: '+91 98765 33333',
    startDate: dates[18],
    endDate: dates[19],
    totalDays: 2,
    units: 1,
    dailyRateCents: 15000,
    totalCents: 30000,
    bookedDays: [dates[18], dates[19]],
    status: 'Approved',
    paymentStatus: 'unpaid',
  });

  const { expiredCount } = await expireAbandonedBookings({ maxAgeMinutes: 30 });
  assert.ok(expiredCount >= 1);

  const oldAfter = await Booking.findById(oldBooking._id).lean();
  const recentAfter = await Booking.findById(recentBooking._id).lean();
  assert.equal(oldAfter.status, 'Cancelled');
  assert.equal(recentAfter.status, 'Approved');
});

test('refundBookingPayment falls back to refund_pending on error and succeeds on retry', async () => {
  const { refundBookingPayment } =
    await import('../src/controllers/paymentController.js');
  const dates = bookedDates(today(), 25);
  const paidBooking = await Booking.create({
    equipment: equipment._id,
    equipmentName: equipment.name,
    name: 'Refund Tester',
    email: 'refund@example.com',
    phone: '+91 98765 44444',
    startDate: dates[20],
    endDate: dates[21],
    totalDays: 2,
    units: 1,
    dailyRateCents: 15000,
    totalCents: 30000,
    bookedDays: [dates[20], dates[21]],
    status: 'Cancelled',
    paymentStatus: 'paid',
    razorpayPaymentId: 'pay_refund_test_1',
  });

  const failingClient = {
    payments: {
      refund: async () => {
        throw new Error('Razorpay temporary outage');
      },
    },
  };
  const firstTry = await refundBookingPayment(paidBooking, {
    actor: 'admin@example.com',
    razorpayClient: failingClient,
  });
  assert.equal(firstTry.refunded, false);
  assert.equal(firstTry.pending, true);
  assert.equal(paidBooking.paymentStatus, 'refund_pending');

  const workingClient = {
    payments: {
      refund: async () => ({ id: 'rfnd_mock_123' }),
    },
  };
  const retry = await refundBookingPayment(paidBooking, {
    actor: 'admin@example.com',
    razorpayClient: workingClient,
  });
  assert.equal(retry.refunded, true);
  assert.equal(retry.refundId, 'rfnd_mock_123');
  assert.equal(paidBooking.paymentStatus, 'refunded');
});
