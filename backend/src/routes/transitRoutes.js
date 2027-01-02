const express = require('express');
const { listTransit, getTransitCase, listStaff, getPccCalendar, runAction, removeFromTransit, restoreToTransit, ackExplanation, getTransitReminders, listExplanations, completeExplanation } = require('../controllers/transitController');
const { protect, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');
const { uploadTransitFile } = require('../middleware/fileUploads');

const router = express.Router();
const TRANSIT_ROLES = [ROLES.ADMIN, ROLES.IN_TRANSIT];

router.use(protect);
router.get('/reminders', authorize(ROLES.ADMIN, ROLES.IN_TRANSIT, ROLES.ASSISTANT_DOCTOR, ROLES.MEDICINE_DEPARTMENT), getTransitReminders);
// Medicine Explanations: the PCC's own; the Admin and the Manager see and work everyone's (the Manager also from 2026-12-18).
router.get('/explanations', authorize(ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR), listExplanations);
router.post('/:patientId/:number/complete-explanation', authorize(ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR), completeExplanation);
// The Admin / Manager give a phase's medicine explanation to another PCC.
router.post('/:patientId/:number/assign-explanation', authorize(ROLES.ADMIN, ROLES.MANAGER), require('../controllers/transitController').assignExplanation);
router.post('/:patientId/:number/medicine-start', authorize(ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR), require('../controllers/transitController').setMedicineStart);
router.post('/:patientId/:number/reschedule-explanation', authorize(ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR), require('../controllers/transitController').rescheduleExplanation);
router.get('/staff', authorize(...TRANSIT_ROLES), listStaff);
router.get('/pcc-workload', authorize(...TRANSIT_ROLES), require('../controllers/transitController').pccWorkload);
router.get('/staff/:id/calendar', authorize(...TRANSIT_ROLES, ROLES.ASSISTANT_DOCTOR), getPccCalendar);
router.get('/', authorize(...TRANSIT_ROLES), listTransit);
router.get('/follow-ups', authorize(...TRANSIT_ROLES), require('../controllers/transitController').listFollowUps);
router.get('/:patientId/:number', authorize(...TRANSIT_ROLES), getTransitCase);
router.delete('/:patientId/:number', authorize(ROLES.ADMIN), removeFromTransit);
router.post('/:patientId/:number/restore', authorize(ROLES.ADMIN, ROLES.MANAGER), restoreToTransit);
router.post('/:patientId/:number/ack-explanation', authorize(ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR), ackExplanation);
router.patch('/:patientId/:number', authorize(...TRANSIT_ROLES), uploadTransitFile.array('files', 10), runAction);

module.exports = router;
