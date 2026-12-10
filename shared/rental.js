export const categories = [
  'Heavy Machinery',
  'Power Tools',
  'Compaction',
  'Power & Electrical',
];
export const statuses = ['Pending', 'Approved', 'Confirmed', 'Completed', 'Cancelled'];
export const stockHoldingStatuses = ['Approved', 'Confirmed'];
export function canPayOnline(b) {
  const eligible =
    b.status === 'Approved' || (b.status === 'Confirmed' && b.paidAmountCents > 0);
  return (
    eligible &&
    ['unpaid', 'pending', 'failed'].includes(b.paymentStatus || 'unpaid') &&
    b.totalCents > (b.paidAmountCents || 0)
  );
}
export const statusTransitions = {
  Pending: ['Approved', 'Cancelled'],
  Approved: ['Confirmed', 'Cancelled'],
  Confirmed: ['Completed', 'Cancelled'],
  Completed: [],
  Cancelled: [],
};
export const MAX_PENDING_REQUESTS_PER_PRODUCT = 5;
export const APPROVED_PAYMENT_WINDOW_HOURS = 24;
export const MAX_CUSTOMER_REQUEST_EDITS = 3;
export function canTransitionStatus(from, to) {
  return Boolean(statusTransitions[from]?.includes(to));
}
export const MAX_BOOKING_UNITS = 3;
export const userRoles = ['admin', 'manager', 'staff'];
export const roleLabels = {
  admin: 'Admin',
  manager: 'Manager',
  staff: 'Staff',
};
export const ROLE_PERMISSIONS = {
  admin: [
    'bookings:read',
    'bookings:create',
    'bookings:write',
    'bookings:billing',
    'bookings:export',
    'equipment:read',
    'equipment:write',
    'equipment:delete',
    'reports:read',
    'audit:read',
    'reviews:read',
    'reviews:write',
    'users:manage',
  ],
  manager: [
    'bookings:read',
    'bookings:create',
    'bookings:write',
    'bookings:billing',
    'bookings:export',
    'equipment:read',
    'equipment:write',
    'reports:read',
    'reviews:read',
    'reviews:write',
  ],
  staff: ['tasks:assigned'],
};
export function hasPermission(role, permission) {
  return Boolean(ROLE_PERMISSIONS[role]?.includes(permission));
}
export const BUSINESS_TIMEZONE = 'Asia/Kolkata';
const businessDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export const today = (now = new Date()) => businessDateFormatter.format(now);
const businessTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: BUSINESS_TIMEZONE,
});
export function businessTime(date = new Date()) {
  return businessTimeFormatter.format(date);
}
export function rentalDays(start, end) {
  const parse = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Use valid calendar dates.');
    const date = new Date(`${value}T00:00:00Z`);
    if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value)
      throw new Error('Use valid calendar dates.');
    return +date;
  };
  const days = (parse(end) - parse(start)) / 86400000 + 1;
  if (days < 1 || days > 90)
    throw new Error('Choose a rental period between 1 and 90 days.');
  return days;
}
export function bookedDates(start, days) {
  return Array.from({ length: days }, (_, i) =>
    new Date(+new Date(`${start}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10)
  );
}
// Prices use integer paise (100 paise = ₹1).
export const money = (paise) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(
    paise / 100
  );

export const attentionLabels = {
  approvals: 'Pending approvals',
  paymentDue: 'Payment due within 6 hours',
  deliveries: 'Deliveries due today',
  collections: 'Overdue collections',
  inspections: 'Rentals awaiting equipment inspection',
};
