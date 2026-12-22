// What the two appointment sheets share: the Sales Appointment Sheet (src/sales/sheet, the Sales system) and
// Reception's Appointment Management (controllers/appointmentManagementController.js). Field types and their values,
// the fee and payment checks, the appointment code, the row history, call corrections and the live updates.
// Each sheet keeps its own rules in its own files.
const SalesSheetAudit = require('../models/SalesSheetAudit');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES, isAdminLike } = require('../constants/roles');
const { dateRoom } = require('../realtime/salesSheetSocket');
const { isFixedSalesColumn, isFixedReceptionColumn, fixedMessage, showWhenOf } = require('./fixedColumns');

const fieldsAreFixed = (res) => res.status(403).json({ success: false, message: fixedMessage });

const emitColumnsChanged = (req) => req.app.get('io')?.to('sales-sheet').emit('sales-sheet:columns-changed');
const emitDateChanged = (req, date) => req.app.get('io')?.to(dateRoom(date)).emit('sales-sheet:date-changed', { date });

const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
const consultationFee = (raw) => {
  if (raw === '' || raw === null || raw === undefined) return null;
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0 || amount > 100000000 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
    const error = new Error('Enter a valid consultation fee');
    error.statusCode = 400;
    throw error;
  }
  return amount;
};
const advancePayment = (raw, fee) => {
  const split = raw?.paymentMode === 'split' ? require('./splitPayment').resolveSplit(raw.splits) : null;
  if (!split && !raw?.amount && raw?.amount !== 0) return null;
  const amount = split ? split.amount : Number(raw.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
    const error = new Error('Enter a valid advance amount'); error.statusCode = 400; throw error;
  }
  if (fee === null) { const error = new Error('Set the total consultation fee before adding an advance'); error.statusCode = 400; throw error; }
  if (amount > fee) { const error = new Error('Advance cannot be greater than the total consultation fee'); error.statusCode = 400; throw error; }
  if (!validDate(raw.date)) { const error = new Error('Enter a valid payment date'); error.statusCode = 400; throw error; }
  const paymentMode = split ? 'split' : raw.paymentMode === 'online' ? 'online' : 'cash';
  const reference = String(split ? split.utr : raw.reference || '').trim().slice(0, 200);
  const cashReceivedByName = String(split ? split.receivedBy : raw.cashReceivedByName || '').trim().slice(0, 200);
  const files = Array.isArray(raw.files) ? raw.files.filter((file) => /^\/uploads\/[a-zA-Z0-9/_\-.]+$/.test(String(file?.url || ''))).slice(0, 5).map((file) => ({ url: String(file.url), fileName: String(file.fileName || 'Payment proof').slice(0, 255) })) : [];
  if (paymentMode === 'online' && (!reference || !files.length)) { const error = new Error('Online payment needs UTR/reference and a payment proof'); error.statusCode = 400; throw error; }
  if (split?.needsProof && !files.length) { const error = new Error('Attach the payment proof of the online part'); error.statusCode = 400; throw error; }
  if (paymentMode === 'cash' && !cashReceivedByName) { const error = new Error('Enter who received the cash payment'); error.statusCode = 400; throw error; }
  return { amount, date: new Date(`${raw.date}T12:00:00.000Z`), paymentMode, bank: paymentMode !== 'cash' ? String(raw.bank || '') : '', reference, cashReceivedByName, splits: split ? split.splits : [], files, notes: String(raw.notes || '').trim().slice(0, 2000) };
};
const OPTION_TYPES = ['select', 'multi_select'];
const COLUMN_TYPES = ['text', 'number', 'phone', 'date', 'time', ...OPTION_TYPES, 'textarea', 'checkbox', 'file'];
const normalizeOptions = (rawOptions, type) => {
  if (!OPTION_TYPES.includes(type)) return [];
  if (!Array.isArray(rawOptions)) {
    const error = new Error('Options must be a list');
    error.statusCode = 400;
    throw error;
  }
  const options = [...new Set(rawOptions.map((option) => String(option).trim()).filter(Boolean))];
  if (type === 'multi_select' && (!options.length || options.some((option) => option.includes(',')))) {
    const error = new Error('Multiple choice needs options without commas');
    error.statusCode = 400;
    throw error;
  }
  return options;
};
const cleanColumnValue = (column, rawValue) => {
  const value = String(rawValue ?? '').trim();
  if (column.type === 'checkbox') return [true, 'true', '\u2611'].includes(rawValue) ? 'true' : '';
  if (column.type !== 'multi_select' || !value) return value;
  const selected = value.split(',').map((option) => option.trim()).filter(Boolean);
  const allowed = column.options || [];
  if (selected.some((option) => !allowed.includes(option))) {
    const error = new Error(`${column.label} has an invalid choice`);
    error.statusCode = 400;
    throw error;
  }
  return allowed.filter((option) => selected.includes(option)).join(', ');
};
const createAppointmentCode = () => {
  const timestamp = Date.now().toString(36).toUpperCase();
  const suffix = Math.random().toString(36).slice(2, 4).toUpperCase();
  return `APT-${timestamp}-${suffix}`;
};
const recordAudit = async (req, { sheet, rowId, appointmentCode, action, details = '' }) => {
  try {
    await SalesSheetAudit.create({ sheet, rowId, appointmentCode: appointmentCode || '', action, details, changedBy: req.user._id, changedByName: req.user.name });
  } catch (error) {
    console.error('Sales sheet audit could not be saved:', error.message);
  }
};
const serializeColumn = (column) => ({
  id: String(column._id), label: column.label, type: column.type, options: column.options || [],
  required: Boolean(column.required), order: column.order, section: column.section || '',
  fixed: isFixedSalesColumn(column._id) || isFixedReceptionColumn(column._id),
  showWhen: showWhenOf(column._id),
  highlightValue: column.highlightValue || (column.type === 'select' && column.label?.trim().toLowerCase() === 'package status' ? 'Package Purchased' : ''),
});

