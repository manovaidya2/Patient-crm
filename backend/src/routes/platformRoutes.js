const express = require('express');
const { protect } = require('../middleware/auth');
const { requireSuperAdmin } = require('../middleware/superAdmin');
const { marketingSession } = require('../controllers/marketingSession');
const { listSystems, createSystem, updateSystem, reorderSystems, deleteSystem } = require('../controllers/platformController');

// Super Admin only: the business systems (tabs on top of the sidebar).
const router = express.Router();
router.use(protect, requireSuperAdmin);

router.post('/marketing-session', marketingSession);
router.get('/systems', listSystems);
router.post('/systems', createSystem);
router.put('/systems/order', reorderSystems);
router.patch('/systems/:id', updateSystem);
router.delete('/systems/:id', deleteSystem);

module.exports = router;
