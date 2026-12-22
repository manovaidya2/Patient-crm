const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { compressUploadedFile } = require('../../utils/uploadCompress');

// Files kept by HR (resumes, joining documents, signed letters). Stored in uploads/hr/<folder>, never public: they
// are sent only through an HR route (see sendHrFile), to the HR team and the Super Admin.
const ROOT = path.join(__dirname, '../../../uploads/hr');
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

const folderOf = (folder) => {
  const dir = path.join(ROOT, folder);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
const storageIn = (dir, extOf = (file) => path.extname(file.originalname).toLowerCase().slice(0, 8)) => multer.diskStorage({
  destination: (req, file, cb) => cb(null, dir),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${extOf(file)}`),
});

// hrUpload('resumes').single('file')
const hrUpload = (folder) => multer({
  storage: storageIn(folderOf(folder)),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => (ALLOWED.includes(file.mimetype) ? cb(null, true) : cb(new Error('Only images, PDF, or Word documents are allowed'))),
});

// True when the file on disk starts like a PDF ('%PDF-' in its first bytes), whatever its name says.
const looksLikePdf = async (filePath) => {
  let handle;
  try {
    handle = await fs.promises.open(filePath, 'r');
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(1024), 0, 1024, 0);
    return buffer.subarray(0, bytesRead).includes('%PDF-');
  } catch { return false; } finally { if (handle) await handle.close().catch(() => {}); }
};
// An uploaded file that is not going to be kept (the request was refused).
const removeUpload = async (file) => { if (file?.path) await fs.promises.unlink(file.path).catch(() => {}); };

// hrPdfUpload('jds'): one PDF, optional, in the field 'file' (the other fields of the form stay in req.body; a JSON
// request passes through untouched). PDF only. It is stored compressed: the pictures inside are re-encoded, the text
// stays exactly as it was (utils/uploadCompress); a PDF that would not get smaller is kept as uploaded.
// req.file.originalSize is its size before that. Upload problems are answered here, 400, in plain words.
const hrPdfUpload = (folder, { maxMb = 20 } = {}) => {
  const upload = multer({
    storage: storageIn(folderOf(folder), () => '.pdf'),
    limits: { fileSize: maxMb * 1024 * 1024, files: 1 },
    defParamCharset: 'utf8', // a file name in Hindi stays readable
    fileFilter: (req, file, cb) => (file.mimetype === 'application/pdf' || /\.pdf$/i.test(file.originalname || '') ? cb(null, true) : cb(Object.assign(new Error('Not a PDF'), { code: 'NOT_PDF' }))),
  }).single('file');
  const refuse = (res, message) => res.status(400).json({ success: false, message });
  return (req, res, next) => upload(req, res, async (error) => {
    try {
      if (error) {
        return refuse(res, error.code === 'LIMIT_FILE_SIZE' ? `The PDF is too big. Choose a PDF under ${maxMb} MB.`
          : error.code === 'NOT_PDF' ? 'Only a PDF can be uploaded here. Choose a PDF file.' : 'The PDF could not be uploaded. Try again.');
      }
      if (!req.file) return next();
      if (!(await looksLikePdf(req.file.path))) { await removeUpload(req.file); return refuse(res, 'This file is not a PDF. Choose a PDF file.'); }
      req.file.originalSize = req.file.size;
      req.file.mimetype = 'application/pdf';
      await compressUploadedFile(req.file, { media: false });
      return next();
    } catch (err) { await removeUpload(req.file); return next(err); }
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

module.exports = { hrUpload, hrPdfUpload, looksLikePdf, removeUpload, storedPath, sendHrFile };
