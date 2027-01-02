const express = require('express');
const {
  getPatients,
  checkPatientCode,
  getDashboardStats,
  getStaffDashboardStats,
  getPaymentsLedger,
  getRefundsLedger,
  getPatientById, getPatientPurchaseOrders,
  deletePatient,
  deletePatientAttachment,
  getPatientCallLogs,
  getPatientPhoneCalls,
  getPatientCallRecording,
  getPatientRecordRoom,
  addPoPaperImages,
  createPatient,
  getPendingApprovals,
  approvePatient,
  updatePatientStatus,
  updatePatient,
  updatePatientStage,
  addStagePayment,
  updateStagePayment,
  deleteStagePayment,
  approveStagePayment,
  cancelStagePayment, getPaymentCancelAlerts, checkPaymentCancelAlert,
  initiatePaymentRefund,
  updatePaymentRefund,
  uploadStageRecord,
  deleteStageRecordScan,
  requestStageMedicine,
  addFollowUp,
  updateFollowUp,
  uploadFollowUpVideo,
  deleteFollowUp,
  addFamilySession,
  updateFamilySession,
  deleteFamilySession,
  setFollowUpOutcome,
  setFamilySessionOutcome,
} = require('../controllers/patientController');
const {
  listScheduleNotes,
  addScheduleNote,
  deleteScheduleNote,
} = require('../controllers/scheduleNoteController');
const { protect, authorize } = require('../middleware/auth');
const { uploadPaymentScreenshot } = require('../middleware/upload');
const { uploadStageRecord: uploadRecordMiddleware, uploadPrescription, uploadScheduleCompletion, uploadFollowUpVideo: uploadFollowUpVideoMiddleware } = require('../middleware/fileUploads');
const { PATIENT_ACCESS_ROLES, PATIENT_FULL_ACCESS_ROLES, ROLES } = require('../constants/roles');

const router = express.Router();
const PATIENT_WRITE_ROLES = PATIENT_ACCESS_ROLES.filter((role) => ![ROLES.RECEPTIONIST, ROLES.IN_TRANSIT].includes(role));
// In Transit adds patients too (e.g. an older patient whose medicine they handle); Reception does not.
const PATIENT_CREATE_ROLES = PATIENT_FULL_ACCESS_ROLES.filter((role) => role !== ROLES.RECEPTIONIST);
const PACKAGE_STAGE_EDIT_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR];
const PATIENT_RECORD_EDIT_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST];
const PAYMENT_ADD_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST];
const MEDICINE_REQUEST_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT];

router.use(protect, authorize(...PATIENT_ACCESS_ROLES, ROLES.SALES_TEAM));
router.use(function patientViewerAccess(req, res, next) {
  if (req.user.role === ROLES.SALES_TEAM
    && !(req.method === 'GET' && (req.path === '/' || /^\/[a-f\d]{24}$/i.test(req.path)))) {
    return res.status(403).json({ success: false, message: 'Patient access is view-only' });
  }
  next();
});

