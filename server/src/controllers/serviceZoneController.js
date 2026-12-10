import { z } from 'zod';
import { ServiceZone } from '../models/index.js';
import { recordAuditLog } from '../services/audit.js';
import {
  ensureDefaultServiceZones,
  getActiveServiceZones,
} from '../services/serviceZones.js';
import { id } from '../validation/schemas.js';

const pointSchema = z
  .object({
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
  })
  .strict();

const zoneCreateInput = z
  .object({
    name: z.string().trim().min(2, 'Zone name is required.').max(120),
    polygon: z
      .array(pointSchema)
      .min(3, 'Draw or enter at least 3 coordinates for the zone polygon.')
      .max(100),
    deliveryFeeCents: z.coerce.number().int().min(0).max(10_000_000).default(0),
    isActive: z.boolean().default(true),
  })
  .strict();

const zoneUpdateInput = zoneCreateInput.partial().strict();

const listQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
  })
  .strict();

function slugifyZone(name) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'jaipur-zone'
  );
}

export async function listPublicServiceZones(req, res) {
  const items = await getActiveServiceZones();
  res.json({ items });
}

export async function listAdminServiceZones(req, res) {
  await ensureDefaultServiceZones();
  const { page, limit } = listQuerySchema.parse(req.query);
  const [items, total] = await Promise.all([
    ServiceZone.find()
      .select('-__v')
      .sort({ isActive: -1, name: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ServiceZone.countDocuments(),
  ]);
  res.json({ items, total, page });
}

export async function createServiceZone(req, res) {
  const input = zoneCreateInput.parse(req.body);
  const baseKey = slugifyZone(input.name);
  let key = baseKey;
  let suffix = 2;
  while (await ServiceZone.exists({ key })) {
    key = `${baseKey}-${suffix++}`;
  }
  const zone = await ServiceZone.create({ ...input, key });
  await recordAuditLog({
    actor: req.session?.user?.email || 'admin',
    action: 'service_zone.created',
    entityType: 'service_zone',
    entityId: zone._id,
    summary: `Created Jaipur supply zone "${zone.name}"`,
  });
  res.status(201).json(zone);
}

export async function updateServiceZone(req, res) {
  const zoneId = id.parse(req.params.id);
  const input = zoneUpdateInput.parse(req.body);
  const zone = await ServiceZone.findByIdAndUpdate(
    zoneId,
    { $set: input },
    { returnDocument: 'after', runValidators: true }
  );
  if (!zone) return res.status(404).json({ error: 'Supply zone not found.' });
  await recordAuditLog({
    actor: req.session?.user?.email || 'admin',
    action: 'service_zone.updated',
    entityType: 'service_zone',
    entityId: zone._id,
    summary: `Updated Jaipur supply zone "${zone.name}"`,
    details: input,
  });
  res.json(zone);
}

export async function deleteServiceZone(req, res) {
  const zoneId = id.parse(req.params.id);
  const zone = await ServiceZone.findByIdAndDelete(zoneId);
  if (!zone) return res.status(404).json({ error: 'Supply zone not found.' });
  await recordAuditLog({
    actor: req.session?.user?.email || 'admin',
    action: 'service_zone.deleted',
    entityType: 'service_zone',
    entityId: zone._id,
    summary: `Deleted Jaipur supply zone "${zone.name}"`,
  });
  res.json({ deleted: true });
}
