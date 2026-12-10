import { AuditLog } from '../models/index.js';

export async function recordAuditLog({
  actor = 'admin',
  action,
  entityType,
  entityId,
  summary,
  details,
}) {
  try {
    await AuditLog.create({
      actor,
      action,
      entityType,
      entityId: String(entityId),
      summary,
      details,
    });
  } catch (err) {
    console.error('AuditLog write failed:', err.message);
  }
}
