const express = require('express');
const { protect } = require('../middleware/auth');
const { hrAccess, hrAdminOnly } = require('./middleware/hrAccess');
const { me, overview, listEmployees, getEmployee, createEmployee, updateEmployee } = require('./controllers/employeeController');
const { listTeam, createLogin, updateLogin } = require('./controllers/teamController');
const { getSettings, saveSettings } = require('./controllers/settingsController');
const shared = require('./controllers/sharedController');
const core = require('./controllers/coreController');

// /api/hr - the HR business system. Open to the Super Admin (who owns every system) and the HR team (HR Admin, HR);
// never to the Operation Admin or staff. The Admin panel's routes are for the HR Admin and the Super Admin only.
const router = express.Router();
// Every staff member's own Start / End of the day (any logged-in login of a connected system; not the HR pages).
router.use('/self', protect, require('./modules/attendance/selfRoutes'));
// The office networks for Start day / End day: the Super Admin's setting (asked 2026-12-17: "wifi ka system super
// admin k setting m rhe"), reached from Super Admin settings even while the HR system is switched off.
const networks = require('./modules/attendance/controllers/networkController');
const { requireSuperAdmin } = require('../middleware/superAdmin');
router.get('/networks', protect, requireSuperAdmin, networks.getNetworks);
router.post('/networks', protect, requireSuperAdmin, networks.addNetwork);
router.post('/networks/switch', protect, requireSuperAdmin, networks.switchNetworks);
router.delete('/networks/:key', protect, requireSuperAdmin, networks.removeNetwork);
// Login requests are answered where a system's logins are made, so Operation's Admin reaches them too (each route
// checks who may make which login).
const loginRequests = require('./controllers/loginRequestController');
router.get('/login-requests', protect, loginRequests.listRequests);
router.post('/login-requests/:id/create', protect, loginRequests.createLogin);
router.post('/login-requests/:id/dismiss', protect, loginRequests.dismissRequest);
router.use(protect, hrAccess);

router.get('/me', me);
router.get('/overview', overview);
router.get('/journey/:kind', shared.journey);
router.get('/approvals', shared.approvals);
router.get('/inbox', shared.inbox);
router.get('/nav-counts', shared.navCounts);
router.get('/my-requests', shared.myRequests);
router.get('/dashboard', core.dashboard);
router.get('/control-room', hrAdminOnly, core.controlRoom);
router.get('/reports', hrAdminOnly, core.reports);
router.get('/documents', core.documentsMatrix);
// The HR Admin's own pages (Admin panel).
const admin = require('./controllers/adminController');
router.get('/admin/approvals', hrAdminOnly, admin.approvals);
router.get('/admin/team-work', hrAdminOnly, admin.teamWork);
router.get('/admin/hiring', hrAdminOnly, admin.hiring);
// Deleting records (HR Admin / Super Admin): a copy is kept and can be put back.
const deleter = require('./controllers/deleteController');
router.get('/admin/records/:kind/:id/check', hrAdminOnly, deleter.checkRecord);
router.delete('/admin/records/:kind/:id', hrAdminOnly, deleter.deleteRecord);
router.get('/admin/deleted', hrAdminOnly, deleter.listDeleted);
router.post('/admin/deleted/:id/restore', hrAdminOnly, deleter.restoreRecord);

// Employees: the logins of every connected system (fetched live) + staff without a login.
router.route('/employees').get(listEmployees).post(createEmployee);
router.route('/employees/:id').get(getEmployee).patch(updateEmployee);
router.get('/employees/:id/360', core.employee360);
// Exceptions: hired but did not join, rehire after leaving, never hire again.
const life = require('./controllers/lifecycleController');
router.post('/employees/:id/did-not-join', life.didNotJoin);
router.post('/employees/:id/rehire', hrAdminOnly, life.rehire);
router.post('/employees/:id/do-not-rehire', hrAdminOnly, life.setDoNotRehire);
router.patch('/employees/:id/documents', core.setDocument);
router.post('/employees/:id/documents/file', core.uploadDocument);
router.get('/employees/:id/documents/file', core.downloadDocument);

// Office rules: everyone in HR reads them; the HR Admin and the Super Admin change them.
router.get('/settings', getSettings);
router.put('/settings', hrAdminOnly, saveSettings);

// The HR system's own logins (Roles & Access, Admin panel).
router.get('/team', hrAdminOnly, listTeam);
router.post('/team', hrAdminOnly, createLogin);
router.patch('/team/:id', hrAdminOnly, updateLogin);
router.post('/team/:id/convert', hrAdminOnly, require('./controllers/teamController').convertOldLogin);

// The modules (each in modules/<name>).
router.use('/intake', require('./modules/intake/routes')); // Manpower & JDs, Job Posts, Candidates
router.use('/interviews', require('./modules/interviews/routes')); // Interviews, Final Round & Offers
router.use('/joining', require('./modules/joining/routes')); // Onboarding & TRP, Training, Performance & Growth
router.use('/attendance', require('./modules/attendance/routes')); // Attendance & Leave, Payroll & Incentives
router.use('/policy', require('./modules/policy/routes')); // Letters, Policies, Exit, Grievances, Culture
router.use('/ops', require('./modules/ops/routes')); // My Day, Floor Rounds, Task Verification, HR Scorecard, Activity Log

module.exports = router;
