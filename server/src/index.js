import mongoose from 'mongoose';
import MongoStore from 'connect-mongo';
import { config } from './config/env.js';
import {
  Equipment,
  Booking,
  AuditLog,
  User,
  Customer,
  Review,
  BlockedWord,
  ServiceZone,
} from './models/index.js';
import { ensureInitialAdmin } from './controllers/authController.js';
import { expireAbandonedBookings } from './services/bookingExpiry.js';
import { createApp } from './app.js';
await mongoose.connect(config.MONGODB_URI);
await Promise.all([
  Equipment.syncIndexes(),
  Booking.syncIndexes(),
  AuditLog.syncIndexes(),
  User.syncIndexes(),
  Customer.syncIndexes(),
  Review.syncIndexes(),
  BlockedWord.syncIndexes(),
  ServiceZone.syncIndexes(),
]);
await ensureInitialAdmin({
  adminEmail: config.ADMIN_EMAIL,
  adminPasswordHash: config.ADMIN_PASSWORD_HASH,
});
const store = MongoStore.create({ mongoUrl: config.MONGODB_URI, ttl: 8 * 3600 });
const app = createApp({
  sessionSecret: config.SESSION_SECRET,
  adminEmail: config.ADMIN_EMAIL,
  adminPasswordHash: config.ADMIN_PASSWORD_HASH,
  origin: config.APP_ORIGIN,
  store,
  production: config.NODE_ENV === 'production',
  trustProxy: config.TRUST_PROXY === '1' ? 1 : false,
});
const server = app.listen(config.PORT, '127.0.0.1', () =>
  console.log(`Rental API listening on http://127.0.0.1:${config.PORT}`)
);
expireAbandonedBookings().catch((err) =>
  console.error('Initial booking expiry sweep failed:', err.message)
);
const expiryTimer = setInterval(() => {
  expireAbandonedBookings().catch((err) =>
    console.error('Booking expiry sweep failed:', err.message)
  );
}, 5 * 60_000);
expiryTimer.unref();
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () =>
    server.close(async () => {
      await store.close();
      await mongoose.disconnect();
      process.exit(0);
    })
  );
