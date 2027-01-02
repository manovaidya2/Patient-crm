const express = require('express');
const { hrAdminOnly } = require('../../middleware/hrAccess');
const o = require('./controllers/onboardingController');
const t = require('./controllers/trainingController');
const p = require('./controllers/performanceController');

// /api/hr/joining - Onboarding & TRP, Training, Performance & Growth. Behind protect + hrAccess (routes.js).
// The HR Admin and the Super Admin confirm probation, exit a probationer, approve salary changes and PIP concerns,
// and edit the libraries (checked in the controller for the library, here for the rest).
const router = express.Router();

router.get('/library', o.getLibrary);
router.put('/library/:part', o.saveLibraryPart);

router.get('/onboarding', o.listOnboarding);
router.post('/onboarding/:id/items/:key', o.tickOnboarding);

router.get('/trp', o.listTrp);
router.post('/trp', o.startTrp);
router.put('/trp/:id/ratings', o.rateTrp);
router.post('/trp/:id/decision', o.decideTrp);

router.get('/probation', o.listProbation);
router.get('/probation/:id/report', o.probationReport);
router.post('/probation/:id/reviews', o.addProbationReview);
router.post('/probation/:id/extend', o.extendProbation);
router.post('/probation/:id/confirm', hrAdminOnly, o.confirmProbation);
router.post('/probation/:id/exit', hrAdminOnly, o.exitProbation);

router.get('/training', t.listTraining);
router.post('/training', t.createTraining);
router.post('/training/standard', t.addStandardTrainings);
router.patch('/training/:id', t.updateTraining);
router.get('/skills', t.listSkills);
router.put('/skills/:id', t.rateSkill);
router.post('/skills/:id/plan', t.planForGap);

router.get('/performance/scores', p.listScores);
router.get('/performance/kpis', p.listKpis);
router.post('/performance/kpi-entries', p.addKpiEntry);
router.delete('/performance/kpi-entries/:id', hrAdminOnly, p.deleteKpiEntry);
router.get('/performance/feedback', p.listFeedback);
router.post('/performance/feedback', p.addFeedback);
router.get('/performance/pips', p.listPips);
router.post('/performance/pips', p.startPip);
router.patch('/performance/pips/:id', p.updatePip);
router.post('/performance/pips/:id/checkins', p.addPipCheckin);
router.get('/performance/increments', p.listIncrements);
// Each person's last approved salary change (Payroll > Salary "Last increment").
router.get('/performance/last-increments', require('../../../middleware/errorHandler').asyncHandler(async (req, res) => {
  const rows = await require('./models/HrIncrement').aggregate([
    { $match: { status: 'Approved' } }, { $sort: { effectiveFrom: -1, decidedAt: -1 } },
    { $group: { _id: '$employee', effectiveFrom: { $first: '$effectiveFrom' }, fromCtc: { $first: '$fromCtc' }, toCtc: { $first: '$toCtc' } } },
  ]);
  res.json({ success: true, last: Object.fromEntries(rows.map((r) => [String(r._id), { effectiveFrom: r.effectiveFrom, fromCtc: r.fromCtc, toCtc: r.toCtc }])) });
}));
router.post('/performance/increments', p.proposeIncrement);
router.post('/performance/increments/:id/approve', hrAdminOnly, p.approveIncrement);
router.post('/performance/increments/:id/reject', hrAdminOnly, p.rejectIncrement);
router.post('/performance/concerns/:id/approve', hrAdminOnly, p.approveConcern);
router.post('/performance/reviews/:kind/:id/dismiss', hrAdminOnly, p.dismissReview);

module.exports = router;
