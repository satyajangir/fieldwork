import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { userRoles } from '@fieldwork/shared/rental';
import { User } from '../models/index.js';
import { id } from '../validation/schemas.js';
import { recordAuditLog } from '../services/audit.js';

const createUserSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter a name.').max(120),
    email: z.email('Enter a valid email.').max(254),
    password: z.string().min(10, 'Password must be at least 10 characters.').max(72),
    role: z.enum(userRoles),
    mustChangePassword: z.boolean().optional(),
  })
  .strict();

const updateUserSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter a name.').max(120).optional(),
    role: z.enum(userRoles).optional(),
    isActive: z.boolean().optional(),
    mustChangePassword: z.boolean().optional(),
    password: z
      .string()
      .min(10, 'Password must be at least 10 characters.')
      .max(72)
      .optional(),
  })
  .strict();

function sanitizeUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: Boolean(user.isActive),
    mustChangePassword: Boolean(user.mustChangePassword),
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt,
  };
}

async function isLastActiveAdmin(userId) {
  const otherAdmins = await User.countDocuments({
    _id: { $ne: userId },
    role: 'admin',
    isActive: true,
  });
  return otherAdmins === 0;
}

export async function listUsers(req, res) {
  const users = await User.find()
    .select('-passwordHash')
    .sort({ createdAt: -1, _id: -1 })
    .lean();
  res.json({ items: users.map(sanitizeUser) });
}

export async function createUser(req, res) {
  const input = createUserSchema.parse(req.body);
  const email = input.email.toLowerCase();
  const passwordHash = await bcrypt.hash(input.password, 12);
  const created = await User.create({
    name: input.name,
    email,
    passwordHash,
    role: input.role,
    isActive: true,
    mustChangePassword: Boolean(input.mustChangePassword),
  });

  await recordAuditLog({
    actor: req.user?.email || 'admin',
    action: 'user.created',
    entityType: 'user',
    entityId: created._id,
    summary: `Created ${created.role} account for ${created.email}`,
    details: { name: created.name, email: created.email, role: created.role },
  });

  res.status(201).json(sanitizeUser(created));
}

export async function updateUser(req, res) {
  const targetId = id.parse(req.params.id);
  const input = updateUserSchema.parse(req.body);
  if (Object.keys(input).length === 0) {
    return res.status(400).json({ error: 'Provide at least one field to update.' });
  }

  const target = await User.findById(targetId);
  if (!target) return res.status(404).json({ error: 'Staff user not found.' });

  const isSelf = String(target._id) === req.user.id;
  if (isSelf && input.isActive === false) {
    return res.status(400).json({ error: 'You cannot deactivate your own account.' });
  }
  if (isSelf && input.role && input.role !== target.role) {
    return res.status(400).json({ error: 'You cannot change your own role.' });
  }

  const losingAdmin =
    target.role === 'admin' &&
    target.isActive &&
    ((input.role && input.role !== 'admin') || input.isActive === false);
  if (losingAdmin && (await isLastActiveAdmin(target._id))) {
    return res
      .status(400)
      .json({ error: 'Cannot remove or deactivate the last active admin.' });
  }

  const previous = { name: target.name, role: target.role, isActive: target.isActive };
  if (input.name !== undefined) target.name = input.name;
  if (input.role !== undefined) target.role = input.role;
  if (input.isActive !== undefined) target.isActive = input.isActive;
  if (input.mustChangePassword !== undefined) {
    target.mustChangePassword = input.mustChangePassword;
  }
  if (input.password !== undefined) {
    target.passwordHash = await bcrypt.hash(input.password, 12);
  }
  await target.save();

  await recordAuditLog({
    actor: req.user?.email || 'admin',
    action: 'user.updated',
    entityType: 'user',
    entityId: target._id,
    summary: `Updated staff account ${target.email}`,
    details: {
      previous,
      next: { name: target.name, role: target.role, isActive: target.isActive },
      passwordReset: Boolean(input.password),
    },
  });

  res.json(sanitizeUser(target));
}

export async function deleteUser(req, res) {
  const targetId = id.parse(req.params.id);
  const target = await User.findById(targetId);
  if (!target) return res.status(404).json({ error: 'Staff user not found.' });

  if (String(target._id) === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account.' });
  }
  if (
    target.role === 'admin' &&
    target.isActive &&
    (await isLastActiveAdmin(target._id))
  ) {
    return res.status(400).json({ error: 'Cannot delete the last active admin.' });
  }

  await target.deleteOne();
  await recordAuditLog({
    actor: req.user?.email || 'admin',
    action: 'user.deleted',
    entityType: 'user',
    entityId: target._id,
    summary: `Deleted staff account ${target.email} (${target.role})`,
    details: { email: target.email, role: target.role },
  });

  res.json({ id: String(target._id), deleted: true });
}
