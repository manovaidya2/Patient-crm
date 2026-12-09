const express = require('express');
const { protect } = require('../middleware/auth');
const { hrAccess, hrAdminOnly } = require('./middleware/hrAccess');
const { me, overview, listEmployees, getEmployee, createEmployee, updateEmployee } = require('./controllers/employeeController');
const { listTeam, createLogin, updateLogin } = require('./controllers/teamController');
const { getSettings, saveSettings } = require('./controllers/settingsController');

// /api/hr - the HR business system. Open to the Super Admin (who owns every system) and the HR team (HR Admin, HR);
// never to the Operation Admin or staff. Nothing here deletes a record.
const router = express.Router();
router.use(protect, hrAccess);

router.get('/me', me);
router.get('/overview', overview);

// Employees: the logins of every connected system (fetched live) + staff without a login.
router.route('/employees').get(listEmployees).post(createEmployee);
router.route('/employees/:id').get(getEmployee).patch(updateEmployee);

// Office rules (timing, weekly off, probation, departments, holidays).
router.get('/settings', getSettings);
router.put('/settings', hrAdminOnly, saveSettings);

// The HR system's own logins.
router.get('/team', listTeam);
router.post('/team', hrAdminOnly, createLogin);
router.patch('/team/:id', hrAdminOnly, updateLogin);

module.exports = router;
