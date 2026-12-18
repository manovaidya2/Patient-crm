const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Files kept by HR (resumes, joining documents, signed letters). Stored in uploads/hr/<folder>, never public: they
// are sent only through an HR route (see sendHrFile), to the HR team and the Super Admin.
const ROOT = path.join(__dirname, '../../../uploads/hr');
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

// hrUpload('resumes').single('file')
const hrUpload = (folder) => {
  const dir = path.join(ROOT, folder);
  fs.mkdirSync(dir, { recursive: true });
  return multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, dir),
      filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname).toLowerCase().slice(0, 8)}`),
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => (ALLOWED.includes(file.mimetype) ? cb(null, true) : cb(new Error('Only images, PDF, or Word documents are allowed'))),
  });
};
// The value to store for an uploaded file: 'hr/<folder>/<name>'.
const storedPath = (folder, file) => (file ? `hr/${folder}/${file.filename}` : '');
// Sends a stored HR file (only paths inside uploads/hr).
const sendHrFile = (res, stored, downloadName = '') => {
  const full = path.resolve(ROOT, '..', String(stored || ''));
  if (!stored || !full.startsWith(ROOT + path.sep) || !fs.existsSync(full)) return res.status(404).json({ success: false, message: 'File not found' });
  return downloadName ? res.download(full, downloadName) : res.sendFile(full);
};

module.exports = { hrUpload, storedPath, sendHrFile };
