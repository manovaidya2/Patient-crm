const express = require('express');
const { protect, authorize } = require('../../middleware/auth');
const { ROLES } = require('../../constants/roles');
const controller = require('./controller');

// The Sales Appointment Sheet. Its address stays /api/sales-sheet (as before Sales became its own system, so open pages
// keep working); Reception's Appointment Management and the appointment form are mounted at the same address from
// src/routes/appointmentManagementRoutes.js.
// Who works in the sheet: the Sales team on the rows it added; Reception and the Admin (the Manager as the Admin) for
// the confirmation calls, reschedules and corrections. Each route names who may use it.
const router = express.Router();
// On every route (not router.use), so a request for Reception's part passes through without being checked twice.
const sheet = [protect, authorize(ROLES.ADMIN, ROLES.SALES_TEAM, ROLES.RECEPTIONIST)];

router.get('/columns', sheet, controller.listColumns);
router.post('/columns', sheet, authorize(ROLES.ADMIN), controller.createColumn);
router.patch('/columns/:id', sheet, authorize(ROLES.ADMIN), controller.updateColumn);
router.delete('/columns/:id', sheet, authorize(ROLES.ADMIN), controller.deleteColumn);
router.get('/appointments', sheet, controller.listAppointments);
router.post('/appointments', sheet, controller.createAppointment);
router.post('/appointments/:id/accept', sheet, authorize(ROLES.ADMIN, ROLES.SALES_TEAM), controller.acceptAppointment);
router.post('/appointments/:id/reschedule', sheet, authorize(ROLES.ADMIN, ROLES.SALES_TEAM, ROLES.RECEPTIONIST), controller.rescheduleAppointment);
router.post('/appointments/:id/not-coming', sheet, authorize(ROLES.ADMIN, ROLES.SALES_TEAM, ROLES.RECEPTIONIST), controller.markNotComing);
// Clearing a "not coming" mark is an undo, not a delete, so the Manager may do it too. This route has its own check,
// which names the Manager: the sheet's check above stops every DELETE of a Manager (they never delete a row).
router.delete('/appointments/:id/not-coming', protect, authorize(ROLES.ADMIN, ROLES.MANAGER, ROLES.SALES_TEAM, ROLES.RECEPTIONIST), controller.clearNotComing);
// Reception's confirmation calls on a Sales row, and the Sales person's own calls.
router.post('/appointments/:id/calls', sheet, authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), controller.logCall);
router.patch('/appointments/:id/calls/:callId', sheet, authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), controller.editCall);
router.get('/appointments/:id/calls', sheet, authorize(ROLES.ADMIN, ROLES.RECEPTIONIST, ROLES.SALES_TEAM), controller.listCalls);
router.post('/appointments/:id/sales-calls', sheet, authorize(ROLES.ADMIN, ROLES.SALES_TEAM), controller.logSalesCall);
router.get('/appointments/:id/sales-calls', sheet, authorize(ROLES.ADMIN, ROLES.SALES_TEAM, ROLES.RECEPTIONIST), controller.listSalesCalls);
router.patch('/appointments/:id/call-status', sheet, authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), controller.updateCallStatus);
router.patch('/appointments/:id', sheet, controller.updateAppointment);
router.delete('/appointments/:id', sheet, authorize(ROLES.ADMIN, ROLES.RECEPTIONIST), controller.deleteAppointment);

module.exports = router;
