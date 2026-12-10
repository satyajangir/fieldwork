import { z } from 'zod';
import { AuditLog } from '../models/index.js';

export async function listAuditLogs(req, res) {
  const { page, limit, entityType, actor, action, sort } = z
    .object({
      page: z.coerce.number().int().min(1).max(10000).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(12),
      entityType: z
        .enum(['booking', 'equipment', 'user', 'review', 'blocked_word', 'service_zone'])
        .optional(),
      actor: z.string().trim().max(120).optional().default(''),
      action: z.string().trim().max(80).optional().default(''),
      sort: z.enum(['newest', 'oldest']).optional().default('newest'),
    })
    .strict()
    .parse(req.query);

  const filter = {};
  if (entityType) filter.entityType = entityType;
  if (actor) {
    const literal = actor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.actor = { $regex: literal, $options: 'i' };
  }
  if (action) filter.action = action;
  const sortSpec =
    sort === 'oldest' ? { createdAt: 1, _id: 1 } : { createdAt: -1, _id: -1 };

  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .select('-__v')
      .sort(sortSpec)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);
  res.json({ items, total, page });
}
