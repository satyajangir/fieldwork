import { withEquipmentLock } from '../services/equipmentLock.js';
import { stockHoldingStatuses } from '@fieldwork/shared/rental';
import { Equipment, Booking } from '../models/index.js';
import { inspectionHold, inspectionHolds } from '../services/inspection.js';
import { today, rentalDays, bookedDates } from '@fieldwork/shared/rental';
import {
  id,
  queryInput,
  availabilityQueryInput,
  equipmentCreateInput,
  equipmentUpdateInput,
} from '../validation/schemas.js';
import { removeUploadedImage } from '../middleware/upload.js';
import { money } from '@fieldwork/shared/rental';
import { recordAuditLog } from '../services/audit.js';

function slugify(name) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || 'equipment'
  );
}

function parseCalendarDate(value) {
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) {
    const err = new Error('Use valid calendar dates.');
    err.status = 400;
    throw err;
  }
  return date;
}

async function getMaxBookedByEquipment(equipmentIds, targetDays) {
  if (!equipmentIds.length) return new Map();
  const daySet = new Set(targetDays);
  const bookings = await Booking.find({
    equipment: { $in: equipmentIds },
    status: { $in: stockHoldingStatuses },
    bookedDays: { $in: targetDays },
  })
    .select('equipment bookedDays units -_id')
    .lean();

  const perEquipmentDay = new Map();
  for (const b of bookings) {
    const eqId = String(b.equipment);
    const units = b.units ?? 1;
    let dayMap = perEquipmentDay.get(eqId);
    if (!dayMap) {
      dayMap = new Map();
      perEquipmentDay.set(eqId, dayMap);
    }
    for (const day of b.bookedDays || []) {
      if (daySet.has(day)) {
        dayMap.set(day, (dayMap.get(day) || 0) + units);
      }
    }
  }

  const maxBooked = new Map();
  for (const [eqId, dayMap] of perEquipmentDay.entries()) {
    let max = 0;
    for (const count of dayMap.values()) {
      if (count > max) max = count;
    }
    maxBooked.set(eqId, max);
  }
  for (const [key, held] of await inspectionHolds(equipmentIds)) {
    maxBooked.set(key, (maxBooked.get(key) || 0) + held);
  }
  return maxBooked;
}

const EQUIPMENT_SORTS = {
  name_asc: { name: 1 },
  rate_asc: { dailyRateCents: 1, name: 1 },
  rate_desc: { dailyRateCents: -1, name: 1 },
  stock_asc: { quantity: 1, name: 1 },
  stock_desc: { quantity: -1, name: 1 },
};

export async function listEquipment(req, res) {
  const {
    q,
    category,
    page,
    limit,
    startDate,
    endDate,
    availableOnly,
    hasMaintenance,
    minRating,
    sort,
  } = queryInput.parse(req.query);
  const filter = {};
  if (category) filter.category = category;
  if (hasMaintenance === 'true') filter['maintenanceDates.0'] = { $exists: true };
  if (minRating) filter.ratingAverage = { $gte: minRating };
  if (q) {
    const literal = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = ['name', 'description'].map((field) => ({
      [field]: { $regex: literal, $options: 'i' },
    }));
  }
  const targetDays =
    startDate && endDate
      ? bookedDates(startDate, rentalDays(startDate, endDate))
      : [today()];

  if (availableOnly === 'true') {
    const matching = await Equipment.find(filter)
      .select('_id quantity maintenanceDates')
      .lean();
    const maxBooked = await getMaxBookedByEquipment(
      matching.map((m) => m._id),
      targetDays
    );
    const unavailableIds = matching
      .filter((m) => {
        const mSet = new Set(m.maintenanceDates || []);
        if (targetDays.some((d) => mSet.has(d))) return true;
        return (m.quantity ?? 1) - (maxBooked.get(String(m._id)) || 0) <= 0;
      })
      .map((m) => m._id);
    if (unavailableIds.length > 0) {
      filter._id = { $nin: unavailableIds };
    }
  }

  const [items, total] = await Promise.all([
    Equipment.find(filter)
      .sort(EQUIPMENT_SORTS[sort] || EQUIPMENT_SORTS.name_asc)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Equipment.countDocuments(filter),
  ]);
  const maxBooked = await getMaxBookedByEquipment(
    items.map((i) => i._id),
    targetDays
  );

  const outOfStockItems = items.filter((item) => {
    const mSet = new Set(item.maintenanceDates || []);
    if (targetDays.some((d) => mSet.has(d))) return true;
    return (item.quantity ?? 1) - (maxBooked.get(String(item._id)) || 0) <= 0;
  });
  const outOfStockUntilMap = new Map();
  if (outOfStockItems.length > 0) {
    const horizonStart = startDate || today();
    const horizonDays = bookedDates(horizonStart, 366);
    const futureBookings = await Booking.find({
      equipment: { $in: outOfStockItems.map((i) => i._id) },
      status: { $in: stockHoldingStatuses },
      bookedDays: { $gte: horizonStart },
    })
      .select('equipment bookedDays units -_id')
      .lean();

    const perEqDay = new Map();
    for (const b of futureBookings) {
      const eqId = String(b.equipment);
      const units = b.units ?? 1;
      let dayMap = perEqDay.get(eqId);
      if (!dayMap) {
        dayMap = new Map();
        perEqDay.set(eqId, dayMap);
      }
      for (const day of b.bookedDays || []) {
        if (day >= horizonStart) {
          dayMap.set(day, (dayMap.get(day) || 0) + units);
        }
      }
    }

    const holds = await inspectionHolds(outOfStockItems.map((item) => item._id));
    for (const item of outOfStockItems) {
      const eqId = String(item._id);
      const qty = (item.quantity ?? 1) - (holds.get(eqId) || 0);
      const dayMap = perEqDay.get(eqId) || new Map();
      const mSet = new Set(item.maintenanceDates || []);
      const firstFree =
        horizonDays.find((d) => !mSet.has(d) && (dayMap.get(d) || 0) < qty) || null;
      outOfStockUntilMap.set(eqId, firstFree);
    }
  }

  res.json({
    items: items.map((item) => {
      const quantity = item.quantity ?? 1;
      const mSet = new Set(item.maintenanceDates || []);
      const onMaintenance = targetDays.some((d) => mSet.has(d));
      const availableCount = onMaintenance
        ? 0
        : Math.max(0, quantity - (maxBooked.get(String(item._id)) || 0));
      const available = availableCount > 0;
      return {
        ...item,
        quantity,
        availableCount,
        available,
        ...(available
          ? {}
          : { outOfStockUntil: outOfStockUntilMap.get(String(item._id)) ?? null }),
      };
    }),
    total,
    page,
  });
}

