# Fieldwork — Equipment Rental Portal

Fieldwork is a full-stack equipment rental application built with React, Express, Node.js, and MongoDB. Customers can browse equipment, create accounts, submit rental requests, and manage their rentals. Operations staff (`admin`, `manager`, and `staff` roles) can manage inventory, bookings, field deliveries/collections, inspections, reports, and audit logs.

## Features

- Search equipment by name or description with debounced search, category filters, date-range availability filtering, and pagination.
- View equipment specifications, daily rates, multi-unit stock, and availability for today.
- Select rental dates and preview totals in Indian rupees (INR) with server-side price, maintenance-date, and inspection-hold validation.
- Prevent overlapping active bookings for the same equipment beyond available stock.
- Customer accounts and `/my-rentals` portal for tracking bookings, requesting extensions, cancellations, and service calls.
- Operations desk (`/admin`) with role-based access control (`admin`, `manager`, `staff`), equipment CRUD with image uploads, field task dispatch & route map, CSV export, utilization reports, and activity audit logs.

Admin and Manager land on the operations dashboard at `/admin`. It shows today’s requests, collections and completed rentals in India Standard Time. Select an attention count to open the matching bookings, or a scheduled task to open its booking in Field operations. Staff land on **My Tasks** to work on their own assignments.

In **Reports**, the requests line chart counts bookings by creation date. The payments chart shows rupees collected and refunded by transaction date. The 90-day view groups both charts into seven-day periods starting on the selected date, with six days in the final period. Expand the figures below each chart for exact values.

## Tech stack

| Layer                   | Technologies                                          |
| ----------------------- | ----------------------------------------------------- |
| Frontend                | React 18.3, React Router, Vite, Elastic Charts        |
| Backend                 | Node.js, Express 5                                    |
| Database                | MongoDB, Mongoose                                     |
| Authentication          | bcrypt, Express sessions, MongoDB session store       |
| Validation and security | Zod, Helmet, express-rate-limit                       |
| Testing                 | Node.js test runner, Supertest, mongodb-memory-server |
| Formatting              | Prettier                                              |

The repository uses npm workspaces for `client`, `server`, and `shared`.

## Getting started

### Prerequisites

- Node.js 22.12+ and npm
- MongoDB 7+ running locally, or a MongoDB Atlas connection URI

### 1. Install dependencies

Run from the project root:

```bash
npm ci
```

### 2. Configure the server

```bash
cp server/.env.example server/.env
```

Edit `server/.env`:

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/equipment_rental
SESSION_SECRET=replace-with-a-random-secret
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD_HASH='replace-with-generated-bcrypt-hash'
APP_ORIGIN=http://127.0.0.1:5173
NODE_ENV=development
PORT=3000
TRUST_PROXY=0
```

Generate a session secret and copy the output into `SESSION_SECRET`:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Generate the admin password hash:

```bash
npm run admin:password
```

Enter your chosen password at the hidden prompt. Copy the generated `ADMIN_PASSWORD_HASH` assignment into `server/.env`, including its quotes. Set `ADMIN_EMAIL` to the email you want to use.

There are no default admin credentials. Sign in with your configured email and the original password you entered, not the generated hash. Keep `server/.env` private; it is excluded from version control.

### 3. Add sample equipment

Make sure MongoDB is running, then run:

```bash
npm run seed
```

This inserts 25 sample products and preserves existing records.

### 4. Start the application

```bash
npm run dev
```

- Application: <http://127.0.0.1:5173>
- Admin dashboard: <http://127.0.0.1:5173/admin/bookings>
- API: <http://127.0.0.1:3000/api>

Use the exact frontend address configured in `APP_ORIGIN`. `localhost` and `127.0.0.1` are different origins. Restart the backend after changing environment variables.

Vite forwards `/api` requests to the backend during development. The frontend uses relative API URLs, so this setup does not require cross-origin API access.

## Supervisor walkthrough

1. Open the storefront and enter **Jaipur demo job site**, latitude **26.91**, longitude **75.80**, using manual coordinates or the map. The default active Jaipur zones cover this point. An unsupported site prompts the customer to choose another address.
2. Sign in as a customer. Choose equipment, select **today** for both dates, choose one unit, and submit a request. A cart can submit several items together. The server checks delivery coordinates against active zones for every delivery request. The operations desk also supports walk-ins without delivery coordinates.
3. In a separate browser profile, sign in to the operations desk and open **Bookings**. Approve the request. The customer now has 24 hours to pay in **My Rentals**. For the offline walkthrough, use **Mark paid**. Payment confirms the rental.
4. An admin creates an active Staff account. In **Field operations**, an admin or manager assigns delivery and pickup to that worker for today. Use a time at or after the current time in IST.
5. Sign in as that worker. Complete delivery first, then pickup. Record the returned quantity and describe any damage. Operations can release damaged units after inspection.
6. Open **My Rentals** to review the completed rental. Open **Reports** to check collections, rental status and equipment utilization. For an extension demo, request the extension before pickup, have the manager approve it, and pay the additional balance in My Rentals.

## Commands

Run these commands from the project root:

| Command                  | Purpose                                 |
| ------------------------ | --------------------------------------- |
| `npm run dev`            | Start the frontend and backend together |
| `npm run dev:client`     | Start only the frontend                 |
| `npm run dev:server`     | Start only the backend                  |
| `npm run seed`           | Insert missing sample equipment         |
| `npm run admin:password` | Generate a bcrypt password hash         |
| `npm test`               | Run unit and API integration tests      |
| `npm run build`          | Build the frontend into `client/dist`   |
| `npm start`              | Start the server using `server/.env`    |
| `npm run format`         | Format project files                    |
| `npm run format:check`   | Check code formatting                   |

Tests use an isolated temporary MongoDB instance, not the application database. The first test run may download a MongoDB binary.

## Project structure

```text
client/
  public/equipment/       Equipment illustrations
  src/
    components/           Reusable UI components
    pages/                Catalog, details, and admin pages
    services/             API request helper
    styles/               Application styles
    utils/                Image helper
    App.jsx               Frontend routes and layout
    main.jsx              React entry point
  vite.config.js          Development server and API proxy
