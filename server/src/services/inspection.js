import { Booking } from '../models/index.js';
export async function inspectionHolds(ids) {
  const rows = await Booking.aggregate([
    { $match: { equipment: { $in: ids }, damagedUnits: { $gt: 0 } } },
    { $group: { _id: '$equipment', units: { $sum: '$damagedUnits' } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.units]));
}
export async function inspectionHold(id) {
  return (await inspectionHolds([id])).get(String(id)) || 0;
}