export async function getEquipment(req, res) {
  const item = await Equipment.findById(id.parse(req.params.id)).lean();
  if (!item) return res.status(404).json({ error: 'Equipment not found.' });
  const maxBooked = await getMaxBookedByEquipment([item._id], [today()]);
  const quantity = item.quantity ?? 1;
  const onMaintenance = (item.maintenanceDates || []).includes(today());
  const availableCount = onMaintenance
    ? 0
    : Math.max(0, quantity - (maxBooked.get(String(item._id)) || 0));
  res.json({
    ...item,
    quantity,
    availableCount,
    available: availableCount > 0,
  });
}

export async function getEquipmentAvailability(req, res) {
  const equipmentId = id.parse(req.params.id);
  const query = availabilityQueryInput.parse(req.query);
  const start = query.startDate || today();
  const end = query.endDate || bookedDates(today(), 366).at(-1);
  const startMs = +parseCalendarDate(start);
  const endMs = +parseCalendarDate(end);
  const spanDays = (endMs - startMs) / 86400000 + 1;
  if (spanDays < 1 || spanDays > 366) {
    return res
      .status(400)
      .json({ error: 'Choose an availability range between 1 and 366 days.' });
  }

  const equipment = await Equipment.findById(equipmentId)
    .select('quantity maintenanceDates')
    .lean();
  if (!equipment) return res.status(404).json({ error: 'Equipment not found.' });
  const quantity = Math.max(
    0,
    (equipment.quantity ?? 1) - (await inspectionHold(equipment._id))
  );
  const maintenanceDates = (equipment.maintenanceDates || [])
    .filter((d) => d >= start && d <= end)
    .sort();

  const bookings = await Booking.find({
    equipment: equipmentId,
    status: { $in: stockHoldingStatuses },
    bookedDays: { $elemMatch: { $gte: start, $lte: end } },
  })
    .select('bookedDays units -_id')
    .lean();

  const bookedCounts = {};
  for (const b of bookings) {
    const units = b.units ?? 1;
    for (const day of b.bookedDays || []) {
      if (day >= start && day <= end) {
        bookedCounts[day] = (bookedCounts[day] || 0) + units;
      }
    }
  }
  const fullBookedDays = Object.entries(bookedCounts)
    .filter(([, count]) => count >= quantity)
    .map(([day]) => day);
  const bookedDays =
    quantity === 0
      ? bookedDates(start, spanDays)
      : Array.from(new Set([...fullBookedDays, ...maintenanceDates])).sort();
  res.json({
    equipmentId,
    quantity,
    startDate: start,
    endDate: end,
    bookedDays,
    bookedCounts,
    maintenanceDates,
  });
}

export function createEquipment(uploadsDir) {
  return async function handleCreateEquipment(req, res) {
    const uploadedPath = req.file
      ? `/api/uploads/equipment/${req.file.filename}`
      : undefined;
    try {
      const input = equipmentCreateInput.parse(req.body);
      const doc = await Equipment.create({
        ...input,
        slug: input.slug || slugify(input.name),
        ...(uploadedPath ? { image: uploadedPath } : {}),
      });
      await recordAuditLog({
        actor: req.user?.email || 'admin',
        action: 'equipment.created',
        entityType: 'equipment',
        entityId: doc._id,
        summary: `Created equipment "${doc.name}" (stock: ${doc.quantity ?? 1})`,
        details: { category: doc.category, quantity: doc.quantity ?? 1 },
      });
      res.status(201).json(doc);
    } catch (err) {
      if (uploadedPath) await removeUploadedImage(uploadsDir, uploadedPath);
      throw err;
    }
  };
}

