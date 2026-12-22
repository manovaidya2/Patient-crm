// Performance (KRA & KPI), mounted at /api/performance. A layer over every business system (Operation, Sales, HR), so
// the logins of each system reach it (constants/platform.js). Its code is in this folder only; each request checks who
// may do it.
const express = require('express');
const { protect } = require('../middleware/auth');
const c = require('./controller');

const router = express.Router();
router.use(protect);

router.get('/me', c.me);
router.get('/my', c.my);
const readers = (req, res, next) => (c.canReadAll(req.user) ? next() : res.status(403).json({ success: false, message: 'Only the Admin, the Manager, HR or the Doctor can open the team\'s scorecards.' }));
router.get('/team', readers, c.team);
router.get('/reports', readers, c.reports);
router.post('/reports/:month/open', readers, c.openReport);
router.get('/person/:id', c.person);
router.post('/person/:id/count', c.countAgain);
router.put('/manual', c.saveManual);

router.get('/cards', c.cards);
router.put('/cards/:role', c.saveCard);
router.post('/cards/:role/reset', c.resetCard);

module.exports = router;
