// Daily Work & Reports (mounted at /api/daily). A separate system: its code is in this folder only.
const express = require('express');
const { protect } = require('../middleware/auth');
const c = require('./controller');
const t = require('./tasks');
const f = require('./flags');
const { proofFiles } = require('./upload');

const router = express.Router();
router.use(protect);
const only = (allowed, message) => (req, res, next) => (allowed(req.user) ? next() : res.status(403).json({ success: false, message }));
const bossOnly = only(c.isBoss, 'Only the Admin or the Manager can do this.');
const readers = only(c.canRead, 'Only the Admin, the Doctor or the Manager can open this.');
const seniors = only(c.isSenior, 'Only the Admin or the Doctor can open the overview.');

// Staff: my day
router.get('/my', c.myDay);
router.get('/my/todo', c.myTodo);
router.put('/my/entries/:itemId', c.saveEntry);
router.post('/my/work', proofFiles, c.addWork);
router.patch('/my/work/:id', proofFiles, c.changeWork);
router.post('/my/eod', c.sendEod);
router.get('/reports/:id', c.getReport);

// Tasks given by the Admin, the Manager or the Doctor (each request checks who may do it)
router.get('/tasks/mine', t.mine);
router.get('/tasks', t.list);
router.post('/tasks', t.give);
router.post('/tasks/own', t.addOwn);
router.post('/tasks/:id/:step', proofFiles, t.step);

// Green and Red Flags (each request checks who may do it)
router.get('/flags', f.list);
router.post('/flags', proofFiles, f.give);
router.post('/flags/:id/:step', proofFiles, f.step);

// Everyone's day, and the checks
router.get('/team', readers, c.team);
router.get('/sheet', readers, c.teamSheet);
router.get('/person/:id', readers, c.personDay);
router.get('/person/:id/saves', readers, c.personSaves);
router.post('/person/:id/leave', bossOnly, c.setLeave);
router.post('/reports/:id/review', bossOnly, c.review);
router.post('/reports/:id/marks', bossOnly, c.mark);
router.get('/overview', seniors, c.overview);

// Setup
router.get('/setup', bossOnly, c.getSetup);
router.put('/setup/settings', bossOnly, c.saveSettings);
router.post('/setup/items', bossOnly, c.addItem);
router.patch('/setup/items/:id', bossOnly, c.updateItem);

module.exports = router;
