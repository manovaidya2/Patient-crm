const express = require('express');
const { createUser, getUsers, updateUser, deleteUser, getUserLinks, getAssistantDoctors, getPsychologists, getPostCounselors } = require('../controllers/userController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

// Used to populate the "Assigned Doctor" dropdown — not full Team Members access
// Active PCCs only (an inactive account is never offered). The Doctor changes a patient's PCC too (ASSIGN_DOCTOR_ROLES),
// and a PCC gives a patient to another PCC (PATIENT_PCC_CHANGE_ROLES, 2026-12-17).
router.get('/assistant-doctors', authorize('admin', 'manager', 'doctor', 'post_counselor', 'in_transit', 'assistant_doctor'), getAssistantDoctors);
router.get('/psychologists', authorize('admin', 'manager', 'post_counselor', 'in_transit'), getPsychologists);
router.get('/post-counselors', authorize('admin', 'manager', 'post_counselor'), getPostCounselors);

// Everything else stays admin-only
router.use(authorize('admin'));
router.route('/').post(createUser).get(getUsers);
router.get('/:id/links', getUserLinks);
router.route('/:id').patch(updateUser).delete(deleteUser);

module.exports = router;
