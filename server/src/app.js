import express from 'express';
import mongoose from 'mongoose';
import swaggerUi from 'swagger-ui-express';
import { openApiSpec } from './docs/openapi.js';
import { customerRoutes, fieldRoutes } from './routes/fieldRoutes.js';
import helmet from 'helmet';
import session from 'express-session';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEquipmentRoutes } from './routes/equipmentRoutes.js';
import { createBookingRoutes } from './routes/bookingRoutes.js';
import { createPaymentRoutes } from './routes/paymentRoutes.js';
import { createAdminRoutes } from './routes/adminRoutes.js';
import { listPublicServiceZones } from './controllers/serviceZoneController.js';
import { createApiSecurity } from './middleware/apiSecurity.js';
import { createRateLimiters } from './middleware/rateLimiters.js';
import { apiNotFound, errorHandler } from './middleware/errorHandler.js';

const clientDist = fileURLToPath(new URL('../../client/dist/', import.meta.url));
const defaultUploadsDir = fileURLToPath(new URL('../uploads', import.meta.url));
export function createApp({
  sessionSecret,
  adminEmail,
  adminPasswordHash,
  origin,
  store,
  production = false,
  trustProxy = false,
  uploadsDir = defaultUploadsDir,
  razorpayClient,
}) {
  const app = express();
  app.locals.razorpayClient = razorpayClient;
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            'https://maps.googleapis.com',
            'https://checkout.razorpay.com',
          ],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://maps.gstatic.com',
            'https://maps.googleapis.com',
            'https://*.ggpht.com',
          ],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          connectSrc: [
            "'self'",
            'https://maps.googleapis.com',
            'https://places.googleapis.com',
            'https://api.razorpay.com',
            'https://lumberjack.razorpay.com',
          ],
          frameSrc: ["'self'", 'https://api.razorpay.com'],
          workerSrc: ["'self'", 'blob:'],
        },
      },
    })
  );
  const limiters = createRateLimiters();
  app.use('/api', limiters.api);
  app.use(
    express.json({
      limit: '12kb',
      verify: (req, res, buf) => {
        req.rawBody = buf;
      },
    })
  );
  app.use('/api', createApiSecurity(origin));
  const baseCookie = {
    httpOnly: true,
    secure: production,
    sameSite: 'strict',
    maxAge: 8 * 3600000,
  };
  const customerSession = session({
    name: 'rental.sid',
    secret: sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    cookie: baseCookie,
  });
  const adminSession = session({
    name: 'rental.admin.sid',
    secret: sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    cookie: baseCookie,
  });
  function bookingAndPaymentSession(req, res, next) {
    const cookieHeader = req.get('cookie') || '';
    if (cookieHeader.includes('rental.sid=')) {
      return customerSession(req, res, () => {
        if (req.session?.customerId) return next();
        if (cookieHeader.includes('rental.admin.sid=')) {
          return adminSession(req, res, next);
        }
        next();
      });
    }
    if (cookieHeader.includes('rental.admin.sid=')) {
      return adminSession(req, res, next);
    }
    return customerSession(req, res, next);
  }
  app.use('/api/uploads', express.static(uploadsDir));
  app.use(
    '/api/customer',
    customerSession,
    customerRoutes(limiters.login, { production })
  );
  app.use('/api/admin/field', adminSession, fieldRoutes());
  app.use('/api/equipment', createEquipmentRoutes());
  app.get('/api/service-zones', listPublicServiceZones);
  app.use(
    '/api/bookings',
    bookingAndPaymentSession,
    createBookingRoutes(limiters.booking)
  );
  app.use(
    '/api/payments',
    bookingAndPaymentSession,
    createPaymentRoutes(limiters.booking, { razorpayClient })
  );
  app.use(
    '/api/admin',
    adminSession,
    createAdminRoutes({
      adminEmail,
      adminPasswordHash,
      production,
      loginLimiter: limiters.login,
      uploadsDir,
    })
  );
  app.get('/api/docs.json', (req, res) => res.json(openApiSpec));
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, { customSiteTitle: 'Fieldwork API Docs' })
  );
  app.get('/api/health', (req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    res
      .status(dbReady ? 200 : 503)
      .json({ ok: dbReady, db: dbReady ? 'connected' : 'disconnected' });
  });
  app.use('/api', apiNotFound);
  if (production) {
    app.use(express.static(clientDist));
    app.get('/{*path}', (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }
  app.use(errorHandler);
  return app;
}
