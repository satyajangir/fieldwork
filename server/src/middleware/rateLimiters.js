import rateLimit from 'express-rate-limit';

// Create fresh limiters per application, so separate app instances do not share counters.
export function createRateLimiters() {
  const options = { standardHeaders: 'draft-8', legacyHeaders: false };
  return {
    api: rateLimit({ ...options, windowMs: 60000, limit: 120 }),
    login: rateLimit({ ...options, windowMs: 15 * 60000, limit: 10 }),
    booking: rateLimit({ ...options, windowMs: 3600000, limit: 20 }),
  };
}
