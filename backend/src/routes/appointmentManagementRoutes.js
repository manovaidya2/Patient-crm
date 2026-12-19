const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');
const controller = require('../controllers/appointmentManagementController');
const appointmentForm = require('../controllers/appointmentFormController');
const financialLedger = require('../controllers/financialLedgerController');
const receptionFlow = require('../controllers/receptionFlowController');
const { uploadStageRecord, uploadConsultationFeeProof } = require('../middleware/fileUploads');

// Reception's Appointment Management and the appointment form that both sheets open. Mounted at /api/sales-sheet, the
// address it has always had; the Sales Appointment Sheet's own routes (/columns, /appointments...) are mounted at the
// same address from src/sales/sheet/routes.js (the Sales system).
const router = express.Router();
router.use(protect, authorize(ROLES.ADMIN, ROLES.SALES_TEAM, ROLES.RECEPTIONIST));
// The appointment form (a Sales row or a Reception row), its calls, fee and payments.
router.get('/forms/:sheet/:id', appointmentForm.getForm);
router.get('/forms/management/:id/calls', controller.listManagementCalls);
router.post('/forms/management/:id/calls', controller.logManagementCall);
router.patch('/forms/management/:id/calls/:callId', controller.editManagementCall);
router.get('/banks', appointmentForm.listBanks);
router.patch('/forms/:sheet/:id/field', appointmentForm.updateField);
router.patch('/forms/:sheet/:id/fee', appointmentForm.updateFee);
router.post('/forms/:sheet/:id/receipts', appointmentForm.prepareReceipt, uploadConsultationFeeProof.array('proof', 5), financialLedger.createReceipt);
router.patch('/forms/sales/:id/receipts/:receiptId', authorize(ROLES.ADMIN, ROLES.SALES_TEAM), appointmentForm.updateSalesReceipt);
router.patch('/forms/management/:id/receipts/:receiptId', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), appointmentForm.updateReceptionReceipt);
// The order of the columns of a sheet, and the history of a row.
router.get('/layout', controller.listLayout);
router.put('/layout', authorize(ROLES.ADMIN), controller.updateLayout);
router.get('/timeline/:sheet/:id', authorize(ROLES.ADMIN, ROLES.MANAGER), controller.listTimeline);
// Reception's Appointment Management.
router.get('/management', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST, ROLES.SALES_TEAM), controller.listManagedAppointments);
router.get('/management-columns', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST, ROLES.SALES_TEAM), controller.listManagementColumns);
router.post('/upload', uploadStageRecord.single('file'), controller.uploadManagementAttachment);
router.post('/consultation-upload', uploadConsultationFeeProof.single('file'), controller.uploadConsultationFeeProof);
router.post('/management-columns', authorize(ROLES.ADMIN), controller.createManagementColumn);
router.patch('/management-columns/:id', authorize(ROLES.ADMIN), controller.updateManagementColumn);
router.delete('/management-columns/:id', authorize(ROLES.ADMIN), controller.deleteManagementColumn);
router.post('/management', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), controller.createManagedAppointment);
router.post('/management/:id/arrival', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), receptionFlow.markArrival);
router.get('/management/:id/registration', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), receptionFlow.getRegistration);
router.put('/management/:id/registration', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), receptionFlow.saveRegistration);
router.post('/management/:id/registration/send', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), receptionFlow.sendRegistration);
router.get('/existing-patient', receptionFlow.lookupExistingPatient);
router.get('/post-counselors', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), receptionFlow.listPostCounselors);
router.patch('/management/:id', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), controller.updateManagedAppointment);
router.delete('/management/:id', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), controller.deleteManagedAppointment);
router.post('/management/:id/reschedule', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), controller.rescheduleManagedAppointment);
router.post('/management/:id/cancel-accept', authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), controller.cancelAcceptance);
module.exports = router;
