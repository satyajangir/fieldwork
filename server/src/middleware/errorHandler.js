import { z } from 'zod';
import multer from 'multer';
export function errorHandler(err, req, res, next) {
  if (err instanceof z.ZodError)
    return res.status(400).json({ error: err.issues[0]?.message || 'Invalid input.' });
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE')
      return res.status(413).json({ error: 'Image must be 5 MB or smaller.' });
    return res.status(400).json({ error: err.message || 'Invalid file upload.' });
  }
  if (err.status === 400) return res.status(400).json({ error: err.message });
  if (err.code === 11000) {
    if (err.keyPattern?.slug)
      return res
        .status(409)
        .json({ error: 'An equipment item with this slug already exists.' });
    if (err.keyPattern?.email)
      return res
        .status(409)
        .json({ error: 'A staff account with this email already exists.' });
    return res.status(409).json({
      error:
        'This equipment is already reserved for one or more selected days. Choose another date range.',
    });
  }
  if (err.type === 'entity.too.large')
    return res.status(413).json({ error: 'Request is too large.' });
  if (err instanceof SyntaxError || /^(Use valid|Choose a rental)/.test(err.message))
    return res.status(400).json({ error: 'Check your dates and request format.' });
  console.error('Request failed:', err.name);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

export function apiNotFound(req, res) {
  res.status(404).json({ error: 'Endpoint not found.' });
}
