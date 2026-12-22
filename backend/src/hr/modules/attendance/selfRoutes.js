const express = require('express');
const S = require('./controllers/selfController');
const L = require('./controllers/selfLeaveController');

// /api/hr/self - every staff member marks their own Start / End of the day from their own panel. Mounted behind
// protect only (not hrAccess): it reaches nothing but the person's own attendance for today, at the server's time, and their own leave.
const router = express.Router();
router.get('/today', S.today);
router.post('/start', S.start);
router.post('/lunch-start', S.lunchStart);
router.post('/lunch-end', S.lunchEnd);
router.post('/tea-start', S.teaStart);
router.post('/tea-end', S.teaEnd);
router.post('/end', S.end);

// My own leave (asked 2026-12-17): see it, ask for it with the form photo, take back a waiting request.
router.get('/leaves', L.myLeaves);
router.post('/leaves', L.applyLeave);
router.post('/leaves/:id/cancel', L.cancelMyLeave);
router.get('/leaves/:id/form', L.myLeaveForm);

module.exports = router;
