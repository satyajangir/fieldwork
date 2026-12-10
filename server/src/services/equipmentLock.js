const equipmentLocks = new Map();
export async function withEquipmentLock(equipmentId, fn) {
  const key = String(equipmentId);
  const prev = equipmentLocks.get(key) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  equipmentLocks.set(key, next);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (equipmentLocks.get(key) === next) equipmentLocks.delete(key);
  }
}
