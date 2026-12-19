const express = require('express');
const {
  createAdviceRequest,
  listPatientAdvice,
  listAdviceRequests,
  listAdviceGiven,
  getUnreadAdviceCount,
  respondToAdviceRequest,
  updateAdviceRequest,
  updateAdviceAnswer,
  markSentToPatient,
  addQueryFollowUp,
  resolveQuery,
  askDoctorAgain,
  ringDoctorAlarm,
  doctorAdviceAlarms,
  listPatientQueries,
} = require('../controllers/adviceController');
const { protect } = require('../middleware/auth');
const { uploadAdviceVoice, uploadQueryImages } = require('../middleware/fileUploads');
const { QUERY_IMAGE_LIMIT } = require('../models/AdviceRequest');

// The photos sent with a question (multipart "images"). A plain JSON request passes through untouched.
const queryImages = (req, res, next) => uploadQueryImages.array('images', QUERY_IMAGE_LIMIT)(req, res, (error) => {
  if (error?.code === 'LIMIT_UNEXPECTED_FILE') return res.status(400).json({ success: false, message: `Add up to ${QUERY_IMAGE_LIMIT} images to one question` });
  if (error?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ success: false, message: 'Each image can be up to 10 MB' });
  if (error && /^Only JPG, PNG or WebP/.test(error.message || '')) return res.status(400).json({ success: false, message: error.message });
  return next(error);
});

const router = express.Router();

router.use(protect);

router.get('/unread-count', getUnreadAdviceCount);
router.get('/queries', listPatientQueries);
router.get('/doctor-alarms', doctorAdviceAlarms);
router.post('/:id/sent', markSentToPatient);
router.post('/:id/follow-up', addQueryFollowUp);
router.post('/:id/resolve', resolveQuery);
router.post('/:id/ask-again', queryImages, askDoctorAgain);
router.post('/:id/alarm', ringDoctorAlarm);
router.get('/requests', listAdviceRequests);
router.get('/given', listAdviceGiven);
router.get('/patients/:patientId', listPatientAdvice);
router.post('/patients/:patientId', queryImages, createAdviceRequest);
router.patch('/:id/request', queryImages, updateAdviceRequest);
router.patch('/:id/advice', uploadAdviceVoice.single('voice'), updateAdviceAnswer);
router.patch('/:id/respond', uploadAdviceVoice.single('voice'), respondToAdviceRequest);

module.exports = router;
