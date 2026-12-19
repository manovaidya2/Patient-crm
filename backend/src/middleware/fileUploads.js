const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { optimizeUploadedImage } = require('../utils/recordRoomMedia');
const { withCompression } = require('../utils/uploadCompress');

const allowedMimeTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

const callRecordingMimeTypes = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/aac',
  'audio/ogg',
  'audio/mp4',
  'video/mp4',
  'video/webm',
  'application/octet-stream',
];

const createUpload = (folder, {
  imagesOnly = false,
  allowedTypes = null,
  allowedTypeMessage = 'Only audio or video call recordings are allowed',
  maxFileSize = 10 * 1024 * 1024,
  // Audio / video compression: true, false (the upload compresses them itself) or 'audio' (everything is sound).
  compressMedia = true,
  // Tighter image limits for this upload (utils/uploadCompress imageLimits); null = the common ones.
  image = null,
} = {}) => {
  const uploadDir = path.join(__dirname, '../../uploads', folder);
  fs.mkdirSync(uploadDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname);
      const safeName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
      cb(null, safeName);
    },
  });

  const fileFilter = (req, file, cb) => {
    const allowed = allowedTypes
      // 'audio/webm;codecs=opus' (a browser recording) counts as 'audio/webm'.
      ? allowedTypes.includes(String(file.mimetype || '').split(';')[0].trim())
      : imagesOnly
        ? file.mimetype.startsWith('image/')
        : allowedMimeTypes.includes(file.mimetype);
    if (allowed) {
      cb(null, true);
    } else {
      cb(
        new Error(
          allowedTypes
            ? allowedTypeMessage
            : imagesOnly
              ? 'Only image files are allowed'
              : 'Only images, PDF, or Word documents are allowed'
        )
      );
    }
  };

  // Every image / PDF received is stored compressed (utils/uploadCompress).
  return withCompression(multer({
    storage,
    fileFilter,
    limits: { fileSize: maxFileSize },
  }), { media: compressMedia, image });
};

const removeUploadedFiles = async (files) => Promise.all((files || []).map((file) => fs.promises.unlink(file.path).catch(() => {})));
const optimizeRecordRoomImages = async (req, res, next) => {
  const files = req.files || [];
  const optimized = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < files.length) {
      const index = cursor;
      cursor += 1;
      // PDFs, and images the common upload compression already handled (made smaller, or found small enough), stay.
      optimized[index] = files[index].mimetype === 'application/pdf' || files[index].checked ? files[index] : await optimizeUploadedImage(files[index]);
    }
  };
  try {
    const results = await Promise.allSettled(Array.from({ length: Math.min(3, files.length) }, worker));
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    req.files = optimized;
    next();
  } catch (error) {
    await removeUploadedFiles([...files, ...optimized.filter(Boolean)]);
    error.statusCode = 400;
    error.message = 'One of the images could not be optimized. Use a clear JPG or PNG image.';
    next(error);
  }
};

module.exports = {
  uploadStageRecord: createUpload('records'),
  uploadConsultationFeeProof: createUpload('consultation-fees'),
  uploadRecordRoomImages: createUpload('records', {
    maxFileSize: 50 * 1024 * 1024,
    allowedTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'],
    allowedTypeMessage: 'Only images or PDF documents are allowed',
  }),
  optimizeRecordRoomImages,
  uploadPrescription: createUpload('prescriptions'),
  uploadMedicineImage: createUpload('medicine', { imagesOnly: true }),
  uploadCourierImage: createUpload('courier', { imagesOnly: true }),
  uploadTransitFile: createUpload('transit'),
  uploadPurchaseOrderFile: createUpload('purchase-orders'),
  uploadTeamChatFile: createUpload('team-chat'),
  // Bills of clinic expenses and medicine purchases (photo or PDF).
  uploadExpenseBill: createUpload('expenses'),
  // The doctor's recorded voice reply to a PCC's advice request (browser recording: webm / ogg / mp4 audio).
  uploadAdviceVoice: createUpload('advice-voice', {
    allowedTypes: ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/aac', 'video/webm'],
    allowedTypeMessage: 'Only an audio recording can be sent as voice advice',
    maxFileSize: 25 * 1024 * 1024,
    compressMedia: false, // adviceController compresses the voice (utils/audioCompress)
  }),
  // Photos a PCC adds to a patient query for the doctor. Storage matters here (many queries, photos kept for good),
  // so they are stored smaller than other uploads: longest side 1800 px (a photographed A4 report stays readable),
  // JPEG quality 75, and only a photo already under 150 KB (or a JPG within 1800 px and 400 KB) is kept as sent.
  uploadQueryImages: createUpload('advice-images', {
    allowedTypes: ['image/jpeg', 'image/png', 'image/webp'],
    allowedTypeMessage: 'Only JPG, PNG or WebP images can be added to a query',
    image: { maxSide: 1800, quality: 75, smallBytes: 150 * 1024, heavyJpegBytes: 400 * 1024 },
  }),
  uploadScheduleCompletion: createUpload('schedule'),
  uploadFollowUpVideo: createUpload('followup-videos', {
    allowedTypes: ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-msvideo', 'video/3gpp'],
    allowedTypeMessage: 'Only MP4, MOV, WebM, AVI, or 3GP videos are allowed',
    maxFileSize: 300 * 1024 * 1024,
    compressMedia: false, // uploadFollowUpVideo compresses it (utils/followUpVideo)
  }),
  uploadCallRecording: createUpload('recording', {
    allowedTypes: callRecordingMimeTypes,
    maxFileSize: 100 * 1024 * 1024,
    compressMedia: 'audio', // stored as a small Opus recording
  }),
};
