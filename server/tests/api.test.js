import { before, after, test } from 'node:test';
import { User as FieldWorker } from '../src/models/index.js';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { Equipment, Booking, AuditLog, User } from '../src/models/index.js';
import { bookedDates, today } from '@fieldwork/shared/rental';
let mongo, app, equipment, admin, bookingId, uploadsDir;
const origin = 'http://127.0.0.1:5173';
const password = 'test-only-long-password';
let payload;
before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([Equipment.init(), Booking.init(), AuditLog.init(), User.init()]);
  equipment = await Equipment.create({
    slug: 'generator',
    name: '7000W Generator',
    category: 'Power & Electrical',
    description: 'Portable site power',
    dailyRateCents: 8500,
  });
  uploadsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fieldwork-uploads-'));
  app = createApp({
    sessionSecret: 'test-secret-with-more-than-thirty-two-characters',
    adminEmail: 'admin@example.com',
    adminPasswordHash: await bcrypt.hash(password, 12),
    origin,
    uploadsDir,
  });
  admin = request.agent(app);
  await admin
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'admin@example.com', password })
    .expect(200);
  const dates = bookedDates(today(), 10);
  payload = {
    address: 'Jaipur demo site',
    lat: 26.91,
    lng: 75.8,
    equipmentId: String(equipment._id),
    name: 'Example Contractor',
    email: 'person@example.com',
    phone: '+1 555 123 4567',
    company: '',
    startDate: dates[2],
    endDate: dates[4],
  };
});
after(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
  if (uploadsDir) await fs.rm(uploadsDir, { recursive: true, force: true });
});
test('customer ownership, extensions, assigned handover and inspection holds', async () => {
  const app = createApp({
    sessionSecret: 'isolated-field-test-secret-with-enough-characters',
    adminEmail: 'admin@example.com',
    adminPasswordHash: await bcrypt.hash(password, 12),
    origin,
  });
  const customer = request.agent(app),
    visitor = request.agent(app),
    manager = request.agent(app),
    worker = request.agent(app);
  const post = (agent, path, body) => agent.post(path).set('Origin', origin).send(body);
  for (const [agent, email] of [
    [customer, 'owner@example.com'],
    [visitor, 'other@example.com'],
  ]) {
    const credentials = { email, password: 'customer-password-123' };
    await post(agent, '/api/customer/register', {
      ...credentials,
      name: 'Customer',
    }).expect(201);
    await post(agent, '/api/customer/login', credentials).expect(200);
  }
  await post(manager, '/api/admin/login', {
    email: 'admin@example.com',
    password,
  }).expect(200);
  const assignee = await FieldWorker.create({
    name: 'Driver',
    email: 'driver@demo.test',
    role: 'staff',
    passwordHash: await bcrypt.hash(password, 12),
  });
  await post(worker, '/api/admin/login', { email: assignee.email, password }).expect(200);
  const machine = await Equipment.create({
    slug: 'field-lift',
    name: 'Lift',
    quantity: 2,
    category: 'Heavy Machinery',
    dailyRateCents: 10000,
  });
  const days = bookedDates(today(), 6);
  const { body: b } = await post(customer, '/api/bookings', {
    ...payload,
    equipmentId: String(machine._id),
    startDate: days[0],
    endDate: days[1],
    units: 2,
  }).expect(201);
  const url = '/api/admin/field/' + b.id;
  try {
    await manager
      .patch('/api/admin/bookings/' + b.id)
      .set('Origin', origin)
      .send({ status: 'Approved' })
      .expect(200);
    await post(manager, '/api/admin/bookings/' + b.id + '/mark-paid', {}).expect(200);
    assert.equal((await visitor.get('/api/customer/rentals')).body.items.length, 0);
    await post(visitor, '/api/customer/' + b.id + '/requests', {
      kind: 'extension',
      date: days[2],
    }).expect(409);
    await post(customer, '/api/customer/' + b.id + '/requests', {
      kind: 'extension',
      date: days[2],
    }).expect(200);
    const quote = await post(manager, url + '/review', {
      approve: true,
      preview: true,
    }).expect(200);
    assert.equal(quote.body.additionalCharge, 20000);
    assert.equal(
      (await customer.get('/api/customer/rentals')).body.items[0].endDate,
      days[1]
    );
    await post(manager, url + '/review', { approve: true }).expect(200);
    assert.equal(
      (await customer.get('/api/customer/rentals')).body.items[0].totalCents,
      60000
    );
    await post(manager, '/api/admin/bookings/' + b.id + '/mark-paid', {}).expect(200);
    await post(customer, '/api/customer/' + b.id + '/requests', {
      kind: 'collection',
      date: days[1],
    }).expect(200);
    await post(manager, url + '/review', { approve: true }).expect(200);
    await post(worker, url + '/finish', { kind: 'delivery', units: 2 }).expect(404);

    // Assigning delivery for a future date blocks premature completion until that day
    await post(manager, url + '/assign', {
      kind: 'delivery',
      assignee: String(assignee._id),
      address: 'Site 1',
      contact: 'Site lead',
      dueAt: `${days[1]}T09:00:00.000Z`,
    }).expect(200);
    await post(worker, url + '/finish', { kind: 'delivery', units: 2 }).expect(409);

    // Scheduling delivery after endDate is rejected
    await post(manager, url + '/assign', {
      kind: 'delivery',
      assignee: String(assignee._id),
      address: 'Site 1',
      contact: 'Site lead',
      dueAt: `${days[4]}T09:00:00.000Z`,
    }).expect(400);
    // Scheduling pickup before endDate is rejected
    await post(manager, url + '/assign', {
      kind: 'pickup',
      assignee: String(assignee._id),
      address: 'Site 1',
      contact: 'Site lead',
      dueAt: new Date().toISOString(),
    }).expect(400);

    // Move endDate to today so pickup can be scheduled and completed today
    await Booking.updateOne({ _id: b.id }, { $set: { endDate: days[0] } });

    for (const kind of ['delivery', 'pickup']) {
      await post(manager, url + '/assign', {
        kind,
        assignee: String(assignee._id),
        address: 'Site 1',
        contact: 'Site lead',
        dueAt: new Date().toISOString(),
      }).expect(200);
      await post(worker, url + '/finish', {
        kind,
        units: 2,
        damaged: kind === 'pickup' ? 1 : 0,
        notes: 'Inspect wheel',
      }).expect(200);
    }
    await post(customer, '/api/bookings', {
      ...payload,
      equipmentId: String(machine._id),
      units: 2,
    }).expect(409);
    await post(manager, url + '/release', {}).expect(200);
  } finally {
    await Booking.deleteMany({ equipment: machine._id });
    await Equipment.deleteOne({ _id: machine._id });
    await FieldWorker.deleteOne({ _id: assignee._id });
  }
});
test('search is literal, validated, and category-aware', async () => {
  const found = await request(app).get(
    '/api/equipment?q=7000W&category=Power%20%26%20Electrical'
  );
  assert.equal(found.body.total, 1);
  const detail = await request(app).get(`/api/equipment/${equipment._id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.name, '7000W Generator');
  const missing = await request(app).get('/api/not-a-route');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, 'Endpoint not found.');
  assert.equal((await request(app).get('/api/equipment?q=.*')).body.total, 0);
  assert.equal((await request(app).get('/api/equipment?q[$ne]=x')).status, 400);
  assert.equal((await request(app).get('/api/equipment/invalid')).status, 400);
});
test('admin data and mutations require authentication', async () => {
  assert.equal((await request(app).get('/api/admin/bookings')).status, 401);
  assert.equal((await request(app).get('/api/admin/session')).status, 401);
  assert.equal(
    (
      await request(app)
        .patch(`/api/admin/bookings/${equipment._id}`)
        .set('Origin', origin)
        .send({ status: 'Completed' })
    ).status,
    401
  );
});
test('cross-origin requests and price tampering fail', async () => {
  assert.equal(
    (
      await request(app)
        .post('/api/bookings')
        .set('Origin', 'https://evil.example')
        .send(payload)
    ).status,
    403
  );
  assert.equal(
    (
      await admin
        .post('/api/bookings')
        .set('Origin', origin)
        .send({ ...payload, totalCents: 1 })
    ).status,
    400
  );
  assert.equal(
    (
      await admin
        .post('/api/bookings')
        .set('Origin', origin)
        .send({ ...payload, startDate: '2020-01-01', endDate: '2020-01-02' })
    ).status,
    400
  );
});
test('simultaneous overlapping requests create exactly one booking', async () => {
  const results = await Promise.all(
    [1, 2].map(() => admin.post('/api/bookings').set('Origin', origin).send(payload))
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const saved = results.find((r) => r.status === 201).body;
  assert.equal(saved.totalCents, 25500);
  assert.equal(saved.totalDays, 3);
  bookingId = saved.id;
  assert.equal(await Booking.countDocuments(), 1);
});
test('authenticated staff can manage reservations; conflicts also block reactivation', async () => {
  assert.equal(
    (
      await admin
        .post('/api/admin/login')
        .set('Origin', origin)
        .send({ email: 'admin@example.com', password: 'wrong' })
    ).status,
    401
  );
  const login = await admin
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'admin@example.com', password });
  assert.equal(login.status, 200);
  const session = await admin.get('/api/admin/session');
  assert.equal(session.status, 200);
  assert.equal(session.body.authenticated, true);
  assert.match(login.headers['set-cookie'][0], /HttpOnly/);
  assert.match(login.headers['set-cookie'][0], /SameSite=Strict/);
  assert.equal((await admin.get('/api/admin/bookings')).body.total, 1);
  for (const status of ['Approved', 'Confirmed', 'Completed'])
    assert.equal(
      (
        await admin
          .patch(`/api/admin/bookings/${bookingId}`)
          .set('Origin', origin)
          .send({ status })
      ).status,
      200
    );
  const replacement = await admin
    .post('/api/bookings')
    .set('Origin', origin)
    .send(payload)
    .expect(201);
  await admin
    .patch('/api/admin/bookings/' + replacement.body.id)
    .set('Origin', origin)
    .send({ status: 'Approved' })
    .expect(200);
  assert.equal(
    (
      await admin
        .patch(`/api/admin/bookings/${bookingId}`)
        .set('Origin', origin)
        .send({ status: 'Pending' })
    ).status,
    400
  );
  const otherDates = bookedDates(today(), 10);
  const secondBooking = await admin
    .post('/api/bookings')
    .set('Origin', origin)
    .send({ ...payload, startDate: otherDates[6], endDate: otherDates[7] });
  assert.equal(secondBooking.status, 201);
  assert.equal(
    (
      await admin
        .patch(`/api/admin/bookings/${secondBooking.body.id}`)
        .set('Origin', origin)
        .send({ status: 'Completed' })
    ).status,
    400
  );
  assert.equal(
    (
      await admin
        .patch(`/api/admin/bookings/${secondBooking.body.id}`)
        .set('Origin', origin)
        .send({ status: 'Cancelled' })
    ).status,
    200
  );
  assert.equal(
    (
      await admin
        .patch(`/api/admin/bookings/${secondBooking.body.id}`)
        .set('Origin', origin)
        .send({ status: 'Confirmed' })
    ).status,
    400
  );
  assert.equal(
    (await admin.post('/api/admin/logout').set('Origin', origin).send({})).status,
    200
  );
  assert.equal((await admin.get('/api/admin/bookings')).status, 401);
});

test('date-range availability reflects active bookings and filters equipment', async () => {
  const dates = bookedDates(today(), 10);
  const avail = await request(app).get(
    `/api/equipment/${equipment._id}/availability?startDate=${dates[0]}&endDate=${dates[9]}`
  );
  assert.equal(avail.status, 200);
  assert.deepEqual(avail.body.bookedDays, dates.slice(2, 5));

  const overlapping = await request(app).get(
    `/api/equipment?startDate=${dates[3]}&endDate=${dates[6]}`
  );
  assert.equal(overlapping.status, 200);
  assert.equal(overlapping.body.items[0].available, false);

  const onlyAvailable = await request(app).get(
    `/api/equipment?startDate=${dates[3]}&endDate=${dates[6]}&availableOnly=true`
  );
  assert.equal(onlyAvailable.status, 200);
  assert.equal(onlyAvailable.body.total, 0);

  const freeWindow = await request(app).get(
    `/api/equipment?startDate=${dates[5]}&endDate=${dates[7]}&availableOnly=true`
  );
  assert.equal(freeWindow.status, 200);
  assert.equal(freeWindow.body.total, 1);
  assert.equal(freeWindow.body.items[0].available, true);

  assert.equal(
    (await request(app).get(`/api/equipment?startDate=${dates[0]}`)).status,
    400
  );
});

test('admin equipment CRUD supports image upload, validation, and active-booking guard', async () => {
  assert.equal(
    (
      await request(app)
        .post('/api/admin/equipment')
        .set('Origin', origin)
        .send({ name: 'Unauth', category: 'Power Tools', dailyRateCents: 1000 })
    ).status,
    401
  );

  await admin
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'admin@example.com', password });

  const pngBytes = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
  );

  const badFile = await admin
    .post('/api/admin/equipment')
    .set('Origin', origin)
    .field('name', 'Bad File Tool')
    .field('category', 'Power Tools')
    .field('dailyRateCents', '2500')
    .attach('image', Buffer.from('not-an-image'), {
      filename: 'test.txt',
      contentType: 'text/plain',
    });
  assert.equal(badFile.status, 400);

  const created = await admin
    .post('/api/admin/equipment')
    .set('Origin', origin)
    .field('name', 'Concrete Saw')
    .field('category', 'Power Tools')
    .field('dailyRateCents', '45000')
    .field('description', 'Heavy-duty wet/dry cut-off saw')
    .field('specs', JSON.stringify({ Blade: '350 mm', Power: '4.8 kW' }))
    .attach('image', pngBytes, { filename: 'saw.png', contentType: 'image/png' });
  assert.equal(created.status, 201);
  assert.equal(created.body.slug, 'concrete-saw');
  assert.match(created.body.image, /^\/api\/uploads\/equipment\/.+\.png$/);

  const served = await request(app).get(created.body.image);
  assert.equal(served.status, 200);

  const duplicate = await admin.post('/api/admin/equipment').set('Origin', origin).send({
    slug: 'concrete-saw',
    name: 'Concrete Saw 2',
    category: 'Power Tools',
    dailyRateCents: 45000,
  });
  assert.equal(duplicate.status, 409);

  const updated = await admin
    .patch(`/api/admin/equipment/${created.body._id}`)
    .set('Origin', origin)
    .send({ dailyRateCents: 50000 });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.dailyRateCents, 50000);

  const blockedDelete = await admin
    .delete(`/api/admin/equipment/${equipment._id}`)
    .set('Origin', origin);
  assert.equal(blockedDelete.status, 409);

  const deleted = await admin
    .delete(`/api/admin/equipment/${created.body._id}`)
    .set('Origin', origin);
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.deleted, true);

  const missingImage = await request(app).get(created.body.image);
  assert.equal(missingImage.status, 404);
});

test('equipment quantity and booking units (max 3) enforce capacity', async () => {
  const multi = await Equipment.create({
    slug: 'multi-compactor',
    name: 'Plate Compactor',
    category: 'Compaction',
    dailyRateCents: 10000,
    quantity: 4,
  });
  const dates = bookedDates(today(), 10);
  const base = {
    address: 'Jaipur demo site',
    lat: 26.91,
    lng: 75.8,
    equipmentId: String(multi._id),
    name: 'Fleet User',
    email: 'fleet@example.com',
    phone: '+1 555 222 3333',
    company: '',
    startDate: dates[1],
    endDate: dates[2],
  };

  assert.equal(
    (
      await admin
        .post('/api/bookings')
        .set('Origin', origin)
        .send({ ...base, units: 4 })
    ).status,
    400
  );

  const b1 = await admin
    .post('/api/bookings')
    .set('Origin', origin)
    .send({ ...base, units: 2 });
  assert.equal(b1.status, 201);
  assert.equal(b1.body.units, 2);
  assert.equal(b1.body.totalCents, 40000);

  const approve = (id) =>
    admin
      .patch('/api/admin/bookings/' + id)
      .set('Origin', origin)
      .send({ status: 'Approved' })
      .expect(200);
  await approve(b1.body.id);
  const availPartial = await request(app).get(
    `/api/equipment/${multi._id}/availability?startDate=${dates[0]}&endDate=${dates[4]}`
  );
  assert.equal(availPartial.status, 200);
  assert.equal(availPartial.body.quantity, 4);
  assert.deepEqual(availPartial.body.bookedDays, []);
  assert.equal(availPartial.body.bookedCounts[dates[1]], 2);

  const b2 = await admin
    .post('/api/bookings')
    .set('Origin', origin)
    .send({ ...base, units: 2 });
  assert.equal(b2.status, 201);

  await approve(b2.body.id);
  const b3 = await admin
    .post('/api/bookings')
    .set('Origin', origin)
    .send({ ...base, units: 1 });
  assert.equal(b3.status, 409);

  const availFull = await request(app).get(
    `/api/equipment/${multi._id}/availability?startDate=${dates[0]}&endDate=${dates[4]}`
  );
  assert.deepEqual(availFull.body.bookedDays, [dates[1], dates[2]]);

  const single = await Equipment.create({
    slug: 'today-booked-saw',
    name: 'Today Booked Saw',
    category: 'Power Tools',
    dailyRateCents: 5000,
    quantity: 1,
  });
  const singleBooking = await admin
    .post('/api/bookings')
    .set('Origin', origin)
    .send({
      address: 'Jaipur demo site',
      lat: 26.91,
      lng: 75.8,
      equipmentId: String(single._id),
      name: 'Today Renter',
      email: 'today@example.com',
      phone: '+1 555 999 0000',
      company: '',
      startDate: dates[0],
      endDate: dates[2],
      units: 1,
    });
  await approve(singleBooking.body.id);
  const catalogRes = await request(app).get('/api/equipment?q=Today%20Booked%20Saw');
  assert.equal(catalogRes.status, 200);
  assert.equal(catalogRes.body.items[0].available, false);
  assert.equal(catalogRes.body.items[0].outOfStockUntil, dates[3]);
});

test('admin booking filters and equipment maintenance dates work end-to-end', async () => {
  await admin
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'admin@example.com', password });

  const filteredStatus = await admin.get('/api/admin/bookings?status=Completed');
  assert.equal(filteredStatus.status, 200);
  assert.ok(filteredStatus.body.items.every((b) => b.status === 'Completed'));

  const filteredSearch = await admin.get('/api/admin/bookings?q=Today%20Renter');
  assert.equal(filteredSearch.status, 200);
  assert.equal(filteredSearch.body.total, 1);

  const dates = bookedDates(today(), 10);
  const maintEq = await admin
    .post('/api/admin/equipment')
    .set('Origin', origin)
    .send({
      name: 'Serviced Lift',
      category: 'Heavy Machinery',
      dailyRateCents: 20000,
      quantity: 2,
      maintenanceDates: [dates[4]],
    });
  assert.equal(maintEq.status, 201);
  assert.deepEqual(maintEq.body.maintenanceDates, [dates[4]]);

  const blockedByMaint = await admin.post('/api/bookings').set('Origin', origin).send({
    address: 'Jaipur demo site',
    lat: 26.91,
    lng: 75.8,
    equipmentId: maintEq.body._id,
    name: 'Maint Test',
    email: 'maint@example.com',
    phone: '+1 555 111 2222',
    company: '',
    startDate: dates[3],
    endDate: dates[5],
    units: 1,
  });
  assert.equal(blockedByMaint.status, 409);

  const availMaint = await request(app).get(
    `/api/equipment/${maintEq.body._id}/availability?startDate=${dates[0]}&endDate=${dates[6]}`
  );
  assert.equal(availMaint.status, 200);
  assert.deepEqual(availMaint.body.maintenanceDates, [dates[4]]);
  assert.ok(availMaint.body.bookedDays.includes(dates[4]));

  const csvRes = await admin.get('/api/admin/bookings/export?status=Completed');
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers['content-type'], /text\/csv/);
  assert.match(csvRes.text, /"Booking ID","Customer","Email"/);

  const logsRes = await admin.get('/api/admin/audit-logs');
  assert.equal(logsRes.status, 200);
  assert.ok(logsRes.body.total >= 1);
  assert.ok(logsRes.body.items.some((l) => l.action === 'equipment.created'));
});

test('reports distinguish when requests arrive from when the equipment is booked', async () => {
  const url = '/api/admin/reports?from=2020-02-01&to=2020-02-29';
  await request(app).get(url).expect(401);
  const staff = request.agent(app);
  await staff
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'admin@example.com', password })
    .expect(200);
  const fixture = {
    equipment: equipment._id,
    equipmentName: 'Generator',
    units: 2,
    startDate: '2020-02-10',
    endDate: '2020-03-01',
    totalCents: 17000,
    status: 'Confirmed',
  };
  await Booking.collection.insertMany([
    {
      ...fixture,
      createdAt: new Date('2020-01-31T18:30:00Z'),
      paidAmountCents: 17000,
      paidAt: new Date('2020-02-03T10:00:00Z'),
      priorCollections: [{ at: new Date('2020-01-10'), amount: 2000 }],
    },
    {
      ...fixture,
      status: 'Approved',
      totalCents: 5000,
      paidAmountCents: 0,
      paymentStatus: 'unpaid',
      createdAt: new Date('2020-02-29T18:29:59Z'),
    },
    {
      ...fixture,
      status: 'Cancelled',
      createdAt: new Date('2020-01-31T18:29:59Z'),
      paidAmountCents: 1000,
      paidAt: new Date('2020-01-31T10:00:00Z'),
      refundedAt: new Date('2020-02-05'),
    },
    { ...fixture, createdAt: new Date('2020-02-29T23:59:59Z'), status: 'Cancelled' },
  ]);
  const { body } = await staff.get(url).expect(200);
  assert.deepEqual(
    body.days.sort((a, b) => a._id.localeCompare(b._id)),
    [
      { _id: '2020-02-01', count: 1 },
      { _id: '2020-02-29', count: 1 },
    ]
  );
  assert.deepEqual(body.paymentDays, [
    { _id: '2020-02-03', collected: 15000, refunded: 0 },
    { _id: '2020-02-05', collected: 0, refunded: 1000 },
  ]);
  assert.deepEqual(body.payments, {
    collected: 15000,
    refunded: 1000,
    net: 14000,
    awaiting: 5000,
  });
  assert.equal(
    body.previous.reduce((sum, row) => sum + row.count, 0),
    1
  );
  assert.equal(body.equipment[0].units, 4);
  assert.equal(body.statuses.find((row) => row._id === 'Confirmed').value, 17000);
  assert.deepEqual(body.schedule.map((row) => row.status).sort(), [
    'Approved',
    'Confirmed',
  ]);
});

test('report utilization, attention drilldowns and schedule pagination', async () => {
  const admin = request.agent(app);
  await admin
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'admin@example.com', password })
    .expect(200);
  const [day, tomorrow, last] = bookedDates(today(), 3);
  const machine = await Equipment.create({
    slug: 'report-roller',
    name: 'Report roller',
    category: 'Heavy Machinery',
    quantity: 3,
    dailyRateCents: 100,
    maintenanceDates: [tomorrow],
  });
  const base = {
    equipment: machine._id,
    equipmentName: machine.name,
    startDate: day,
    endDate: last,
    createdAt: new Date('2020-01-01'),
    status: 'Pending',
  };
  try {
    await Booking.collection.insertMany([
      ...Array.from({ length: 21 }, () => ({ ...base })),
      {
        ...base,
        status: 'Approved',
        approvedAt: new Date(Date.now() - 20 * 3600000),
        paymentStatus: 'pending',
      },
      {
        ...base,
        status: 'Approved',
        approvedAt: new Date(Date.now() - 2 * 3600000),
        paymentStatus: 'pending',
      },
      { ...base, status: 'Confirmed', units: 2, endDate: day },
      { ...base, status: 'Completed', startDate: last, damagedUnits: 1 },
      { ...base, status: 'Cancelled', units: 3 },
    ]);
    const url = '/api/admin/reports?from=' + day + '&to=' + last;
    const { body } = await admin.get(url).expect(200);
    const dashboard = await admin.get('/api/admin/dashboard').expect(200);
    assert.deepEqual(dashboard.body.attention, body.attention);
    assert.equal(dashboard.body.day, day);
    assert.ok(dashboard.body.tasks.length > 0 && dashboard.body.tasks.length <= 8);
    const row = body.utilization.find((item) => item.id === String(machine._id));
    assert.equal(row.scheduled, 3);
    assert.equal(row.capacity, 4);
    assert.equal(body.attention.paymentDue, 1);
    const filtered = await admin
      .get(
        '/api/admin/bookings?equipmentId=' +
          machine._id +
          '&startDate=' +
          day +
          '&endDate=' +
          last
      )
      .expect(200);
    assert.ok(
      filtered.body.items.every((item) => String(item.equipment) === String(machine._id))
    );
    for (const [attention, count] of Object.entries(body.attention)) {
      const list = await admin
        .get('/api/admin/bookings?attention=' + attention)
        .expect(200);
      assert.equal(list.body.total, count);
    }
    const historical = await admin
      .get('/api/admin/reports?from=2020-01-01&to=2020-01-01')
      .expect(200);
    assert.deepEqual(historical.body.attention, body.attention);
    assert.ok(body.scheduleTotal >= 22);
    assert.equal(body.schedule.length, 20);
    const next = await admin
      .get('/api/admin/reports/schedule?from=' + day + '&to=' + last + '&page=2')
      .expect(200);
    assert.equal(next.body.schedulePage, 2);
    assert.equal(next.body.scheduleTotal, body.scheduleTotal);
    const firstIds = new Set(body.schedule.map((b) => b._id));
    assert.ok(next.body.schedule.every((b) => !firstIds.has(b._id)));
  } finally {
    await Booking.deleteMany({ equipment: machine._id });
    await Equipment.deleteOne({ _id: machine._id });
  }
});

test('multi-user RBAC enforces role permissions, session revocation, and last-admin guard', async () => {
  const app = createApp({
    origin,
    sessionSecret: 'isolated-permission-suite-session-secret',
    adminEmail: 'admin@example.com',
    adminPasswordHash: await bcrypt.hash(password, 12),
  });
  const admin = request.agent(app);
  await admin
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'admin@example.com', password })
    .expect(200);
  const sessionRes = await admin.get('/api/admin/session').expect(200);
  assert.equal(sessionRes.body.user.role, 'admin');
  assert.equal(sessionRes.body.user.email, 'admin@example.com');

  const listRes = await admin.get('/api/admin/users').expect(200);
  assert.equal(listRes.body.items.length, 1);
  const adminUser = listRes.body.items[0];

  // Admin cannot deactivate or delete themselves
  await admin
    .patch(`/api/admin/users/${adminUser.id}`)
    .set('Origin', origin)
    .send({ isActive: false })
    .expect(400);
  await admin
    .delete(`/api/admin/users/${adminUser.id}`)
    .set('Origin', origin)
    .expect(400);

  // Create a staff user and a manager user
  const staffUser = (
    await admin
      .post('/api/admin/users')
      .set('Origin', origin)
      .send({
        name: 'Desk Operator',
        email: 'desk@example.com',
        password: 'staff-password-123',
        role: 'staff',
      })
      .expect(201)
  ).body;
  assert.equal(staffUser.role, 'staff');

  const managerUser = (
    await admin
      .post('/api/admin/users')
      .set('Origin', origin)
      .send({
        name: 'Ops Manager',
        email: 'manager@example.com',
        password: 'manager-password-123',
        role: 'manager',
      })
      .expect(201)
  ).body;

  // Staff can read bookings, cannot export CSV, manage equipment, view reports, or manage users
  const deskAgent = request.agent(app);
  const deskLogin = await deskAgent
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'desk@example.com', password: 'staff-password-123' })
    .expect(200);
  assert.equal(deskLogin.body.user.role, 'staff');

  await deskAgent.get('/api/payments/' + bookingId).expect(403);
  await deskAgent
    .post('/api/payments/create-order')
    .set('Origin', origin)
    .send({ bookingId })
    .expect(403);
  await deskAgent.get('/api/admin/bookings').expect(403);
  await deskAgent.get('/api/admin/field').expect(200);
  await deskAgent.get('/api/admin/bookings/export').expect(403);
  await deskAgent.get('/api/admin/dashboard').expect(403);
  await deskAgent.get('/api/admin/reports').expect(403);
  await deskAgent.get('/api/admin/audit-logs').expect(403);
  await deskAgent.get('/api/admin/users').expect(403);
  await deskAgent
    .post('/api/admin/equipment')
    .set('Origin', origin)
    .send({
      name: 'Blocked Item',
      category: 'Power Tools',
      dailyRateCents: 1000,
    })
    .expect(403);

  // Manager can export CSV and view reports, cannot delete equipment or manage users
  const managerAgent = request.agent(app);
  await managerAgent
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'manager@example.com', password: 'manager-password-123' })
    .expect(200);
  await managerAgent.get('/api/payments/' + bookingId).expect(200);
  await managerAgent.get('/api/admin/dashboard').expect(200);
  await managerAgent.get('/api/admin/bookings/export').expect(200);
  await managerAgent.get('/api/admin/reports?from=2020-02-01&to=2020-02-29').expect(200);
  await managerAgent
    .delete(`/api/admin/equipment/${equipment._id}`)
    .set('Origin', origin)
    .expect(403);
  await managerAgent.get('/api/admin/users').expect(403);

  // Deactivating staff immediately invalidates their active session
  await admin
    .patch(`/api/admin/users/${staffUser.id}`)
    .set('Origin', origin)
    .send({ isActive: false })
    .expect(200);
  await deskAgent.get('/api/admin/bookings').expect(401);

  // Viewer role is removed and rejected
  await admin
    .post('/api/admin/users')
    .set('Origin', origin)
    .send({
      name: 'Removed Role',
      email: 'viewer@example.com',
      password: 'viewer-password-123',
      role: 'viewer',
    })
    .expect(400);

  // Reactivate staff with mustChangePassword, create walk-in booking, inspect, and adjust billing
  await admin
    .patch(`/api/admin/users/${staffUser.id}`)
    .set('Origin', origin)
    .send({ isActive: true, mustChangePassword: true })
    .expect(200);

  const deskLogin2 = await deskAgent
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'desk@example.com', password: 'staff-password-123' })
    .expect(200);
  assert.equal(deskLogin2.body.user.mustChangePassword, true);

  // Self-service password change clears mustChangePassword
  await deskAgent
    .post('/api/admin/change-password')
    .set('Origin', origin)
    .send({
      currentPassword: 'staff-password-123',
      newPassword: 'staff-new-password-456',
    })
    .expect(200);
  const deskSession = await deskAgent.get('/api/admin/session').expect(200);
  assert.equal(deskSession.body.user.mustChangePassword, false);

  // User can save phone & company once via /api/admin/profile and retrieve them from session
  const profileRes = await deskAgent
    .patch('/api/admin/profile')
    .set('Origin', origin)
    .send({ phone: '+91 98765 43210', company: 'Apex Builders' })
    .expect(200);
  assert.equal(profileRes.body.user.phone, '+91 98765 43210');
  assert.equal(profileRes.body.user.company, 'Apex Builders');
  const refreshedSession = await deskAgent.get('/api/admin/session').expect(200);
  assert.equal(refreshedSession.body.user.phone, '+91 98765 43210');
  assert.equal(refreshedSession.body.user.company, 'Apex Builders');

  // Managers create walk-ins; field staff cannot modify arbitrary bookings.
  const walkInDates = bookedDates(today(), 25);
  const walkIn = (
    await managerAgent
      .post('/api/admin/bookings')
      .set('Origin', origin)
      .send({
        equipmentId: String(equipment._id),
        name: 'Walk-in Customer',
        email: 'walkin@example.com',
        phone: '+1 555 987 6543',
        company: 'Site Co',
        startDate: walkInDates[18],
        endDate: walkInDates[19],
        units: 1,
      })
      .expect(201)
  ).body;
  assert.equal(walkIn.status, 'Confirmed');

  await deskAgent
    .patch(`/api/admin/bookings/${walkIn.id}`)
    .set('Origin', origin)
    .send({ status: 'Completed' })
    .expect(403);
  const noteRes = await managerAgent
    .patch(`/api/admin/bookings/${walkIn.id}`)
    .set('Origin', origin)
    .send({ inspectionNotes: 'Checked oil and battery on dispatch' })
    .expect(200);
  assert.equal(noteRes.body.inspectionNotes, 'Checked oil and battery on dispatch');

  // Staff cannot adjust billing, manager can
  await deskAgent
    .patch(`/api/admin/bookings/${walkIn.id}/billing`)
    .set('Origin', origin)
    .send({ discountCents: 500 })
    .expect(403);

  const billingRes = await managerAgent
    .patch(`/api/admin/bookings/${walkIn.id}/billing`)
    .set('Origin', origin)
    .send({ discountCents: 1000, extraFeeCents: 500, billingNote: 'Loyalty discount' })
    .expect(200);
  assert.equal(billingRes.body.totalCents, walkIn.totalCents - 500);

  // Audit log filtering by entityType=user and actor
  const userLogs = await admin
    .get('/api/admin/audit-logs?entityType=user&actor=desk%40example.com')
    .expect(200);
  assert.ok(userLogs.body.items.some((l) => l.action === 'user.password_changed'));

  // Clean up created users
  await admin
    .delete(`/api/admin/users/${staffUser.id}`)
    .set('Origin', origin)
    .expect(200);
  await admin
    .delete(`/api/admin/users/${managerUser.id}`)
    .set('Origin', origin)
    .expect(200);
});

test('service areas, maintenance and competing approvals use the same stock rules', async () => {
  const machine = await Equipment.create({
    name: 'QA hoist',
    slug: 'qa-hoist',
    category: 'Heavy Machinery',
    quantity: 1,
    dailyRateCents: 1000,
  });
  const app = createApp({
    origin,
    sessionSecret: 'isolated-stock-suite-session-secret',
    adminEmail: 'admin@example.com',
    adminPasswordHash: await bcrypt.hash(password, 12),
  });
  const manager = request.agent(app);
  await manager
    .post('/api/admin/login')
    .set('Origin', origin)
    .send({ email: 'admin@example.com', password })
    .expect(200);
  const create = (body) => manager.post('/api/bookings').set('Origin', origin).send(body);
  const input = { ...payload, equipmentId: String(machine._id) };
  const approve = (id) =>
    manager
      .patch('/api/admin/bookings/' + id)
      .set('Origin', origin)
      .send({ status: 'Approved' });
  try {
    await create({ ...input, lat: undefined }).expect(400);
    await create({ ...input, lat: 12, lng: 72 }).expect(400);
    const { equipmentId, startDate, endDate, ...contact } = input;
    await manager
      .post('/api/bookings/batch')
      .set('Origin', origin)
      .send({
        ...contact,
        lng: undefined,
        items: [{ equipmentId, startDate, endDate, units: 1 }],
      })
      .expect(400);
    const a = (await create(input).expect(201)).body;
    const b = (await create({ ...input, email: 'second@example.com' }).expect(201)).body;
    await Equipment.updateOne(
      { _id: machine._id },
      { $set: { maintenanceDates: [startDate] } }
    );
    await approve(a.id).expect(409);
    await Equipment.updateOne({ _id: machine._id }, { $set: { maintenanceDates: [] } });
    const results = await Promise.all([approve(a.id), approve(b.id)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const loser = results[0].status === 409 ? a.id : b.id;
    await manager
      .patch('/api/admin/bookings/' + loser)
      .set('Origin', origin)
      .send({ status: 'Cancelled' })
      .expect(200);
    await manager
      .delete('/api/admin/equipment/' + machine._id)
      .set('Origin', origin)
      .expect(409);
  } finally {
    await Booking.deleteMany({ equipment: machine._id });
    await Equipment.deleteOne({ _id: machine._id });
  }
});
