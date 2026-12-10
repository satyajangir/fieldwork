import { categories, statuses, userRoles, MAX_BOOKING_UNITS } from '@fieldwork/shared/rental';

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Fieldwork Equipment Rental API',
    version: '1.0.0',
    description:
      'REST API for the Fieldwork equipment rental portal: public catalog, customer self-service rentals, and role-based operations desk.',
  },
  servers: [
    {
      url: '/api',
      description: 'API base path',
    },
  ],
  tags: [
    { name: 'System', description: 'Health and diagnostics' },
    { name: 'Equipment', description: 'Public equipment catalog and availability' },
    { name: 'Bookings', description: 'Public rental booking requests' },
    { name: 'Payments', description: 'Razorpay order creation, verification, and webhooks' },
    { name: 'Customer', description: 'Customer authentication and self-service rentals' },
    { name: 'Admin Auth', description: 'Staff and admin authentication' },
    { name: 'Admin Bookings', description: 'Staff booking management, billing, and export' },
    { name: 'Admin Equipment', description: 'Staff equipment inventory management' },
    { name: 'Field', description: 'Assigned deliveries, collections, and inspections' },
    { name: 'Reports & Audit', description: 'Utilization reports and activity audit logs' },
    { name: 'Users', description: 'Staff account and role management' },
  ],
  components: {
    securitySchemes: {
      sessionCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'rental.sid',
        description: 'HttpOnly session cookie set on login.',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          error: { type: 'string' },
        },
        required: ['error'],
      },
      Equipment: {
        type: 'object',
        properties: {
          _id: { type: 'string', example: '66f1a2b3c4d5e6f7a8b9c0d1' },
          slug: { type: 'string', example: 'compact-mini-excavator' },
          name: { type: 'string', example: 'Compact mini excavator' },
          category: { type: 'string', enum: categories },
          description: { type: 'string' },
          safety: { type: 'string' },
          image: { type: 'string' },
          specs: { type: 'object', additionalProperties: { type: 'string' } },
          dailyRateCents: {
            type: 'integer',
            description: 'Daily rate in integer paise (100 paise = ₹1).',
            example: 750000,
          },
          quantity: { type: 'integer', minimum: 1, example: 2 },
          maintenanceDates: {
            type: 'array',
            items: { type: 'string', format: 'date' },
          },
          availableUnits: { type: 'integer' },
          ratingAverage: { type: 'number', example: 4.8 },
          ratingCount: { type: 'integer', example: 12 },
        },
      },
      BookingInput: {
        type: 'object',
        required: ['equipmentId', 'name', 'email', 'phone', 'startDate', 'endDate'],
        properties: {
          equipmentId: { type: 'string', pattern: '^[a-fA-F\\d]{24}$' },
          name: { type: 'string', maxLength: 100 },
          email: { type: 'string', format: 'email', maxLength: 254 },
          phone: { type: 'string', example: '+91 98765 43210' },
          company: { type: 'string', maxLength: 150 },
          address: { type: 'string', maxLength: 300 },
          placeId: { type: 'string', maxLength: 200 },
          lat: { type: 'number', minimum: -90, maximum: 90 },
          lng: { type: 'number', minimum: -180, maximum: 180 },
          startDate: { type: 'string', format: 'date', example: '2026-12-10' },
          endDate: { type: 'string', format: 'date', example: '2026-12-12' },
          units: { type: 'integer', minimum: 1, maximum: MAX_BOOKING_UNITS, default: 1 },
        },
      },
      BookingCreated: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          status: { type: 'string', enum: statuses },
          totalCents: { type: 'integer' },
          totalDays: { type: 'integer' },
          units: { type: 'integer' },
        },
      },
      LoginInput: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 1, maxLength: 72 },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['System'],
        summary: 'Health check',
        responses: {
          200: {
            description: 'Service is healthy and database is connected.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ok: { type: 'boolean', example: true },
                    db: { type: 'string', example: 'connected' },
                  },
                },
              },
            },
          },
          503: { description: 'Database disconnected.' },
        },
      },
    },
    '/equipment': {
      get: {
        tags: ['Equipment'],
        summary: 'List equipment',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string', maxLength: 80 } },
          { name: 'category', in: 'query', schema: { type: 'string', enum: categories } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
          { name: 'startDate', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'endDate', in: 'query', schema: { type: 'string', format: 'date' } },
          {
            name: 'availableOnly',
            in: 'query',
            schema: { type: 'string', enum: ['true', 'false'] },
          },
          {
            name: 'hasMaintenance',
            in: 'query',
            schema: { type: 'string', enum: ['true', 'false'] },
          },
          {
            name: 'minRating',
            in: 'query',
            schema: { type: 'integer', minimum: 1, maximum: 5 },
          },
          {
            name: 'sort',
            in: 'query',
            schema: {
              type: 'string',
              enum: ['name_asc', 'rate_asc', 'rate_desc', 'stock_asc', 'stock_desc'],
            },
          },
        ],
        responses: {
          200: { description: 'Paginated equipment list.' },
          400: { description: 'Invalid query parameters.' },
        },
      },
    },
    '/equipment/{id}': {
      get: {
        tags: ['Equipment'],
        summary: 'Get equipment details',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: {
            description: 'Equipment details.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/Equipment' } },
            },
          },
          404: { description: 'Equipment not found.' },
        },
      },
    },
    '/equipment/{id}/availability': {
      get: {
        tags: ['Equipment'],
        summary: 'Get date-range availability for equipment',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'startDate', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'endDate', in: 'query', schema: { type: 'string', format: 'date' } },
        ],
        responses: {
          200: { description: 'Daily booked and maintenance unit counts.' },
          404: { description: 'Equipment not found.' },
        },
      },
    },
    '/equipment/{id}/reviews': {
      get: {
        tags: ['Equipment'],
        summary: 'List verified customer reviews for equipment',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Average rating, total count, and review items.' },
          404: { description: 'Equipment not found.' },
        },
      },
    },
    '/bookings': {
      post: {
        tags: ['Bookings'],
        summary: 'Submit a rental booking request',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/BookingInput' } },
          },
        },
        responses: {
          201: {
            description: 'Booking created.',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/BookingCreated' } },
            },
          },
          400: { description: 'Validation error.' },
          409: { description: 'Insufficient stock or maintenance conflict.' },
        },
      },
    },
    '/bookings/batch': {
      post: {
        tags: ['Bookings'],
        summary: 'Submit a multi-item cart booking request',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'phone', 'items'],
                properties: {
                  name: { type: 'string' },
                  email: { type: 'string', format: 'email' },
                  phone: { type: 'string' },
                  company: { type: 'string' },
                  address: { type: 'string' },
                  items: {
                    type: 'array',
                    minItems: 1,
                    maxItems: 20,
                    items: {
                      type: 'object',
                      required: ['equipmentId', 'startDate', 'endDate'],
                      properties: {
                        equipmentId: { type: 'string' },
                        startDate: { type: 'string', format: 'date' },
                        endDate: { type: 'string', format: 'date' },
                        units: { type: 'integer', minimum: 1, maximum: MAX_BOOKING_UNITS },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Batch bookings created.' },
          400: { description: 'Validation error.' },
          409: { description: 'Insufficient stock or maintenance conflict.' },
        },
      },
    },
    '/payments/create-order': {
      post: {
        tags: ['Payments'],
        summary: 'Create a Razorpay order for one or more bookings',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  bookingId: { type: 'string' },
                  bookingIds: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Razorpay order created.' },
          404: { description: 'Booking not found.' },
          409: { description: 'Booking already paid or cancelled/completed.' },
        },
      },
    },
    '/payments/verify': {
      post: {
        tags: ['Payments'],
        summary: 'Verify Razorpay payment signature and confirm booking(s)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: [
                  'bookingId',
                  'razorpay_order_id',
                  'razorpay_payment_id',
                  'razorpay_signature',
                ],
                properties: {
                  bookingId: { type: 'string' },
                  razorpay_order_id: { type: 'string' },
                  razorpay_payment_id: { type: 'string' },
                  razorpay_signature: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Payment verified and booking confirmed.' },
          400: { description: 'Signature verification failed.' },
        },
      },
    },
    '/payments/webhook': {
      post: {
        tags: ['Payments'],
        summary: 'Razorpay server-to-server webhook (payment.captured, payment.failed)',
        responses: {
          200: { description: 'Webhook processed.' },
          400: { description: 'Invalid x-razorpay-signature.' },
        },
      },
    },
    '/payments/{bookingId}': {
      get: {
        tags: ['Payments'],
        summary: 'Get payment and refund status for a booking',
        parameters: [
          { name: 'bookingId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'Payment status details.' },
          404: { description: 'Booking not found.' },
        },
      },
    },
    '/customer/register': {
      post: {
        tags: ['Customer'],
        summary: 'Register a customer account',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'password'],
                properties: {
                  name: { type: 'string' },
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', minLength: 10, maxLength: 72 },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Customer registered.' },
          409: { description: 'Email already registered.' },
        },
      },
    },
    '/customer/login': {
      post: {
        tags: ['Customer'],
        summary: 'Sign in as a customer',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/LoginInput' } },
          },
        },
        responses: {
          200: { description: 'Authenticated; session cookie set.' },
          401: { description: 'Invalid credentials.' },
        },
      },
    },
    '/customer/session': {
      get: {
        tags: ['Customer'],
        summary: 'Get current customer session',
        security: [{ sessionCookie: [] }],
        responses: {
          200: { description: 'Authenticated customer profile.' },
          401: { description: 'Not signed in.' },
        },
      },
    },
    '/customer/bookings': {
      get: {
        tags: ['Customer'],
        summary: 'List current customer rentals',
        security: [{ sessionCookie: [] }],
        responses: {
          200: { description: 'Customer bookings.' },
          401: { description: 'Not signed in.' },
        },
      },
    },
    '/customer/{id}/review': {
      post: {
        tags: ['Customer'],
        summary: 'Publish a review for a completed rental',
        security: [{ sessionCookie: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['rating'],
                properties: {
                  rating: { type: 'integer', minimum: 1, maximum: 5 },
                  comment: { type: 'string', maxLength: 500 },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Review published.' },
          409: { description: 'Only completed rentals can be reviewed.' },
        },
      },
      put: {
        tags: ['Customer'],
        summary: 'Edit an existing review for a completed rental',
        security: [{ sessionCookie: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Review updated.' },
          409: { description: 'Only completed rentals can be reviewed.' },
        },
      },
    },
    '/admin/login': {
      post: {
        tags: ['Admin Auth'],
        summary: 'Sign in as staff or admin',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/LoginInput' } },
          },
        },
        responses: {
          200: { description: 'Authenticated; session cookie set.' },
          401: { description: 'Invalid credentials.' },
          403: { description: 'Account deactivated.' },
        },
      },
    },
    '/admin/session': {
      get: {
        tags: ['Admin Auth'],
        summary: 'Get current staff/admin session',
        security: [{ sessionCookie: [] }],
        responses: {
          200: { description: 'Authenticated user info.' },
          401: { description: 'Not signed in.' },
        },
      },
    },
    '/admin/logout': {
      post: {
        tags: ['Admin Auth'],
        summary: 'Sign out staff/admin session',
        security: [{ sessionCookie: [] }],
        responses: { 200: { description: 'Signed out.' } },
      },
    },
    '/admin/bookings': {
      get: {
        tags: ['Admin Bookings'],
        summary: 'List bookings (staff/manager/admin)',
        security: [{ sessionCookie: [] }],
        responses: { 200: { description: 'Paginated bookings.' } },
      },
      post: {
        tags: ['Admin Bookings'],
        summary: 'Create a confirmed walk-in booking',
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/BookingInput' } },
          },
        },
        responses: { 201: { description: 'Confirmed booking created.' } },
      },
    },
    '/admin/bookings/export': {
      get: {
        tags: ['Admin Bookings'],
        summary: 'Export filtered bookings as CSV',
        security: [{ sessionCookie: [] }],
        responses: { 200: { description: 'CSV file download.' } },
      },
    },
    '/admin/bookings/{id}': {
      patch: {
        tags: ['Admin Bookings'],
        summary: 'Update booking status or field assignment',
        security: [{ sessionCookie: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Booking updated.' } },
      },
    },
    '/admin/bookings/{id}/retry-refund': {
      post: {
        tags: ['Admin Bookings'],
        summary: 'Retry a failed Razorpay refund (refund_pending)',
        security: [{ sessionCookie: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Refund succeeded.' },
          409: { description: 'Booking does not have a pending refund.' },
          502: { description: 'Refund retry failed.' },
        },
      },
    },
    '/admin/equipment': {
      post: {
        tags: ['Admin Equipment'],
        summary: 'Create equipment (JSON or multipart/form-data)',
        security: [{ sessionCookie: [] }],
        responses: { 201: { description: 'Equipment created.' } },
      },
    },
    '/admin/equipment/{id}': {
      patch: {
        tags: ['Admin Equipment'],
        summary: 'Update equipment (JSON or multipart/form-data)',
        security: [{ sessionCookie: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Equipment updated.' } },
      },
      delete: {
        tags: ['Admin Equipment'],
        summary: 'Delete equipment',
        security: [{ sessionCookie: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Equipment deleted.' } },
      },
    },
    '/admin/field/tasks': {
      get: {
        tags: ['Field'],
        summary: 'List assigned delivery and collection tasks',
        security: [{ sessionCookie: [] }],
        responses: { 200: { description: 'Assigned field tasks.' } },
      },
    },
    '/admin/reports': {
      get: {
        tags: ['Reports & Audit'],
        summary: 'Get utilization, revenue, and attention metrics',
        security: [{ sessionCookie: [] }],
        responses: { 200: { description: 'Report summary.' } },
      },
    },
    '/admin/audit-logs': {
      get: {
        tags: ['Reports & Audit'],
        summary: 'List paginated audit logs (admin only)',
        security: [{ sessionCookie: [] }],
        responses: { 200: { description: 'Audit log entries.' } },
      },
    },
    '/admin/users': {
      get: {
        tags: ['Users'],
        summary: 'List staff accounts (admin only)',
        security: [{ sessionCookie: [] }],
        responses: { 200: { description: 'Staff list.' } },
      },
      post: {
        tags: ['Users'],
        summary: 'Create a staff account (admin only)',
        security: [{ sessionCookie: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'role'],
                properties: {
                  name: { type: 'string' },
                  email: { type: 'string', format: 'email' },
                  role: { type: 'string', enum: userRoles },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'User created.' } },
      },
    },
  },
};
