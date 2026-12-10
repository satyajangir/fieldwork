import { ServiceZone } from '../models/index.js';
import { JAIPUR_SUPPLY_ZONES, isPointInPolygon } from '@fieldwork/shared/serviceAreas';

let seeded = false;

export async function ensureDefaultServiceZones() {
  if (seeded) return;
  const count = await ServiceZone.countDocuments();
  if (count === 0) {
    await ServiceZone.insertMany(
      JAIPUR_SUPPLY_ZONES.map((z) => ({
        key: z.id,
        name: z.name,
        polygon: z.polygon,
        deliveryFeeCents: 0,
        isActive: true,
      }))
    );
  }
  seeded = true;
}

export async function getActiveServiceZones() {
  await ensureDefaultServiceZones();
  return ServiceZone.find({ isActive: true })
    .select('key name polygon deliveryFeeCents isActive')
    .sort({ name: 1 })
    .lean();
}

export async function checkServiceArea({ lat, lng }) {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
    return {
      allowed: false,
      zone: null,
      message: 'Valid coordinates are required to verify the supply zone.',
    };
  }
  const zones = await getActiveServiceZones();
  for (const zone of zones) {
    if (isPointInPolygon(numLat, numLng, zone.polygon)) {
      return {
        allowed: true,
        zone: {
          id: zone.key,
          _id: zone._id,
          name: zone.name,
          deliveryFeeCents: zone.deliveryFeeCents || 0,
        },
        message: '',
      };
    }
  }
  const names = zones.map((z) => z.name).join(', ');
  return {
    allowed: false,
    zone: null,
    message: names
      ? `Sorry, we currently supply only within our active Jaipur service areas (${names}).`
      : 'Sorry, no Jaipur supply zones are currently active.',
  };
}
