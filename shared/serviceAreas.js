export const JAIPUR_CENTER = { lat: 26.9124, lng: 75.7873 };

export const JAIPUR_BOUNDS = {
  south: 26.72,
  west: 75.64,
  north: 27.06,
  east: 75.96,
};

export const JAIPUR_SUPPLY_ZONES = [
  {
    id: 'central',
    name: 'Central Jaipur & C-Scheme',
    polygon: [
      { lat: 26.942, lng: 75.765 },
      { lat: 26.942, lng: 75.845 },
      { lat: 26.885, lng: 75.845 },
      { lat: 26.885, lng: 75.765 },
    ],
  },
  {
    id: 'west',
    name: 'Vaishali Nagar & West Jaipur',
    polygon: [
      { lat: 26.955, lng: 75.665 },
      { lat: 26.955, lng: 75.772 },
      { lat: 26.875, lng: 75.772 },
      { lat: 26.875, lng: 75.665 },
    ],
  },
  {
    id: 'south-west',
    name: 'Mansarovar & Sanganer',
    polygon: [
      { lat: 26.888, lng: 75.685 },
      { lat: 26.888, lng: 75.805 },
      { lat: 26.765, lng: 75.805 },
      { lat: 26.765, lng: 75.685 },
    ],
  },
  {
    id: 'south-east',
    name: 'Malviya Nagar, Jagatpura & Sitapura',
    polygon: [
      { lat: 26.892, lng: 75.795 },
      { lat: 26.892, lng: 75.925 },
      { lat: 26.745, lng: 75.925 },
      { lat: 26.745, lng: 75.795 },
    ],
  },
  {
    id: 'north',
    name: 'Vidyadhar Nagar & VKI North',
    polygon: [
      { lat: 27.035, lng: 75.715 },
      { lat: 27.035, lng: 75.865 },
      { lat: 26.935, lng: 75.865 },
      { lat: 26.935, lng: 75.715 },
    ],
  },
];

export function isPointInPolygon(lat, lng, polygon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Array.isArray(polygon)) {
    return false;
  }
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lat;
    const yi = polygon[i].lng;
    const xj = polygon[j].lat;
    const yj = polygon[j].lng;
    const intersect =
      yi > lng !== yj > lng &&
      lat < ((xj - xi) * (lng - yi)) / (yj - yi || Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findJaipurSupplyZone(lat, lng, zones = JAIPUR_SUPPLY_ZONES) {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return null;
  for (const zone of zones || JAIPUR_SUPPLY_ZONES) {
    if (isPointInPolygon(numLat, numLng, zone.polygon)) {
      return {
        id: zone.key || zone.id,
        name: zone.name,
        deliveryFeeCents: zone.deliveryFeeCents || 0,
      };
    }
  }
  return null;
}

export function isWithinJaipurSupplyArea({ lat, lng, zones = JAIPUR_SUPPLY_ZONES }) {
  const zone = findJaipurSupplyZone(lat, lng, zones);
  if (zone) {
    return { allowed: true, zone, message: '' };
  }
  const activeNames = (zones || JAIPUR_SUPPLY_ZONES).map((z) => z.name).join(', ');
  return {
    allowed: false,
    zone: null,
    message: activeNames
      ? `Sorry, we currently supply only within our Jaipur service areas (${activeNames}).`
      : 'Sorry, no Jaipur supply zones are currently active.',
  };
}
