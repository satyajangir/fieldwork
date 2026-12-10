import mongoose from 'mongoose';

/**
 * Regenerates the current Express session, preserving the returned payload.
 */
export function regenerateSession(req, assignFn) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      assignFn(req.session);
      req.session.save((saveErr) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
}

/**
 * Revokes all other active sessions for a given admin/staff userId or customerId.
 */
export async function revokeOtherSessions(req, { userId, customerId }) {
  const currentSid = req.sessionID;

  if (typeof req.sessionStore?.all === 'function') {
    await new Promise((resolve) => {
      req.sessionStore.all((err, sessions) => {
        if (err || !sessions) return resolve();
        const tasks = Object.entries(sessions)
          .filter(([sid, sess]) => {
            if (sid === currentSid) return false;
            if (userId && String(sess?.user?.id) === String(userId)) return true;
            if (customerId && String(sess?.customerId) === String(customerId))
              return true;
            return false;
          })
          .map(
            ([sid]) => new Promise((done) => req.sessionStore.destroy(sid, () => done()))
          );
        Promise.all(tasks).then(resolve, resolve);
      });
    });
    return;
  }

  if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
    const escapedId = (userId || customerId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = userId ? `"id":"${escapedId}"` : `"customerId":"${escapedId}"`;
    await mongoose.connection.db
      .collection('sessions')
      .deleteMany({
        _id: { $ne: currentSid },
        session: { $regex: pattern },
      })
      .catch(() => {});
  }
}
