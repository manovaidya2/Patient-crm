const express = require('express');
const {
  PO_VIEW_ROLES, PO_CREATE_ROLES, PO_VERIFY_ROLES,
  listPurchaseOrders, getPurchaseOrder, getPurchaseOrderForm, uploadPaperFiles, createPurchaseOrder, updatePurchaseOrder, adminEditPurchaseOrder, getAdminEditForm, addPurchaseOrderPayment,
  verifyDetails, verifyPayment, rejectPurchaseOrder, requestMedicine, updateMedicineRequest, activatePhase, revertStep, updatePlan, deletePurchaseOrder,
} = require('../controllers/purchaseOrderController');
const { protect, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');
const { uploadPurchaseOrderFile, uploadPrescription } = require('../middleware/fileUploads');
const { uploadPaymentScreenshot } = require('../middleware/upload');

const router = express.Router();
const poFiles = uploadPurchaseOrderFile.fields([{ name: 'paper', maxCount: 10 }, { name: 'screenshot', maxCount: 10 }]);

router.use(protect);
router.get('/', authorize(...PO_VIEW_ROLES), listPurchaseOrders);
router.get('/form', authorize(...PO_CREATE_ROLES), getPurchaseOrderForm);
router.get('/exception-payments', authorize(ROLES.DOCTOR, ROLES.ADMIN), require('../controllers/purchaseOrderController').listPaymentExceptions);
router.post('/upload', authorize(...PO_CREATE_ROLES), uploadPaymentScreenshot.array('screenshot', 10), uploadPaperFiles);
router.post('/', authorize(...PO_CREATE_ROLES), createPurchaseOrder);
router.get('/:id', authorize(...PO_VIEW_ROLES), getPurchaseOrder);
// The Medicine Department reads the treatment components while making papers; the PCC reads it on Medicine Explanations.
router.get('/:id/post-counselling', authorize(...PO_VIEW_ROLES, ROLES.ASSISTANT_DOCTOR, ROLES.MEDICINE_DEPARTMENT), require('../controllers/postCounselingRecordController').getRecordForPo);
router.patch('/:id', authorize(...PO_CREATE_ROLES), poFiles, updatePurchaseOrder);
// The Admin (and the Super Admin, who works as one) changes a PO at any step: the form as the PO stands, then the save.
router.get('/:id/admin-edit', authorize(ROLES.ADMIN), getAdminEditForm);
router.patch('/:id/admin-edit', authorize(ROLES.ADMIN), poFiles, adminEditPurchaseOrder);
router.post('/:id/payments', authorize(...PO_CREATE_ROLES), poFiles, addPurchaseOrderPayment);
router.post('/:id/verify-details', authorize(...PO_VERIFY_ROLES), verifyDetails);
router.post('/:id/exception-payment/approve', authorize(ROLES.DOCTOR, ROLES.ADMIN), require('../controllers/purchaseOrderController').approvePaymentException);
router.post('/:id/verify-payment', authorize(...PO_VERIFY_ROLES), verifyPayment);
router.post('/:id/reject', authorize(...PO_VERIFY_ROLES), rejectPurchaseOrder);
router.patch('/:id/plan', authorize(ROLES.ADMIN, ROLES.POST_COUNSELOR), updatePlan);
router.post('/:id/medicine-request', authorize(...PO_VERIFY_ROLES), uploadPrescription.array('prescription', 10), requestMedicine);
router.patch('/:id/medicine-request', authorize(...PO_VERIFY_ROLES), updateMedicineRequest);
router.post('/:id/activate-phase', authorize(...PO_VERIFY_ROLES), activatePhase);
router.post('/:id/revert', authorize(ROLES.ADMIN, ROLES.MANAGER), revertStep);
router.delete('/:id', authorize(ROLES.ADMIN), deletePurchaseOrder);

module.exports = router;
