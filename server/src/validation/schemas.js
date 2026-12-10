import { z } from 'zod';
import { categories, MAX_BOOKING_UNITS } from '@fieldwork/shared/rental';
export const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid identifier.');
const text = (max) => z.string().trim().min(1).max(max);
export const bookingInput = z
  .object({
    equipmentId: id,
    name: text(100),
    email: z.email().max(254),
    phone: z
      .string()
      .trim()
      .regex(/^[+\d() .-]{7,25}$/, 'Enter a valid phone number.'),
    company: z.string().trim().max(150).optional().default(''),
    address: z.string().trim().max(300).optional().default(''),
    placeId: z.string().trim().max(200).optional().default(''),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    startDate: text(10),
    endDate: text(10),
    units: z.coerce
      .number()
      .int()
      .min(1, 'Select at least 1 unit.')
      .max(MAX_BOOKING_UNITS, `Maximum ${MAX_BOOKING_UNITS} units per booking.`)
      .optional()
      .default(1),
  })
  .strict();
export const dateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use valid calendar dates.');
const specsSchema = z.preprocess(
  (value) => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return {};
      try {
        return JSON.parse(trimmed);
      } catch {
        return value;
      }
    }
    return value;
  },
  z
    .record(text(60), text(120))
    .refine((obj) => Object.keys(obj).length <= 30, 'Too many specs entries.')
);
const maintenanceDatesSchema = z.preprocess(
  (value) => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return [];
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        return trimmed
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
    }
    return value;
  },
  z
    .array(dateString)
    .max(366)
    .transform((arr) => Array.from(new Set(arr)).sort())
);
const equipmentFields = {
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      'Use lowercase letters, numbers, and hyphens for slug.'
    )
    .max(80)
    .optional(),
  name: text(120),
  category: z.enum(categories),
  description: z.string().trim().max(1000).optional(),
  safety: z.string().trim().max(1000).optional(),
  image: z.string().trim().max(300).optional(),
  specs: specsSchema.optional(),
  dailyRateCents: z.coerce.number().int().min(1).max(100_000_000),
  quantity: z.coerce.number().int().min(1).max(1000).optional(),
  maintenanceDates: maintenanceDatesSchema.optional(),
};
export const equipmentCreateInput = z
  .object({
    ...equipmentFields,
    description: equipmentFields.description.default(''),
    safety: equipmentFields.safety.default(''),
    specs: equipmentFields.specs.default({}),
    quantity: equipmentFields.quantity.default(1),
    maintenanceDates: equipmentFields.maintenanceDates.default([]),
  })
  .strict();
export const equipmentUpdateInput = z.object(equipmentFields).partial().strict();
export const queryInput = z
  .object({
    q: z.string().trim().max(80).optional().default(''),
    category: z.enum(categories).optional(),
    page: z.coerce.number().int().min(1).max(10000).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(12),
    startDate: dateString.optional(),
    endDate: dateString.optional(),
    availableOnly: z.enum(['true', 'false']).optional(),
    hasMaintenance: z.enum(['true', 'false']).optional(),
    minRating: z.coerce.number().int().min(1).max(5).optional(),
    sort: z
      .enum(['name_asc', 'rate_asc', 'rate_desc', 'stock_asc', 'stock_desc'])
      .optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (Boolean(val.startDate) !== Boolean(val.endDate))
      ctx.addIssue({ code: 'custom', message: 'Provide both startDate and endDate.' });
  });
export const availabilityQueryInput = z
  .object({
    startDate: dateString.optional(),
    endDate: dateString.optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (Boolean(val.startDate) !== Boolean(val.endDate))
      ctx.addIssue({ code: 'custom', message: 'Provide both startDate and endDate.' });
  });
