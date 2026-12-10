import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

const MIME_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

async function matchesMagicBytes(filePath, mimetype) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(12);
    const { bytesRead } = await handle.read(buf, 0, 12, 0);
    if (bytesRead < 3) return false;
    switch (mimetype) {
      case 'image/jpeg':
        return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
      case 'image/png':
        return (
          bytesRead >= 8 &&
          buf[0] === 0x89 &&
          buf[1] === 0x50 &&
          buf[2] === 0x4e &&
          buf[3] === 0x47 &&
          buf[4] === 0x0d &&
          buf[5] === 0x0a &&
          buf[6] === 0x1a &&
          buf[7] === 0x0a
        );
      case 'image/gif': {
        if (bytesRead < 6) return false;
        const header = buf.subarray(0, 6).toString('ascii');
        return header === 'GIF87a' || header === 'GIF89a';
      }
      case 'image/webp':
        return (
          bytesRead >= 12 &&
          buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
          buf.subarray(8, 12).toString('ascii') === 'WEBP'
        );
      default:
        return false;
    }
  } finally {
    await handle.close();
  }
}

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function createEquipmentUpload(uploadsDir) {
  const equipmentDir = path.join(uploadsDir, 'equipment');
  fs.mkdirSync(equipmentDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, equipmentDir),
    filename: (req, file, cb) => {
      const ext = MIME_EXTENSIONS[file.mimetype];
      cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    fileFilter: (req, file, cb) => {
      if (!MIME_EXTENSIONS[file.mimetype]) {
        const err = new Error('Upload a JPEG, PNG, WebP, or GIF image.');
        err.status = 400;
        return cb(err);
      }
      cb(null, true);
    },
  });

  return function optionalEquipmentImage(req, res, next) {
    if (!req.is('multipart/form-data')) return next();
    upload.single('image')(req, res, async (err) => {
      if (err) return next(err);
      if (!req.file) return next();
      try {
        const valid = await matchesMagicBytes(req.file.path, req.file.mimetype);
        if (!valid) {
          await fs.promises.unlink(req.file.path).catch(() => {});
          const invalidErr = new Error(
            'Uploaded file content does not match an allowed image format.'
          );
          invalidErr.status = 400;
          return next(invalidErr);
        }
        next();
      } catch (checkErr) {
        await fs.promises.unlink(req.file.path).catch(() => {});
        next(checkErr);
      }
    });
  };
}

export async function removeUploadedImage(uploadsDir, imagePath) {
  if (!imagePath || !imagePath.startsWith('/api/uploads/equipment/')) return;
  const filename = path.basename(imagePath);
  if (!filename) return;
  const fullPath = path.join(uploadsDir, 'equipment', filename);
  await fs.promises.unlink(fullPath).catch(() => {});
}
