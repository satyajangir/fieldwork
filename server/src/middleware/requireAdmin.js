import { hasPermission } from '@fieldwork/shared/rental';
import { Customer, User } from '../models/index.js';

export async function requireCustomerOrStaff(req, res, next) {
  const userId = req.session?.user?.id;
  if (userId) {
    const user = await User.findById(userId).select('isActive role').lean();
    if (user?.isActive) {
      req.user = user;
      return next();
    }
  }
  const customerId = req.session?.customerId;
  if (customerId) {
    const exists = await Customer.exists({ _id: customerId });
    if (exists) return next();
  }
  return res
    .status(401)
    .json({ error: 'Please sign in or create an account to continue.' });
}

export async function requireAuth(req, res, next) {
  const userId = req.session?.user?.id;
  if (!userId) {
    return res.status(401).json({ error: 'Please sign in.' });
  }
  const user = await User.findById(userId)
    .select('name email phone company role isActive mustChangePassword')
    .lean();
  if (!user || !user.isActive) {
    return req.session.destroy(() => {
      res.status(401).json({ error: 'Please sign in.' });
    });
  }
  req.user = {
    id: String(user._id),
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    company: user.company || '',
    role: user.role,
    mustChangePassword: Boolean(user.mustChangePassword),
  };
  req.session.user = req.user;
  next();
}

export const requireAdmin = requireAuth;

export function requirePermission(permission) {
  return function checkPermission(req, res, next) {
    if (!req.user || !hasPermission(req.user.role, permission)) {
      return res.status(403).json({
        error: 'You do not have permission to perform this action.',
      });
    }
    next();
  };
}