server/
  src/
    config/               Environment validation
    controllers/          Authentication, equipment, and booking logic
    routes/               API routes and controller wiring
    middleware/           Authentication, request checks, rate limits, errors
    validation/           Shared request schemas
    models/               MongoDB schemas and indexes
    app.js                Express setup and router mounting
    index.js              Database connection and server startup
  scripts/                Seed data and password utility
  tests/                  API and date-calculation tests
  .env.example            Configuration template
shared/
  rental.js               Date calculations, currency formatting, constants
  package.json            Shared workspace exports
docs/                     Project walkthrough
package.json              Workspace scripts
```

Backend request flow:

```text
Request → middleware → route → controller → model → response
```

## API endpoints

| Method                | Endpoint                          | Access                      | Purpose                                                   |
| --------------------- | --------------------------------- | --------------------------- | --------------------------------------------------------- |
| GET                   | `/api/docs`                       | Public                      | Interactive Swagger UI API documentation                  |
| GET                   | `/api/docs.json`                  | Public                      | OpenAPI 3.0 JSON specification                            |
| GET                   | `/api/health`                     | Public                      | Health check and MongoDB connection status                |
| GET                   | `/api/equipment`                  | Public                      | List equipment; accepts `q`, `category`, dates, `page`    |
| GET                   | `/api/equipment/:id`              | Public                      | Get equipment details                                     |
| GET                   | `/api/equipment/:id/availability` | Public                      | Get booked/maintenance unit counts for a date range       |
| POST                  | `/api/bookings`                   | Signed-in customer or staff | Create a delivery rental request                          |
| POST                  | `/api/customer/register`          | Public                      | Register a customer account                               |
| POST                  | `/api/customer/login`             | Public                      | Sign in as a customer                                     |
| GET                   | `/api/customer/session`           | Customer                    | Check current customer session                            |
| GET                   | `/api/customer/rentals`           | Customer                    | View the signed-in customer’s rentals                     |
| POST                  | `/api/admin/login`                | Public                      | Authenticate a staff/admin user                           |
| GET                   | `/api/admin/session`              | Staff                       | Check current staff/admin session                         |
| POST                  | `/api/admin/logout`               | Staff                       | End the session                                           |
| GET/POST/PATCH        | `/api/admin/bookings*`            | Manager+                    | List, create walk-in, export CSV, update status/billing   |
| POST/PATCH/DELETE     | `/api/admin/equipment*`           | Manager+                    | Create, update (with image upload), or delete equipment   |
| GET/POST              | `/api/admin/field/*`              | Staff+                      | View assigned field tasks and complete deliveries/pickups |
| GET                   | `/api/admin/reports*`             | Manager+                    | Rental utilization, attention metrics, and schedule       |
| GET                   | `/api/admin/audit-logs`           | Admin                       | Paginated activity audit log                              |
| GET/POST/PATCH/DELETE | `/api/admin/users*`               | Admin                       | Manage staff accounts and roles                           |

Write requests must include the configured `Origin` header and an `application/json` content type (or `multipart/form-data` for equipment image uploads). Authenticated endpoints use an `HttpOnly` session cookie.

Optional client configuration: set `VITE_GOOGLE_MAPS_API_KEY` in `client/.env` to enable address autocomplete and the field route map.

## Rental rules and pricing

Each catalog item has a stock quantity. Rental periods include both start and end dates, so a same-day rental costs one day.

```text
Base rental price = number of rental days × units × daily rate
```

- Bookings must start today or later, last at most 90 days, and end within 365 days of today.
- Calendar calculations and today's availability use IST (`Asia/Kolkata`).
- Pending requests join the queue. Approved and Confirmed bookings reserve units for the selected dates. Completing or cancelling releases the reservation. Damaged units stay on inspection hold until released.
- Availability badges describe today; booking submission checks the requested date range.
- The server calculates prices from the database. Existing bookings retain their saved rate and total when catalog prices change.
- Prices are stored as integer paise. The existing fields `dailyRateCents` and `totalCents` contain paise despite their names.

### Sample daily rates

| Equipment                  |    Rate |
| -------------------------- | ------: |
| Compact mini excavator     |  ₹7,500 |
| Compact tracked loader     | ₹10,000 |
| 7000W site generator       |  ₹1,500 |
| Vibratory plate compactor  |    ₹800 |
| Electric demolition hammer |    ₹700 |
| SDS rotary hammer          |    ₹300 |

These are indicative demo rates for comparable equipment, not exact supplier quotes. Transport, fuel, operators, taxes, and deposits are not calculated by the application.

To apply these prices to existing sample catalog items:

```bash
npm run seed --workspace server -- --update-prices
```

Existing booking prices are preserved. Rate benchmarks: [Devshree](https://www.devshreegroup.in/machinery-rental.html), [CivilNext](https://civilnext.in/salem/compaction-equipment/plate-compactor-5hp-rental), [Lumo](https://www.lumo.rentals/bazaar/tools-diy/rotary-hammers), and [generator hire ranges](https://blablaprice.com/in/generator-hire), reviewed on 30 November 2026.

## Authentication and validation

An initial admin account is seeded from `ADMIN_EMAIL` and `ADMIN_PASSWORD_HASH` when no users exist, and admins can create additional `admin`, `manager`, and `staff` accounts in the dashboard. Customers can register and sign in separately for `/my-rentals`. Passwords are checked using bcrypt, and sessions are stored in MongoDB. Session cookies are HttpOnly and SameSite=Strict; production cookies also require HTTPS.

Requests pass through schema validation, origin checks, body-size limits, and rate limits. Within one server process, approvals recheck stock, maintenance and inspection holds under the equipment lock before reserving units. Protected endpoints require authentication and role permissions.

## Production build

```bash
npm run build
```

In `server/.env`, set `NODE_ENV=production` and set `APP_ORIGIN` to the exact public HTTPS origin. Then start the server:

```bash
npm start
```

Express serves the built frontend and API together. The server binds to `127.0.0.1`, so place it behind an HTTPS reverse proxy. Set `TRUST_PROXY=1` only for a deployment with exactly one trusted proxy and blocked direct backend access.

## Troubleshooting

| Problem                         | What to check                                                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| No products appear              | Check the MongoDB connection and run `npm run seed` against the configured database. Clear search/category filters.                               |
| `Request origin is not allowed` | Match the browser address to `APP_ORIGIN`, including scheme, host, and port. Restart the backend after changes.                                   |
| Admin login fails               | Use the configured email and original password. The configured hash bootstraps the first admin. Existing accounts use their stored password hash. |
| API connection fails            | Start both services and confirm MongoDB is reachable.                                                                                             |
| Production page does not load   | Run `npm run build` and confirm `NODE_ENV=production`.                                                                                            |

## Demo configuration

The app is designed for one Node server process. Booking locks and rate limits are process-local. The tests run against temporary MongoDB instances and simulate the payment gateway. Online checkout can use Razorpay test mode with server-side `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. For a local demo, an admin or manager can record an offline payment.

The project flow diagram is in [docs/project-flow.svg](docs/project-flow.svg).
