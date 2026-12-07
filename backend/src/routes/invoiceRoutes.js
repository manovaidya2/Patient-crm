const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const { ROLES } = require('../constants/roles');
const { findPatients, getPatientConsultationPayments, listInvoices, createInvoice, updateInvoice, deleteInvoice, getPdf, getSettings, updateSettings } = require('../controllers/invoiceController');

// Who works with the bills. The Manager is named in each list: the Manager makes, corrects and deletes every invoice
// like the Admin (asked 2026-12-07), and a DELETE is open to the Manager only where the route names the Manager.
const INVOICE_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.RECEPTIONIST];
const INVOICE_EDIT_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.POST_COUNSELOR];
const INVOICE_DELETE_ROLES = [ROLES.ADMIN, ROLES.MANAGER];

const router = express.Router();
router.use(protect, authorize(...INVOICE_ROLES));
router.get('/patients', findPatients);
router.get('/patients/:id/consultation-payments', getPatientConsultationPayments);
router.get('/settings', getSettings);
router.put('/settings', authorize(ROLES.ADMIN), updateSettings);
router.get('/', listInvoices);
router.post('/', createInvoice);
router.put('/:id', authorize(...INVOICE_EDIT_ROLES), updateInvoice);
router.delete('/:id', authorize(...INVOICE_DELETE_ROLES), deleteInvoice);
router.get('/:id/revisions/:revision/pdf', getPdf);
router.get('/:id/pdf', getPdf);
module.exports = router;
module.exports.INVOICE_ROLES = INVOICE_ROLES;
module.exports.INVOICE_EDIT_ROLES = INVOICE_EDIT_ROLES;
module.exports.INVOICE_DELETE_ROLES = INVOICE_DELETE_ROLES;