// The form section of a column, as the appointment form groups it (frontend utils/appointmentSections.js).
const CONFIRMATION_LABEL = /\b(call|calling|confirmation|confirmed|location sent|reports available|appointment time told)\b/i;
const PAYMENT_LABEL = /\b(consultation (amount|fee)|advance (consultation|payment|fee)|payment screenshot|fee due|fee verified)\b/i;
const columnSection = (column) => column.section || (PAYMENT_LABEL.test(column.label || '') ? 'payments' : CONFIRMATION_LABEL.test(column.label || '') ? 'confirmation' : 'details');

// A logged call's outcome / notes, corrected by the person who logged it (or the admin). The latest call also keeps the
// row's current call status and last notes in step.
const canEditCall = (call, user) => isAdminLike(user) || String(call.calledBy) === String(user._id);
const editCallOn = (Model, sheet, extraFilter = {}) => asyncHandler(async (req, res) => {
  if (![ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST].includes(req.user.role)) return res.status(403).json({ success: false, message: 'Only Admin and Receptionist can edit calls' });
  const status = req.body?.status;
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
  if (!['connected', 'no_answer', 'follow_up'].includes(status)) return res.status(400).json({ success: false, message: 'Select the call outcome' });
  if (!notes || notes.length > 2000) return res.status(400).json({ success: false, message: 'Enter call details (up to 2000 characters)' });
  const row = await Model.findOne({ _id: req.params.id, ...extraFilter });
  if (!row) return res.status(404).json({ success: false, message: 'Appointment not found' });
  const call = (row.callHistory || []).id(req.params.callId);
  if (!call) return res.status(404).json({ success: false, message: 'Call not found' });
  if (!canEditCall(call, req.user)) return res.status(403).json({ success: false, message: 'Only the person who logged this call can edit it' });
  const before = `${call.status.replace('_', ' ')} | ${call.notes}`;
  call.status = status; call.notes = notes; call.editedAt = new Date(); call.editedByName = req.user.name;
  const last = row.callHistory[row.callHistory.length - 1];
  if (String(last._id) === String(call._id)) { row.callStatus = status; row.lastCallNotes = notes; }
  await row.save();
  await recordAudit(req, { sheet, rowId: row._id, appointmentCode: row.appointmentCode, action: 'Call edited', details: `${before} -> ${status.replace('_', ' ')} | ${notes}` });
  emitDateChanged(req, row.appointmentDate);
  res.json({ success: true });
});

module.exports = { fieldsAreFixed, emitColumnsChanged, emitDateChanged, validDate, consultationFee, advancePayment, OPTION_TYPES, COLUMN_TYPES, normalizeOptions, cleanColumnValue, createAppointmentCode, recordAudit, serializeColumn, columnSection, canEditCall, editCallOn };
