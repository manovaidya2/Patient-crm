const express = require('express');
const c = require('../controllers/phoneCallController');
const { protect, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');

// Calls from the staff phones. The webhook answers to the call app's key only (no login). The Calls page and the
// recordings are for the Admin, the Manager and the Doctor (user, 2026-12-29); the setup (it shows the webhook key)
// stays with the Admin.
const router = express.Router();
router.post('/webhook', c.verifySecret, c.takeRecording, c.receive);
const CALL_VIEWERS = [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR];
router.get('/', protect, authorize(...CALL_VIEWERS), c.listCalls);
router.get('/setup', protect, authorize(ROLES.ADMIN), c.setup);
router.get('/:id/recording', protect, authorize(...CALL_VIEWERS), c.recordingFile);

module.exports = router;
