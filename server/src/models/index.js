import mongoose from 'mongoose';
import {
  categories,
  statuses,
  MAX_BOOKING_UNITS,
  userRoles,
} from '@fieldwork/shared/rental';
const equipmentSchema = new mongoose.Schema(
  {
    slug: { type: String, unique: true, required: true },
    name: { type: String, required: true },
    category: { type: String, enum: categories, required: true },
    description: String,
    safety: String,
    image: String,
    specs: { type: Map, of: String },
    dailyRateCents: { type: Number, required: true, min: 1 },
    quantity: { type: Number, required: true, min: 1, default: 1 },
    maintenanceDates: { type: [String], default: [] },
    ratingAverage: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);
const fieldTask = new mongoose.Schema(
  {
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    address: String,
    contact: String,
    dueAt: Date,
    completedAt: Date,
    units: Number,
    notes: String,
  },
  { _id: false }
);
const bookingSchema = new mongoose.Schema(
  {
    equipment: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipment', required: true },
    equipmentName: String,
    name: String,
    email: String,
    phone: String,
    company: String,
    address: String,
    placeId: String,
    lat: Number,
    lng: Number,
    startDate: String,
    endDate: String,
    totalDays: Number,
    units: { type: Number, required: true, min: 1, max: MAX_BOOKING_UNITS, default: 1 },
    dailyRateCents: Number,
    discountCents: { type: Number, default: 0, min: 0 },
    extraFeeCents: { type: Number, default: 0, min: 0 },
    billingNote: String,
    totalCents: Number,
    bookedDays: [String],
    status: { type: String, enum: statuses, default: 'Pending' },
    approvedAt: Date,
    editCount: { type: Number, default: 0, min: 0 },
    checkedOutAt: Date,
    returnedAt: Date,
    inspectionNotes: String,
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', index: true },
    delivery: fieldTask,
    pickup: fieldTask,
    damagedUnits: { type: Number, default: 0 },
    cancellationReason: String,
    cancelledAt: Date,
    serviceRequest: { kind: String, date: String, state: String, reason: String },
    paymentStatus: {
      type: String,
      enum: ['unpaid', 'pending', 'paid', 'failed', 'refund_pending', 'refunded'],
      default: 'unpaid',
    },
    paidAmountCents: { type: Number, default: 0, min: 0 },
    razorpayOrderId: String,
    razorpayPaymentId: String,
    razorpaySignature: String,
    paidAt: Date,
    priorCollections: {
      type: [
        { _id: false, at: Date, amount: Number, paymentId: String, refundId: String },
      ],
      default: undefined,
    },
    razorpayRefundId: String,
    refundedAt: Date,
    refundError: String,
  },
  { timestamps: true }
);
bookingSchema.index({ equipment: 1, bookedDays: 1, status: 1 });
bookingSchema.index({ createdAt: -1, _id: -1 });
const auditLogSchema = new mongoose.Schema(
  {
    actor: { type: String, required: true },
    action: { type: String, required: true },
    entityType: {
      type: String,
      enum: ['booking', 'equipment', 'user', 'review', 'blocked_word', 'service_zone'],
      required: true,
    },
    entityId: { type: String, required: true },
    summary: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);
auditLogSchema.index({ createdAt: -1, _id: -1 });
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, trim: true, default: '' },
    company: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: userRoles, required: true, default: 'staff' },
    isActive: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: false },
    lastLoginAt: { type: Date },
  },
  { timestamps: true }
);
export const Equipment = mongoose.model('Equipment', equipmentSchema);
export const Booking = mongoose.model('Booking', bookingSchema);
export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
export const User = mongoose.model('User', userSchema);
export const Customer = mongoose.model(
  'Customer',
  new mongoose.Schema(
    {
      name: String,
      email: { type: String, unique: true },
      phone: String,
      company: String,
      address: String,
      passwordHash: String,
    },
    { timestamps: true }
  )
);
const reviewSchema = new mongoose.Schema(
  {
    equipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Equipment',
      required: true,
      index: true,
    },
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
      unique: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    authorName: { type: String, required: true, trim: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, default: '', maxlength: 500 },
    status: {
      type: String,
      enum: ['published', 'hidden'],
      default: 'published',
      index: true,
    },
    moderatedBy: { type: String, trim: true, default: '' },
    moderatedAt: { type: Date },
    moderationNote: { type: String, trim: true, default: '', maxlength: 300 },
    editedAt: { type: Date },
  },
  { timestamps: true }
);
reviewSchema.index({ equipment: 1, status: 1, createdAt: -1 });
reviewSchema.index({ status: 1, createdAt: -1 });
export const Review = mongoose.model('Review', reviewSchema);

const blockedWordSchema = new mongoose.Schema(
  {
    word: { type: String, required: true, trim: true, maxlength: 80 },
    normalized: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    language: {
      type: String,
      enum: ['en', 'hi', 'hinglish', 'other'],
      default: 'other',
    },
    addedBy: { type: String, trim: true, default: 'admin' },
  },
  { timestamps: true }
);
export const BlockedWord = mongoose.model('BlockedWord', blockedWordSchema);

const serviceZonePointSchema = new mongoose.Schema(
  {
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
  },
  { _id: false }
);

const serviceZoneSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 80,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    polygon: {
      type: [serviceZonePointSchema],
      required: true,
      validate: {
        validator: (v) => Array.isArray(v) && v.length >= 3,
        message: 'A supply zone polygon requires at least 3 coordinates.',
      },
    },
    deliveryFeeCents: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);
export const ServiceZone = mongoose.model('ServiceZone', serviceZoneSchema);