router.get('/', getPatients);
// All Patients > Download CSV: the whole list with each patient's personal details (Admin only).
router.get('/export', authorize(ROLES.ADMIN), require('../controllers/patientController').exportPatients);
// Patients with a tag (e.g. Actor patient), active and inactive.
router.get('/tagged/:tag', require('../controllers/patientController').listTaggedPatients);
router.get('/check-code', authorize(...PATIENT_CREATE_ROLES), checkPatientCode);
router.post('/', authorize(...PATIENT_CREATE_ROLES), createPatient);
router.get('/dashboard-stats', authorize(ROLES.ADMIN, ROLES.DOCTOR), getDashboardStats);
router.get('/staff-dashboard-stats', authorize(ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR, ROLES.PSYCHOLOGIST), getStaffDashboardStats);
router.get('/payments-ledger', authorize(ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT), getPaymentsLedger);
router.get('/refunds-ledger', authorize(ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT), getRefundsLedger);
router.get('/pending-approvals', authorize(ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT), getPendingApprovals);
router.get('/:id/calls', getPatientCallLogs);
// Calls from the staff phones (call app) with their recordings: the patient's Calls tab.
router.get('/:id/phone-calls', getPatientPhoneCalls);
router.get('/:id/phone-calls/:callId/recording', getPatientCallRecording);
router.get('/:id/record-room', getPatientRecordRoom);
router.get('/payment-cancel-alerts', getPaymentCancelAlerts);
router.get('/:id/purchase-orders', getPatientPurchaseOrders);
router.get('/:id', getPatientById);
router.delete('/:id', authorize(ROLES.ADMIN), deletePatient);
router.delete('/:id/attachments', authorize(ROLES.ADMIN), deletePatientAttachment);
router.patch('/:id/approve', authorize(ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT), approvePatient);
router.patch('/:id/status', authorize(ROLES.ADMIN, ROLES.DOCTOR, ROLES.POST_COUNSELOR), updatePatientStatus);
router.patch('/:id/tags', authorize(...require('../constants/patientTags').TAG_EDIT_ROLES), require('../controllers/patientController').setPatientTag);
router.patch('/:id', authorize(...PATIENT_WRITE_ROLES, ROLES.IN_TRANSIT), updatePatient);
router.patch('/:id/stages/:number', authorize(...PACKAGE_STAGE_EDIT_ROLES, ROLES.ASSISTANT_DOCTOR, ROLES.MANAGER), updatePatientStage);
router.post('/:id/stages/:number/po-paper/images', authorize(ROLES.ADMIN, ROLES.POST_COUNSELOR), uploadPaymentScreenshot.array('screenshot', 10), addPoPaperImages);
router.post('/:id/stages/:number/payments', authorize(...PAYMENT_ADD_ROLES), uploadPaymentScreenshot.array('screenshot', 10), addStagePayment);
router.patch('/:id/stages/:number/payments/:paymentId', authorize(ROLES.ADMIN, ROLES.POST_COUNSELOR), uploadPaymentScreenshot.array('screenshot', 10), updateStagePayment);
router.delete('/:id/stages/:number/payments/:paymentId', authorize(ROLES.ADMIN), deleteStagePayment);
router.patch('/:id/stages/:number/payments/:paymentId/approve', authorize(ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT), approveStagePayment);
router.patch('/:id/stages/:number/payments/:paymentId/cancel-alert', checkPaymentCancelAlert);
router.patch('/:id/stages/:number/payments/:paymentId/cancel', authorize(ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT), cancelStagePayment);
router.post('/:id/stages/:number/payments/:paymentId/refunds', authorize(ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT), uploadPaymentScreenshot.array('screenshot', 10), initiatePaymentRefund);
router.post('/:id/refunds', authorize(ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT), uploadPaymentScreenshot.array('screenshot', 10), initiatePaymentRefund);
router.patch('/:id/stages/:number/payments/:paymentId/refunds/:refundId', authorize(ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT), uploadPaymentScreenshot.array('screenshot', 10), updatePaymentRefund);
router.post('/:id/stages/:number/record', authorize(...PATIENT_RECORD_EDIT_ROLES), uploadRecordMiddleware.array('record', 30), uploadStageRecord);
router.delete('/:id/stages/:number/record-scans/:scanId', authorize(...PATIENT_RECORD_EDIT_ROLES), deleteStageRecordScan);
router.post('/:id/stages/:number/medicine-request', authorize(...MEDICINE_REQUEST_ROLES), uploadPrescription.array('prescription', 10), requestStageMedicine);
router.post('/:id/stages/:number/followups', authorize(...PATIENT_WRITE_ROLES), addFollowUp);
router.patch('/:id/stages/:number/followups/:entryId', authorize(...PATIENT_WRITE_ROLES), uploadScheduleCompletion.array('completionFiles', 10), updateFollowUp);
router.post('/:id/stages/:number/followups/:entryId/video', authorize(...PATIENT_WRITE_ROLES), uploadFollowUpVideoMiddleware.single('video'), uploadFollowUpVideo);
router.delete('/:id/stages/:number/followups/:entryId', authorize(ROLES.ADMIN), deleteFollowUp);
router.patch('/:id/stages/:number/followups/:entryId/outcome', authorize(...PATIENT_WRITE_ROLES), setFollowUpOutcome);
router.post('/:id/stages/:number/family-sessions', authorize(...PATIENT_WRITE_ROLES), addFamilySession);
router.patch('/:id/stages/:number/family-sessions/:entryId', authorize(...PATIENT_WRITE_ROLES), uploadScheduleCompletion.array('completionFiles', 10), updateFamilySession);
router.delete('/:id/stages/:number/family-sessions/:entryId', authorize(ROLES.ADMIN), deleteFamilySession);
router.patch('/:id/stages/:number/family-sessions/:entryId/outcome', authorize(...PATIENT_WRITE_ROLES), setFamilySessionOutcome);

// One shared notepad per stage for Follow-ups and one for Family Sessions (not tied to
// a single scheduled entry) — every user only ever sees, adds and deletes their own
// notes here (enforced in the controller).
router.get('/:id/stages/:number/followups/notes', authorize(...PATIENT_WRITE_ROLES), listScheduleNotes('followup'));
router.post('/:id/stages/:number/followups/notes', authorize(...PATIENT_WRITE_ROLES), addScheduleNote('followup'));
router.delete('/:id/stages/:number/followups/notes/:noteId', authorize(...PATIENT_WRITE_ROLES), deleteScheduleNote('followup'));
router.get('/:id/stages/:number/family-sessions/notes', authorize(...PATIENT_WRITE_ROLES), listScheduleNotes('family_session'));
router.post('/:id/stages/:number/family-sessions/notes', authorize(...PATIENT_WRITE_ROLES), addScheduleNote('family_session'));
router.delete('/:id/stages/:number/family-sessions/notes/:noteId', authorize(...PATIENT_WRITE_ROLES), deleteScheduleNote('family_session'));

// Next appointment of an existing patient after a completed phase, booked by the PCC (like Reception's direct booking).
// The Doctor too: the next-phase card of Treatment Delivery reads this form.
const BOOK_APPOINTMENT_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR];
router.get('/:id/book-appointment', protect, authorize(...BOOK_APPOINTMENT_ROLES), require('../controllers/appointmentManagementController').getAppointmentBooking);
router.post('/:id/book-appointment', protect, authorize(...BOOK_APPOINTMENT_ROLES), require('../controllers/appointmentManagementController').bookAppointmentForPatient);

module.exports = router;
