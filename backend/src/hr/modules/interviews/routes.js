const express = require('express');
const { hrAdminOnly } = require('../../middleware/hrAccess');
const iv = require('./interviewController');
const offers = require('./offerController');

// /api/hr/interviews - Interviews (kits, schedule, conduct, scorecards, rankings) and Final Round & Offers.
// Already behind protect + hrAccess. Editing the interview kits is for the HR Admin and the Super Admin.
const router = express.Router();

router.get('/overview', iv.overview);
router.post('/schedule', iv.scheduleInterview);
router.patch('/schedule/:id', iv.updateInterview);
router.post('/start', iv.startInterview);
router.get('/conduct/:id', iv.getConduct);
router.post('/conduct/:id', iv.saveConduct);
router.get('/scorecards/:id', iv.getScorecard);
router.get('/report/:candidateId', iv.getReport);
router.get('/candidate/:id', iv.forCandidate);
router.get('/scores', iv.scores);

router.get('/kits', iv.getKits);
router.post('/kits/questions', hrAdminOnly, iv.addQuestion);
router.patch('/kits/questions/:qid', hrAdminOnly, iv.updateQuestion);
router.post('/kits/questions/:qid/move', hrAdminOnly, iv.moveQuestion);

router.get('/offers', offers.listOffers);
router.post('/offers', offers.createOffer);
router.patch('/offers/:id', offers.updateOffer);
router.post('/offers/:id/hire', offers.hireFromOffer);

module.exports = router;
