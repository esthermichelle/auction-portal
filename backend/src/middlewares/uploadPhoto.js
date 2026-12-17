import multer from 'multer';

import { AppError } from '../errors/AppError.js';
import { MAX_PHOTO_BYTES } from '../storage/photo-storage.js';

const MULTER_ERRORS = {
  LIMIT_FILE_SIZE: [413, 'Photo must be 5 MB or smaller'],
  LIMIT_FILE_COUNT: [400, 'Send exactly one photo'],
  LIMIT_UNEXPECTED_FILE: [400, 'Send the photo in a form field named "photo"'],
  LIMIT_FIELD_COUNT: [400, 'Only the "photo" field is allowed'],
  LIMIT_PART_COUNT: [400, 'Only the "photo" field is allowed'],
};

// Kept in memory (max 5 MB) so the bytes can be checked before anything
// touches the disk. Runs after authenticate/requireRole/verifyCsrf, so
// anonymous or cross-site requests are rejected before any upload is read.
const parseSinglePhoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 0, parts: 1 },
}).single('photo');

export function uploadPhoto(req, res, next) {
  parseSinglePhoto(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      const [status, message] = MULTER_ERRORS[err.code] ?? [
        400,
        'Invalid upload',
      ];
      return next(new AppError(status, message));
    }
    if (err) {
      return next(new AppError(400, 'Malformed multipart upload'));
    }
    if (!req.file) {
      return next(
        new AppError(
          400,
          'Send the photo as multipart/form-data in a field named "photo"',
        ),
      );
    }
    return next();
  });
}
