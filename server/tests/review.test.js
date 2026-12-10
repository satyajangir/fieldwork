import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { ensureInitialAdmin } from '../src/controllers/authController.js';
import {
  BlockedWord,
  Booking,
  Customer,
  Equipment,
  Review,
  User,
} from '../src/models/index.js';
import { bookedDates, today } from '@fieldwork/shared/rental';

let mongo;
let app;
let equipment;
let customerAgent;
let adminAgent;
let completedBookingId;
let pendingBookingId;
const origin = 'http://127.0.0.1:5173';

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([
    Equipment.init(),
    Booking.init(),
    Customer.init(),
    Review.init(),
    BlockedWord.init(),
    User.init(),
  ]);

  const adminPasswordHash = await bcrypt.hash('test-only-long-password', 12);
  await ensureInitialAdmin({
    adminEmail: 'admin@example.com',
    adminPasswordHash,
  });

  equipment = await Equipment.create({
    slug: 'review-test-saw',
    name: 'Concrete Saw',
    category: 'Power & Electrical',
    description: 'Heavy-duty concrete saw',
    dailyRateCents: 9000,
    quantity: 2,
  });

  app = createApp({
    sessionSecret: 'test-secret-with-more-than-thirty-two-characters',
    adminEmail: 'admin@example.com',
    adminPasswordHash,
    origin,
  });

  adminAgent = request.agent(app);
  const adminLoginRes = await adminAgent
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({
      email: 'admin@example.com',
      password: 'test-only-long-password',
    });
  assert.equal(adminLoginRes.status, 200);

  customerAgent = request.agent(app);
  const regRes = await customerAgent
    .post('/api/customer/register')
    .set('Origin', origin)
    .send({
      name: 'Review Tester',
      email: 'reviewer@example.com',
      password: 'strong-customer-password',
    });
  assert.equal(regRes.status, 201);

  const loginRes = await customerAgent
    .post('/api/customer/login')
    .set('Origin', origin)
    .send({
      email: 'reviewer@example.com',
      password: 'strong-customer-password',
    });
  assert.equal(loginRes.status, 200);

  const dates = bookedDates(today(), 10);
  const b1 = await customerAgent
    .post('/api/bookings')
    .set('Origin', origin)
    .send({
      address: 'Jaipur demo site',
      lat: 26.91,
      lng: 75.8,
      equipmentId: String(equipment._id),
      name: 'Review Tester',
      email: 'reviewer@example.com',
      phone: '+91 98765 00001',
      address: '10 Site Road',
      startDate: dates[1],
      endDate: dates[2],
    });
  assert.equal(b1.status, 201);
  completedBookingId = b1.body.id;

  const b2 = await customerAgent
    .post('/api/bookings')
    .set('Origin', origin)
    .send({
      address: 'Jaipur demo site',
      lat: 26.91,
      lng: 75.8,
      equipmentId: String(equipment._id),
      name: 'Review Tester',
      email: 'reviewer@example.com',
      phone: '+91 98765 00001',
      address: '10 Site Road',
      startDate: dates[4],
      endDate: dates[5],
    });
  assert.equal(b2.status, 201);
  pendingBookingId = b2.body.id;

  await Booking.updateOne({ _id: completedBookingId }, { $set: { status: 'Completed' } });
});

after(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test('customer cannot review a non-completed booking', async () => {
  const res = await customerAgent
    .post(`/api/customer/${pendingBookingId}/review`)
    .set('Origin', origin)
    .send({ rating: 5, comment: 'Too early' });
  assert.equal(res.status, 409);
});

test('completed rental review publishes immediately and supports editing with editedAt', async () => {
  const createRes = await customerAgent
    .post(`/api/customer/${completedBookingId}/review`)
    .set('Origin', origin)
    .send({ rating: 4, comment: 'Solid performance' });
  assert.equal(createRes.status, 201);
  assert.equal(createRes.body.review.rating, 4);
  assert.equal(createRes.body.review.editedAt, null);

  let listRes = await request(app).get(`/api/equipment/${equipment._id}/reviews`);
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.totalReviews, 1);
  assert.equal(listRes.body.averageRating, 4);
  assert.equal(listRes.body.items[0].comment, 'Solid performance');

  const editRes = await customerAgent
    .put(`/api/customer/${completedBookingId}/review`)
    .set('Origin', origin)
    .send({ rating: 5, comment: 'Even better after full-day test' });
  assert.equal(editRes.status, 200);
  assert.equal(editRes.body.review.rating, 5);
  assert.ok(editRes.body.review.editedAt);

  listRes = await request(app).get(`/api/equipment/${equipment._id}/reviews`);
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.averageRating, 5);
  assert.equal(listRes.body.items[0].comment, 'Even better after full-day test');
  assert.ok(listRes.body.items[0].editedAt);

  const rentalsRes = await customerAgent.get('/api/customer/rentals');
  assert.equal(rentalsRes.status, 200);
  const reviewedBooking = rentalsRes.body.items.find(
    (item) => String(item._id) === completedBookingId
  );
  assert.equal(reviewedBooking.review.rating, 5);
  assert.ok(reviewedBooking.review.editedAt);
});

