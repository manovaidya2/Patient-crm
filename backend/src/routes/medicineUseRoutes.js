const express = require('express');
const { USE_ROLES, getSheet, getHistory, verifyDay, reverifyDay } = require('../controllers/medicineUseController');
const { protect, authorize } = require('../middleware/auth');

// The Medicine Use sheet (daily / weekly / monthly) and its daily checks.
const router = express.Router();
router.use(protect, authorize(...USE_ROLES));
router.get('/', getSheet);
router.get('/history', getHistory);
router.post('/:day/verify', verifyDay);
router.post('/:day/reverify', reverifyDay);

module.exports = router;
