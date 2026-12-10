export function createApiSecurity(origin) {
  const allowedOrigins = new Set(
    (Array.isArray(origin) ? origin : String(origin).split(','))
      .map((o) => o.trim())
      .filter(Boolean)
  );
  return function apiSecurity(req, res, next) {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const isWebhook = req.path === '/payments/webhook';
      if (!isWebhook && !allowedOrigins.has(req.get('origin')))
        return res.status(403).json({ error: 'Request origin is not allowed.' });
      const allowsMultipart =
        req.path.startsWith('/admin/equipment') && ['POST', 'PATCH'].includes(req.method);
      const emptyDelete = req.method === 'DELETE' && !req.get('content-type');
      if (
        !emptyDelete &&
        !req.is('application/json') &&
        !(allowsMultipart && req.is('multipart/form-data'))
      )
        return res.status(415).json({ error: 'Send application/json.' });
    }
    next();
  };
}
