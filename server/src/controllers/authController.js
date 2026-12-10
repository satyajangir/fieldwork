import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/index.js';
import { recordAuditLog } from '../services/audit.js';
import { regenerateSession, revokeOtherSessions } from '../services/session.js';

// Constant-time fallback hash used when an unknown email is submitted.
const DUMMY_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO7u4K7F8v3g7G3bY8H2G5k2a0n4W6x2e';

export async function ensureInitialAdmin({ adminEmail, adminPasswordHash }) {
  if (!adminEmail || !adminPasswordHash) return;
  const count = await User.countDocuments();
  if (count > 0) return;
  await User.create({
    name: 'Administrator',
    email: adminEmail.toLowerCase(),
    passwordHash: adminPasswordHash,
    role: 'admin',
    isActive: true,
  }).catch((err) => {
    if (err.code !== 11000) throw err;
  });
}

export function createAuthController({ adminEmail, adminPasswordHash, production }) {
  async function login(req, res, next) {
    const input = z
      .object({ email: z.email().max(254), password: z.string().min(1).max(72) })
      .strict()
      .parse(req.body);

    await ensureInitialAdmin({ adminEmail, adminPasswordHash });

    const email = input.email.toLowerCase();
    const user = await User.findOne({ email });
    const valid = await bcrypt.compare(input.password, user?.passwordHash || DUMMY_HASH);
    if (!user || !valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'This account has been deactivated.' });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const sessionUser = {
      id: String(user._id),
      name: user.name,
      email: user.email,
      phone: user.phone || '',
      company: user.company || '',
      role: user.role,
      mustChangePassword: Boolean(user.mustChangePassword),
    };

    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.user = sessionUser;
      req.session.save((saveErr) =>
        saveErr ? next(saveErr) : res.json({ authenticated: true, user: sessionUser })
      );
    });
  }

  function getSession(req, res) {
    res.json({ authenticated: true, user: req.user });
  }

  function logout(req, res, next) {
    req.session.destroy((err) => {
      if (err) return next(err);
      res
        .clearCookie('rental.admin.sid', {
          httpOnly: true,
          secure: production,
          sameSite: 'strict',
        })
        .json({ ok: true });
    });
  }

  async function changePassword(req, res) {
    const input = z
      .object({
        currentPassword: z.string().min(1).max(72),
        newPassword: z
          .string()
          .min(10, 'New password must be at least 10 characters.')
          .max(72),
      })
      .strict()
      .parse(req.body);

    const user = await User.findById(req.user.id);
    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Please sign in.' });
    }
    const valid = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!valid) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    user.passwordHash = await bcrypt.hash(input.newPassword, 12);
    user.mustChangePassword = false;
    await user.save();

    const updatedSessionUser = {
      ...req.user,
      mustChangePassword: false,
    };
    await regenerateSession(req, (sess) => {
      sess.user = updatedSessionUser;
    });
    await revokeOtherSessions(req, { userId: String(user._id) });

    await recordAuditLog({
      actor: user.email,
      action: 'user.password_changed',
      entityType: 'user',
      entityId: user._id,
      summary: `${user.email} changed their password`,
    });

    res.json({ ok: true, user: updatedSessionUser });
  }

  async function updateProfile(req, res) {
    const input = z
      .object({
        name: z.string().trim().min(2, 'Enter a name.').max(100).optional(),
        phone: z
          .string()
          .trim()
          .regex(/^[+\d() .-]{7,25}$/, 'Enter a valid phone number.')
          .optional(),
        company: z.string().trim().max(150).optional(),
        address: z.string().trim().max(300).optional(),
      })
      .strict()
      .parse(req.body);

    if (
      input.name === undefined &&
      input.phone === undefined &&
      input.company === undefined &&
      input.address === undefined
    ) {
      return res.status(400).json({ error: 'Provide profile fields to update.' });
    }

    const user = await User.findById(req.user.id);
    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Please sign in.' });
    }

    if (input.name !== undefined) user.name = input.name;
    if (input.phone !== undefined) user.phone = input.phone;
    if (input.company !== undefined) user.company = input.company;
    if (input.address !== undefined) user.address = input.address;
    await user.save();

    req.session.user = {
      ...req.user,
      name: user.name,
      phone: user.phone || '',
      company: user.company || '',
      address: user.address || '',
    };

    res.json({ ok: true, user: req.session.user });
  }

  return { login, getSession, logout, changePassword, updateProfile };
}
