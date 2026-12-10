const express = require('express');

// /api/hr/ops - built by the ops module. Every route here is already behind protect + hrAccess (req.hr.level);
// use hrAdminOnly (../../middleware/hrAccess) on what only the HR Admin and the Super Admin may do.
const router = express.Router();

module.exports = router;
