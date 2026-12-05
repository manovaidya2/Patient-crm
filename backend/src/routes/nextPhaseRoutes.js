const express = require('express');
const c = require('../controllers/nextPhaseController');
const { protect, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

// "Ready for Next Phase": the PCC (their own patients), the Manager and the Admin.
const router = express.Router();
router.use(protect, authorize(ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR));
router.get('/', c.listNextPhase);
router.post('/:patientId/:phase/calls', c.addCall);
router.post('/:patientId/:phase/readiness', c.setReadiness);
router.post('/:patientId/:phase/book', c.bookAppointment);

module.exports = router;
