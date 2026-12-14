const express = require('express');
const S = require('./controllers/selfController');

// /api/hr/self - every staff member marks their own Start / End of the day from their own panel. Mounted behind
// protect only (not hrAccess): it reaches nothing but the person's own attendance for today, at the server's time.
const router = express.Router();
router.get('/today', S.today);
router.post('/start', S.start);
router.post('/lunch-start', S.lunchStart);
router.post('/lunch-end', S.lunchEnd);
router.post('/end', S.end);

module.exports = router;
