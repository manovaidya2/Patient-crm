const express = require('express');
const { hrAdminOnly } = require('../../middleware/hrAccess');
const A = require('./controllers/attendanceController');
const P = require('./controllers/payrollController');
const N = require('./controllers/networkController');
const C = require('./changeLog');

// /api/hr/attendance - Attendance & Leave and Payroll & Incentives. Behind protect + hrAccess (routes.js of HR).
// Everyone in HR marks attendance, decides leave and prepares payroll; approving and reopening payroll is the
// HR Admin's and the Super Admin's.
const router = express.Router();

router.get('/day', A.getDay);
router.post('/day/mark-present', A.markAllPresent);
// Every save by hand is recorded for the Super Admin (changeLog.js).
router.put('/day/:personId', C.recordDaySave(A.markDay));
router.get('/changes', C.listChanges);
router.get('/month', A.getMonth);
router.get('/hours', A.getHours);

router.get('/leaves', A.listLeaves);
router.post('/leaves', A.createLeave);
router.post('/leaves/:id/approve', A.approveLeave);
router.post('/leaves/:id/reject', A.rejectLeave);
router.post('/leaves/:id/cancel', A.cancelLeave);
router.get('/balances', A.getBalances);
router.get('/leaves/:id/form', A.leaveForm);
router.get('/leave-blocks', A.leaveBlocks);
router.post('/leave-blocks/:profileId/unblock', A.unblockLeave);
router.post('/leave-blocks/:profileId/block', A.reblockLeave);

// Work-from-home days (asked 2026-12-17). The office networks are the Super Admin's: /api/hr/networks (routes.js of HR).
router.get('/wfh', N.listWfh);
router.post('/wfh', N.addWfh);
router.delete('/wfh/:id', N.removeWfh);

router.get('/payroll/:month', P.getPayroll);
router.put('/payroll/:month/adjust/:personId', P.adjustLine);
router.post('/payroll/:month/status', P.setStatus);
router.post('/payroll/:month/approve', hrAdminOnly, P.approveRun);
router.post('/payroll/:month/reject', hrAdminOnly, P.rejectRun);

router.get('/incentives', P.getIncentives);
router.post('/incentives/rules', P.createRule);
router.patch('/incentives/rules/:id', P.updateRule);
router.post('/incentives/entries', P.createEntry);
router.patch('/incentives/entries/:id', P.updateEntry);

router.get('/advances', P.listAdvances);
router.post('/advances', P.createAdvance);
router.patch('/advances/:id', P.updateAdvance);

module.exports = router;
