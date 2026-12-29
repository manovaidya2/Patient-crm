const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');
const { listPostCounselingPatients, listNotGivenPatients, reassignPostCounselor, returnToReception } = require('../controllers/receptionFlowController');
const { getRecord, saveRecord, adminEditRecord, savePurchase, setVisitPhase, uploadScreenshots, convertToPatient, markNotPurchased, markNotGiven, restoreNotGiven, listDone, previewDigitalPo, createDigitalPo, deleteDigitalPo } = require('../controllers/postCounselingRecordController');

const { uploadPaymentScreenshot } = require('../middleware/upload');

const router = express.Router();
router.use(protect, authorize(ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.MANAGER));
router.get('/patients', listPostCounselingPatients);
router.get('/done', listDone);
router.get('/not-given', listNotGivenPatients);
router.put('/patients/:id/counselor', authorize(ROLES.ADMIN), reassignPostCounselor);
router.post('/patients/:id/return', returnToReception);
router.post('/upload', authorize(ROLES.ADMIN, ROLES.POST_COUNSELOR), uploadPaymentScreenshot.array('screenshot', 10), uploadScreenshots);
router.get('/patients/:id/record', getRecord);
router.put('/patients/:id/record', saveRecord);
// After the outcome (converted / package not purchased): the Admin only (the Super Admin works as the Admin).
router.put('/patients/:id/admin-edit', authorize(ROLES.ADMIN), adminEditRecord);
router.put('/patients/:id/purchase', savePurchase);
router.put('/patients/:id/phase', setVisitPhase);
router.post('/patients/:id/outcome/convert', convertToPatient);
router.get('/patients/:id/digital-po/preview', previewDigitalPo);
router.post('/patients/:id/digital-po', createDigitalPo);
router.delete('/patients/:id/digital-po', deleteDigitalPo);
router.post('/patients/:id/outcome/not-purchased', markNotPurchased);
router.post('/patients/:id/not-given', markNotGiven);
router.post('/patients/:id/restore', restoreNotGiven);

module.exports = router;