test('equipment list filters by minRating', async () => {
  const unrated = await Equipment.create({
    slug: 'review-test-unrated',
    name: 'Unrated Drill',
    category: 'Power & Electrical',
    description: 'No reviews yet',
    dailyRateCents: 4000,
    quantity: 1,
    ratingAverage: 0,
    ratingCount: 0,
  });

  const fiveStarRes = await request(app).get('/api/equipment?minRating=5');
  assert.equal(fiveStarRes.status, 200);
  const ids = fiveStarRes.body.items.map((i) => String(i._id));
  assert.ok(ids.includes(String(equipment._id)));
  assert.ok(!ids.includes(String(unrated._id)));
});

test('admin can manage reviews and custom English/Hindi restricted words', async () => {
  const addEn = await adminAgent
    .post('/api/admin/blocked-words')
    .set('Origin', origin)
    .send({ word: 'spamword', language: 'en' });
  assert.equal(addEn.status, 201);

  const addHi = await adminAgent
    .post('/api/admin/blocked-words')
    .set('Origin', origin)
    .send({ word: 'अवांछित', language: 'hi' });
  assert.equal(addHi.status, 201);

  const blockedEnRes = await customerAgent
    .put(`/api/customer/${completedBookingId}/review`)
    .set('Origin', origin)
    .send({ rating: 5, comment: 'This has spamword inside' });
  assert.equal(blockedEnRes.status, 400);

  const blockedHiRes = await customerAgent
    .put(`/api/customer/${completedBookingId}/review`)
    .set('Origin', origin)
    .send({ rating: 5, comment: 'यह अवांछित शब्द है' });
  assert.equal(blockedHiRes.status, 400);

  // Clean Hinglish/English comment should pass without false positives
  const cleanRes = await customerAgent
    .put(`/api/customer/${completedBookingId}/review`)
    .set('Origin', origin)
    .send({ rating: 5, comment: 'Bahut accha equipment hai, fast delivery' });
  assert.equal(cleanRes.status, 200);

  const adminList = await adminAgent.get('/api/admin/reviews');
  assert.equal(adminList.status, 200);
  assert.equal(adminList.body.total, 1);
  const reviewId = adminList.body.items[0]._id;

  const hideRes = await adminAgent
    .patch(`/api/admin/reviews/${reviewId}`)
    .set('Origin', origin)
    .send({ status: 'hidden', moderationNote: 'Off-topic' });
  assert.equal(hideRes.status, 200);
  assert.equal(hideRes.body.review.status, 'hidden');

  let publicList = await request(app).get(`/api/equipment/${equipment._id}/reviews`);
  assert.equal(publicList.status, 200);
  assert.equal(publicList.body.totalReviews, 0);
  assert.equal(publicList.body.averageRating, 0);
  assert.equal(publicList.body.items.length, 0);

  const publishRes = await adminAgent
    .patch(`/api/admin/reviews/${reviewId}`)
    .set('Origin', origin)
    .send({ status: 'published' });
  assert.equal(publishRes.status, 200);

  publicList = await request(app).get(`/api/equipment/${equipment._id}/reviews`);
  assert.equal(publicList.body.totalReviews, 1);
  assert.equal(publicList.body.averageRating, 5);

  const delWord = await adminAgent
    .delete(`/api/admin/blocked-words/${addEn.body.item._id}`)
    .set('Origin', origin);
  assert.equal(delWord.status, 200);

  const delReview = await adminAgent
    .delete(`/api/admin/reviews/${reviewId}`)
    .set('Origin', origin);
  assert.equal(delReview.status, 200);

  publicList = await request(app).get(`/api/equipment/${equipment._id}/reviews`);
  assert.equal(publicList.body.totalReviews, 0);
});