const FIELD_LABELS = {
  name: 'name',
  slug: 'slug',
  category: 'category',
  dailyRateCents: 'daily rate',
  quantity: 'stock',
  description: 'description',
  safety: 'safety notes',
  specs: 'specifications',
  maintenanceDates: 'maintenance dates',
  image: 'image',
};

function normalizeValue(key, val) {
  if (key === 'maintenanceDates') return [...(val || [])].sort();
  if (key === 'specs') return val && typeof val === 'object' ? val : {};
  if (key === 'quantity') return val ?? 1;
  return val ?? '';
}

function valuesEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function formatDiffSummary(change) {
  if (change.field === 'dailyRateCents') {
    return `${change.label} ${money(change.from)} → ${money(change.to)}`;
  }
  if (
    change.field === 'quantity' ||
    change.field === 'category' ||
    change.field === 'name'
  ) {
    return `${change.label} ${change.from} → ${change.to}`;
  }
  if (change.field === 'maintenanceDates') {
    const added = change.to.filter((d) => !change.from.includes(d));
    const removed = change.from.filter((d) => !change.to.includes(d));
    const parts = [];
    if (added.length) parts.push(`+${added.join(', ')}`);
    if (removed.length) parts.push(`-${removed.join(', ')}`);
    return `maintenance dates (${parts.join('; ')})`;
  }
  return `updated ${change.label}`;
}

function buildEquipmentChanges(updates, existing, updated) {
  const changes = [];
  for (const key of Object.keys(updates)) {
    const from = normalizeValue(key, existing[key]);
    const to = normalizeValue(key, updated[key]);
    if (valuesEqual(from, to)) continue;
    changes.push({
      field: key,
      label: FIELD_LABELS[key] || key,
      from,
      to,
    });
  }
  return changes;
}

export function updateEquipment(uploadsDir) {
  return async function handleUpdateEquipment(req, res) {
    const uploadedPath = req.file
      ? `/api/uploads/equipment/${req.file.filename}`
      : undefined;
    try {
      const equipmentId = id.parse(req.params.id);
      const input = equipmentUpdateInput.parse(req.body);
      const updates = { ...input };
      if (uploadedPath) updates.image = uploadedPath;
      if (Object.keys(updates).length === 0) {
        if (uploadedPath) await removeUploadedImage(uploadsDir, uploadedPath);
        return res.status(400).json({ error: 'Provide at least one field to update.' });
      }
      return await withEquipmentLock(equipmentId, async () => {
        const existing = await Equipment.findById(equipmentId).lean();
        if (!existing) {
          if (uploadedPath) await removeUploadedImage(uploadsDir, uploadedPath);
          return res.status(404).json({ error: 'Equipment not found.' });
        }
        const updated = await Equipment.findByIdAndUpdate(
          equipmentId,
          { $set: updates },
          { returnDocument: 'after', runValidators: true }
        ).lean();
        if (uploadedPath && existing.image && existing.image !== uploadedPath) {
          await removeUploadedImage(uploadsDir, existing.image);
        }
        const changes = buildEquipmentChanges(updates, existing, updated);
        const summary =
          changes.length === 0
            ? `Saved "${updated.name}" (no field changes)`
            : `Updated "${updated.name}": ${changes.map(formatDiffSummary).join(', ')}`;
        await recordAuditLog({
          actor: req.user?.email || 'admin',
          action: 'equipment.updated',
          entityType: 'equipment',
          entityId: updated._id,
          summary,
          details: {
            changed: changes.map((c) => c.field),
            changes,
          },
        });
        res.json(updated);
      });
    } catch (err) {
      if (uploadedPath) await removeUploadedImage(uploadsDir, uploadedPath);
      throw err;
    }
  };
}

export function deleteEquipment(uploadsDir) {
  return async function handleDeleteEquipment(req, res) {
    const equipmentId = id.parse(req.params.id);
    return withEquipmentLock(equipmentId, async () => {
      const hasActiveBooking = await Booking.exists({
        equipment: equipmentId,
        status: { $in: ['Pending', ...stockHoldingStatuses] },
      });
      if (hasActiveBooking) {
        return res
          .status(409)
          .json({ error: 'Cannot delete equipment with active bookings.' });
      }
      const deleted = await Equipment.findByIdAndDelete(equipmentId).lean();
      if (!deleted) return res.status(404).json({ error: 'Equipment not found.' });
      await removeUploadedImage(uploadsDir, deleted.image);
      await recordAuditLog({
        actor: req.user?.email || 'admin',
        action: 'equipment.deleted',
        entityType: 'equipment',
        entityId: deleted._id,
        summary: `Deleted equipment "${deleted.name}" (${deleted.slug})`,
        details: {
          name: deleted.name,
          slug: deleted.slug,
          category: deleted.category,
          dailyRateCents: deleted.dailyRateCents,
          quantity: deleted.quantity ?? 1,
        },
      });
      res.json({ id: deleted._id, deleted: true });
    });
  };
}
