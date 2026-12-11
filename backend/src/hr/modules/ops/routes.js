const express = require('express');
const { hrAdminOnly } = require('../../middleware/hrAccess');
const { hrUpload } = require('../../utils/upload');
const myDay = require('./controllers/myDay');
const rounds = require('./controllers/rounds');
const verify = require('./controllers/verify');
const scorecard = require('./controllers/scorecard');
const activity = require('./controllers/activity');

// /api/hr/ops - My Day and Floor Rounds & Checks (HR panel); Task Verification, HR Scorecard and Activity Log
// (Admin panel: HR Admin and Super Admin only). Already behind protect + hrAccess.
const router = express.Router();

// My Day: own checklist with proof, end-of-day report, delegated tasks. The task library is the HR Admin's.
router.get('/my-day', myDay.getMyDay);
router.post('/my-day/ticks', hrUpload('proofs').single('file'), myDay.tick);
router.delete('/my-day/ticks/:task', myDay.untick);
router.get('/my-day/ticks/:id/file', myDay.tickFile);
router.post('/my-day/eod', myDay.saveEod);
router.post('/todos', myDay.createTodo);
router.patch('/todos/:id', myDay.updateTodo);
router.get('/tasks', hrAdminOnly, myDay.listTasks);
router.post('/tasks', hrAdminOnly, myDay.createTask);
router.patch('/tasks/:id', hrAdminOnly, myDay.updateTask);

// Floor rounds, issues and surprise checks.
router.get('/rounds/today', rounds.today);
router.post('/rounds/start', rounds.start);
router.post('/rounds/:id/cancel', rounds.cancel);
router.post('/rounds/:id/save', rounds.save);
router.get('/rounds/issues', rounds.issues);
router.post('/rounds/issues/:id/recheck', rounds.recheck);
router.get('/pings', rounds.pings);
router.post('/pings/:slot/answer', rounds.answer);
router.post('/pings/:id/verdict', hrAdminOnly, rounds.verdict);
router.post('/audits', hrAdminOnly, rounds.audit);

// Admin panel.
router.get('/verify', hrAdminOnly, verify.list);
router.post('/verify/:id', hrAdminOnly, verify.decide);
router.put('/config', hrAdminOnly, verify.saveConfig);
router.get('/scorecard', hrAdminOnly, scorecard.card);
router.get('/scorecard/team', hrAdminOnly, scorecard.team);
router.get('/scorecard/setup', hrAdminOnly, scorecard.setup);
router.post('/scorecard/kras', hrAdminOnly, scorecard.saveKra);
router.patch('/scorecard/kras/:id', hrAdminOnly, scorecard.saveKra);
router.post('/scorecard/kpis', hrAdminOnly, scorecard.saveKpi);
router.patch('/scorecard/kpis/:id', hrAdminOnly, scorecard.saveKpi);
router.get('/scorecard/kpis/:id/entries', hrAdminOnly, scorecard.entries);
router.post('/scorecard/kpis/:id/entries', hrAdminOnly, scorecard.addEntry);
router.post('/scorecard/entries/:id/remove', hrAdminOnly, scorecard.removeEntry);
router.get('/scorecard/reviews', hrAdminOnly, scorecard.reviews);
router.post('/scorecard/reviews', hrAdminOnly, scorecard.addReview);
router.get('/scorecard/appraisal', hrAdminOnly, scorecard.appraisal);
router.get('/activity', hrAdminOnly, activity.list);

module.exports = router;
