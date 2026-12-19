const express = require('express');
const { protect } = require('../middleware/auth');
const { salesAccess, salesOwnerOnly } = require('./middleware/salesAccess');
const { me, overview } = require('./controllers/homeController');
const { listTeam, createLogin, updateLogin } = require('./controllers/teamController');

// /api/sales - the Sales business system. Open to the Super Admin (who owns every system) and the Sales team.
// The Sales Appointment Sheet has its own routes (./sheet/routes.js) at /api/sales-sheet, the address it always had;
// Reception and the Admin work in the sheet too.
const router = express.Router();
router.use(protect, salesAccess);

router.get('/me', me);
router.get('/overview', overview);

// The Sales system's logins (Team & Access): the Super Admin only.
router.get('/team', salesOwnerOnly, listTeam);
router.post('/team', salesOwnerOnly, createLogin);
router.patch('/team/:id', salesOwnerOnly, updateLogin);

module.exports = router;
