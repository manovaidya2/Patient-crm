// Files given as proof for work entered by hand and for given tasks. Kept in uploads/daily under a random name; the
// extension comes from the checked file type, never from the name the person's file had.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { withCompression } = require('../utils/uploadCompress');

const FOLDER = path.join(__dirname, '../../uploads/daily');
const TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'application/pdf': '.pdf' };
const MAX_FILES = 3;
const MAX_MB = 10;

const upload = withCompression(multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => fs.mkdir(FOLDER, { recursive: true }, (error) => cb(error, FOLDER)),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${TYPES[file.mimetype]}`),
  }),
  limits: { files: MAX_FILES, fileSize: MAX_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => (TYPES[file.mimetype] ? cb(null, true) : cb(Object.assign(new Error('Proof can be a photo (JPG, PNG, WebP, GIF) or a PDF.'), { statusCode: 400 }))),
})).array('proof', MAX_FILES);

const WORDS = { LIMIT_FILE_SIZE: `A file can be at most ${MAX_MB} MB.`, LIMIT_FILE_COUNT: `At most ${MAX_FILES} files can be added.`, LIMIT_UNEXPECTED_FILE: `At most ${MAX_FILES} files can be added.` };
// Reads the files of a request; when the request is then refused, they are removed again.
const proofFiles = (req, res, next) => {
  res.on('finish', () => { if (res.statusCode >= 400) (req.files || []).forEach((f) => fs.unlink(f.path, () => {})); });
  upload(req, res, (error) => {
    if (!error) return next();
    if (error.name === 'MulterError') return res.status(400).json({ success: false, message: WORDS[error.code] || 'The file could not be read.' });
    return next(error);
  });
};
const filesOf = (req) => (req.files || []).map((f) => ({ url: `/uploads/daily/${f.filename}`, name: String(f.originalname || '').slice(0, 120), mime: f.mimetype }));
// The earlier files a person keeps when they change an entry: only files that are really on it.
const keptOf = (keep, proof = []) => {
  let links = keep;
  if (typeof keep === 'string') { try { links = JSON.parse(keep); } catch { links = []; } }
  return (Array.isArray(links) ? proof.filter((p) => links.includes(p.url)) : []).map((p) => ({ url: p.url, name: p.name, mime: p.mime }));
};

module.exports = { proofFiles, filesOf, keptOf, MAX_FILES };
