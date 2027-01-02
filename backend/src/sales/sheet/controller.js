// The Sales Appointment Sheet's requests (/api/sales-sheet/columns and /appointments...). Routes: ./routes.js.
// Rows and fields: ./service.js. Operation is reached only through ../connectors/operation.js.
const SalesSheetColumn = require('./models/SalesSheetColumn');
const SalesAppointment = require('./models/SalesAppointment');
const { asyncHandler } = require('../../middleware/errorHandler');
const { ROLES, isAdminLike } = require('../../constants/roles');
const { fieldsAreFixed, emitDateChanged, validDate, consultationFee, advancePayment, createAppointmentCode, recordAudit, serializeColumn, canEditCall, editCallOn, addToAppointmentManagement, receiptsOfAccounts, recordAdvance, activeBank } = require('../connectors/operation');
const { migrateLegacyFiles, serializeRow, cleanValues, moveSalesAppointment } = require('./service');

const listColumns = asyncHandler(async (req, res) => {
  const columns = await SalesSheetColumn.find({ isActive: true }).sort({ order: 1, createdAt: 1 }).lean();
  res.json({ success: true, columns: columns.map(serializeColumn) });
});

// The Sales fields are fixed in code (utils/fixedColumns.js), so they are not added, changed or removed here.
const createColumn = asyncHandler(async (req, res) => fieldsAreFixed(res));
const updateColumn = asyncHandler(async (req, res) => fieldsAreFixed(res));
const deleteColumn = asyncHandler(async (req, res) => fieldsAreFixed(res));
const listAppointments = asyncHandler(async (req, res) => {
  if (req.query.date && !validDate(req.query.date)) return res.status(400).json({ success: false, message: 'Valid date is required' });
  const rows = await SalesAppointment.find(req.query.date ? { appointmentDate: req.query.date } : {}).select('-callHistory -salesCallHistory').sort({ createdAt: 1 });
  const columns = await SalesSheetColumn.find({ isActive: true }).select('_id type').lean();
  await Promise.all(rows.map((row) => migrateLegacyFiles(row, columns)));
  const accountIds = [...new Set(rows.map((row) => String(row.consultationAccount || row._id)))];
  const [accounts, receipts] = accountIds.length ? await Promise.all([
    SalesAppointment.find({ _id: { $in: accountIds } }).select('_id consultationFee').lean(),
    receiptsOfAccounts(accountIds),
  ]) : [[], []];
  const feeByAccount = new Map(accounts.map((account) => [String(account._id), account.consultationFee]));
  const paymentByAccount = new Map();
  receipts.forEach((receipt) => {
    const key = String(receipt.salesAppointment);
    const summary = paymentByAccount.get(key) || { received: 0, verified: 0, pending: 0, receiptCount: 0, verifiedCount: 0 };
    summary.received += receipt.amount;
    summary.receiptCount += 1;
    if (receipt.status === 'approved') { summary.verified += receipt.amount; summary.verifiedCount += 1; }
    else if (receipt.status === 'pending') summary.pending += receipt.amount;
    paymentByAccount.set(key, summary);
  });
  res.json({ success: true, appointments: rows.map((row) => {
    const accountId = String(row.consultationAccount || row._id);
    return { ...serializeRow(row, req.user), consultationFee: feeByAccount.get(accountId) ?? row.consultationFee ?? null,
      consultationPayments: paymentByAccount.get(accountId) || { received: 0, verified: 0, pending: 0, receiptCount: 0, verifiedCount: 0 } };
  }) });
});

const acceptAppointment = asyncHandler(async (req, res) => {
  const row = await SalesAppointment.findById(req.params.id);
  if (!row) return res.status(404).json({ success: false, message: 'Appointment not found' });
  if (req.user.role === ROLES.SALES_TEAM && String(row.createdBy) !== String(req.user._id)) return res.status(403).json({ success: false, message: 'You can only confirm your own appointments' });
  if (row.status !== 'active') return res.status(400).json({ success: false, message: 'Only active appointments can be confirmed' });
  if (!row.acceptedAt) {
    row.acceptedAt = new Date();
    row.acceptedBy = req.user._id;
    row.acceptedByName = req.user.name;
    await row.save();
    await recordAudit(req, { sheet: 'sales', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Appointment confirmed', details: 'Confirmed by sales into Appointment Management' });
    const managementRow = await addToAppointmentManagement(row, req.user);
    await recordAudit(req, { sheet: 'management', rowId: managementRow._id, appointmentCode: row.appointmentCode, action: 'Appointment accepted', details: 'Sales appointment added to Appointment Management' });
    emitDateChanged(req, row.appointmentDate);
  }
  res.json({ success: true, appointment: serializeRow(row, req.user) });
});

const rescheduleAppointment = asyncHandler(async (req, res) => {
  const nextDate = String(req.body.appointmentDate || '');
  if (!validDate(nextDate)) return res.status(400).json({ success: false, message: 'Valid reschedule date is required' });
  const row = await SalesAppointment.findById(req.params.id);
  if (!row) return res.status(404).json({ success: false, message: 'Appointment not found' });
  if (row.status !== 'active') return res.status(400).json({ success: false, message: 'Only active appointments can be rescheduled' });
  if (row.acceptedAt && req.user.role === ROLES.SALES_TEAM) return res.status(403).json({ success: false, message: 'Accepted appointments cannot be rescheduled by Sales Team' });
  const allowed = [ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST].includes(req.user.role) || (req.user.role === ROLES.SALES_TEAM && String(row.createdBy) === String(req.user._id));
  if (!allowed) return res.status(403).json({ success: false, message: 'You cannot reschedule this appointment' });
  if (nextDate === row.appointmentDate) return res.status(400).json({ success: false, message: 'Choose a different appointment date' });

  const note = String(req.body.note || '').trim().slice(0, 1000);
  const replacement = await moveSalesAppointment(req, row, nextDate, note);
  emitDateChanged(req, row.appointmentDate);
  emitDateChanged(req, nextDate);
  res.status(201).json({ success: true, appointment: serializeRow(replacement, req.user) });
});

const markNotComing = asyncHandler(async (req, res) => {
  const reason = String(req.body.reason || '').trim();
  if (!reason) return res.status(400).json({ success: false, message: 'Not coming reason is required' });
  if (reason.length > 2000) return res.status(400).json({ success: false, message: 'Reason is too long' });
  const filter = { _id: req.params.id, status: { $in: ['active', 'not_coming'] }, acceptedAt: null };
  if (req.user.role === ROLES.SALES_TEAM) filter.createdBy = req.user._id;
  const row = await SalesAppointment.findOneAndUpdate(filter, { $set: { status: 'not_coming', notComingReason: reason, notComingAt: new Date(), notComingByName: req.user.name, updatedByName: req.user.name, lastEditedAt: new Date() } }, { new: true });
  if (!row) return res.status(409).json({ success: false, message: 'Appointment is unavailable or you cannot update it' });
  await recordAudit(req, { sheet: 'sales', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Marked not coming', details: reason });
  emitDateChanged(req, row.appointmentDate);
  res.json({ success: true, appointment: serializeRow(row, req.user) });
});

const clearNotComing = asyncHandler(async (req, res) => {
  const filter = { _id: req.params.id, status: 'not_coming', acceptedAt: null };
  if (req.user.role === ROLES.SALES_TEAM) filter.createdBy = req.user._id;
  const row = await SalesAppointment.findOneAndUpdate(filter, { $set: { status: 'active', notComingReason: '', notComingAt: null, notComingByName: '', updatedByName: req.user.name, lastEditedAt: new Date() } }, { new: true });
  if (!row) return res.status(409).json({ success: false, message: 'Appointment is unavailable or you cannot update it' });
  await recordAudit(req, { sheet: 'sales', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Not coming cleared' });
  emitDateChanged(req, row.appointmentDate);
  res.json({ success: true, appointment: serializeRow(row, req.user) });
});

const logCall = asyncHandler(async (req, res) => {
  if (![ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST].includes(req.user.role)) return res.status(403).json({ success: false, message: 'Only Admin and Receptionist can record calls' });
  const status = req.body?.status;
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
  if (!['connected', 'no_answer', 'follow_up'].includes(status)) return res.status(400).json({ success: false, message: 'Select the call outcome' });
  if (!notes || notes.length > 2000) return res.status(400).json({ success: false, message: 'Enter call details (up to 2000 characters)' });
  const calledAt = new Date();
  const row = await SalesAppointment.findOneAndUpdate({ _id: req.params.id, status: 'active' }, {
    $inc: { numberOfCalls: 1 },
    $set: { lastCallAt: calledAt, callStatus: status, lastCallNotes: notes },
    $push: { callHistory: { status, notes, calledAt, calledBy: req.user._id, calledByName: req.user.name } },
  }, { new: true, runValidators: true });
  if (!row) return res.status(409).json({ success: false, message: 'Only active appointments can log calls' });
  await recordAudit(req, { sheet: 'sales', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Call logged', details: `Call ${row.numberOfCalls} | ${status.replace('_', ' ')} | ${notes}` });
  emitDateChanged(req, row.appointmentDate);
  res.json({ success: true, appointment: serializeRow(row, req.user) });
});

const editCall = editCallOn(SalesAppointment, 'sales');

const listCalls = asyncHandler(async (req, res) => {
  if (![ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST, ROLES.SALES_TEAM].includes(req.user.role)) return res.status(403).json({ success: false, message: 'Call history is not available' });
  const row = await SalesAppointment.findById(req.params.id).select('createdBy appointmentCode status numberOfCalls callStatus lastCallAt callHistory').lean();
  if (!row) return res.status(404).json({ success: false, message: 'Appointment not found' });
  if (req.user.role === ROLES.SALES_TEAM && String(row.createdBy) !== String(req.user._id)) return res.status(403).json({ success: false, message: 'This appointment belongs to another team member' });
  const calls = (row.callHistory || []).map((call, index) => ({
    id: String(call._id), number: Math.max(0, (row.numberOfCalls || 0) - (row.callHistory || []).length) + index + 1,
    status: call.status, notes: call.notes, calledAt: call.calledAt,
    calledBy: String(call.calledBy), calledByName: call.calledByName,
    editedAt: call.editedAt || null, editedByName: call.editedByName || '',
    canEdit: req.user.role !== ROLES.SALES_TEAM && canEditCall(call, req.user),
  })).reverse();
  res.json({ success: true, calls, numberOfCalls: row.numberOfCalls || 0,
    legacyCount: Math.max(0, (row.numberOfCalls || 0) - calls.length),
    callStatus: row.callStatus || 'pending', lastCallAt: row.lastCallAt || null,
    canLog: row.status === 'active' && [ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST].includes(req.user.role) });
});

const logSalesCall = asyncHandler(async (req, res) => {
  if (![ROLES.ADMIN, ROLES.MANAGER, ROLES.SALES_TEAM].includes(req.user.role)) return res.status(403).json({ success: false, message: 'Only Sales Team and Admin can record sales calls' });
  const status = req.body?.status;
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
  if (!['connected', 'no_answer', 'follow_up'].includes(status)) return res.status(400).json({ success: false, message: 'Select the call outcome' });
  if (!notes || notes.length > 2000) return res.status(400).json({ success: false, message: 'Enter call details (up to 2000 characters)' });
  const filter = { _id: req.params.id, status: 'active', acceptedAt: null };
  if (req.user.role === ROLES.SALES_TEAM) filter.createdBy = req.user._id;
  const calledAt = new Date();
  const row = await SalesAppointment.findOneAndUpdate(filter, {
    $inc: { salesNumberOfCalls: 1 },
    $set: { salesLastCallAt: calledAt, salesCallStatus: status, salesLastCallNotes: notes },
    $push: { salesCallHistory: { status, notes, calledAt, calledBy: req.user._id, calledByName: req.user.name } },
  }, { new: true, runValidators: true });
  if (!row) return res.status(409).json({ success: false, message: 'Only unaccepted active appointments can log sales calls' });
  await recordAudit(req, { sheet: 'sales', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Sales call logged', details: `Call ${row.salesNumberOfCalls} | ${status.replace('_', ' ')} | ${notes}` });
  emitDateChanged(req, row.appointmentDate);
  res.json({ success: true, appointment: serializeRow(row, req.user) });
});

const listSalesCalls = asyncHandler(async (req, res) => {
  const row = await SalesAppointment.findById(req.params.id).select('createdBy acceptedAt status salesNumberOfCalls salesCallStatus salesLastCallAt salesCallHistory').lean();
  if (!row) return res.status(404).json({ success: false, message: 'Appointment not found' });
  if (req.user.role === ROLES.SALES_TEAM && String(row.createdBy) !== String(req.user._id)) return res.status(403).json({ success: false, message: 'This appointment belongs to another team member' });
  const calls = (row.salesCallHistory || []).map((call, index) => ({
    id: String(call._id), number: Math.max(0, (row.salesNumberOfCalls || 0) - row.salesCallHistory.length) + index + 1,
    status: call.status, notes: call.notes, calledAt: call.calledAt,
    calledBy: String(call.calledBy), calledByName: call.calledByName,
  })).reverse();
  res.json({ success: true, calls, numberOfCalls: row.salesNumberOfCalls || 0,
    legacyCount: Math.max(0, (row.salesNumberOfCalls || 0) - calls.length),
    callStatus: row.salesCallStatus || 'pending', lastCallAt: row.salesLastCallAt || null,
    canLog: row.status === 'active' && !row.acceptedAt && (isAdminLike(req.user) || (req.user.role === ROLES.SALES_TEAM && String(row.createdBy) === String(req.user._id))) });
});

const updateCallStatus = asyncHandler(async (req, res) => {
  const status = String(req.body.status || '');
  if (!['pending', 'connected', 'no_answer', 'follow_up'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid call status' });
  const row = await SalesAppointment.findOneAndUpdate({ _id: req.params.id, status: 'active' }, { $set: { callStatus: status } }, { new: true });
  if (!row) return res.status(409).json({ success: false, message: 'Only active appointments can change call status' });
  await recordAudit(req, { sheet: 'sales', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Call status changed', details: status.replace('_', ' ') });
  emitDateChanged(req, row.appointmentDate);
  res.json({ success: true, appointment: serializeRow(row, req.user) });
});

const createAppointment = asyncHandler(async (req, res) => {
  if (!validDate(req.body.appointmentDate)) return res.status(400).json({ success: false, message: 'Valid appointment date is required' });
  const values = await cleanValues(req.body.values);
  const fee = consultationFee(req.body.consultationFee);
  const advance = advancePayment(req.body.advance, fee);
  let bank = null;
  if (advance?.bank) {
    if (!/^[a-f\d]{24}$/i.test(advance.bank)) return res.status(400).json({ success: false, message: 'Select a valid bank' });
    bank = await activeBank(advance.bank);
    if (!bank) return res.status(400).json({ success: false, message: 'Select an active bank' });
  }
  const row = await SalesAppointment.create({ appointmentCode: createAppointmentCode(), appointmentDate: req.body.appointmentDate, consultationFee: fee, values, createdBy: req.user._id, createdByName: req.user.name });
  try {
    if (advance) {
      const nameColumn = await SalesSheetColumn.findOne({ isActive: true, label: { $regex: /^(patient name|name)$/i } }).lean();
      const patientName = String(nameColumn ? values[String(nameColumn._id)] : '').trim() || `Appointment ${row.appointmentCode}`;
      await recordAdvance({ salesAppointment: row._id, collectionStage: 'advance', appointmentCode: row.appointmentCode, patientName, amount: advance.amount, date: advance.date, paymentMode: advance.paymentMode, splits: advance.splits, bank: bank?._id || null, bankName: bank?.displayName || bank?.name || '', reference: advance.reference, cashReceivedByName: advance.cashReceivedByName, files: advance.files, notes: advance.notes, recordedBy: req.user._id, recordedByName: req.user.name, submissionKey: `appointment-advance:${row._id}` });
    }
  } catch (error) {
    await row.deleteOne();
    throw error;
  }
  await recordAudit(req, { sheet: 'sales', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Appointment created', details: 'Appointment added to Sales Appointment Sheet' });
  if (advance) await recordAudit(req, { sheet: 'sales', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Sales advance recorded', details: `Rs ${advance.amount}` });
  emitDateChanged(req, row.appointmentDate);
  res.status(201).json({ success: true, appointment: serializeRow(row, req.user) });
});

const updateAppointment = asyncHandler(async (req, res) => {
  const row = await SalesAppointment.findById(req.params.id);
  if (!row) return res.status(404).json({ success: false, message: 'Appointment not found' });
  if (row.status !== 'active') return res.status(400).json({ success: false, message: 'Only active appointments can be edited' });
  if (row.acceptedAt && !isAdminLike(req.user)) return res.status(403).json({ success: false, message: 'Accepted appointments can only be edited in Appointment Management' });
  if (![ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST].includes(req.user.role) && String(row.createdBy) !== String(req.user._id)) {
    return res.status(403).json({ success: false, message: 'Only the member who added this appointment can edit it' });
  }
  row.values = await cleanValues(req.body.values);
  row.updatedByName = req.user.name;
  row.lastEditedAt = new Date();
  await row.save();
  await recordAudit(req, { sheet: 'sales', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Appointment updated', details: 'Appointment details edited' });
  emitDateChanged(req, row.appointmentDate);
  res.json({ success: true, appointment: serializeRow(row, req.user) });
});

const deleteAppointment = asyncHandler(async (req, res) => {
  if (req.user.role === ROLES.SALES_TEAM) return res.status(403).json({ success: false, message: 'Sales Team members cannot delete appointments' });
  const row = await SalesAppointment.findById(req.params.id);
  if (!row) return res.status(404).json({ success: false, message: 'Appointment not found' });
  if (row.acceptedAt && req.user.role !== ROLES.ADMIN) return res.status(403).json({ success: false, message: 'Accepted appointments cannot be deleted by Sales Team' });
  if (req.user.role !== ROLES.ADMIN && String(row.createdBy) !== String(req.user._id)) {
    return res.status(403).json({ success: false, message: 'Only the member who added this appointment can delete it' });
  }
  const appointmentDate = row.appointmentDate;
  await recordAudit(req, { sheet: 'sales', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Appointment deleted', details: 'Appointment removed from Sales Appointment Sheet' });
  await row.deleteOne();
  emitDateChanged(req, appointmentDate);
  res.json({ success: true });
});

module.exports = { listColumns, createColumn, updateColumn, deleteColumn, listAppointments, acceptAppointment, rescheduleAppointment, markNotComing, clearNotComing, logCall, editCall, listCalls, logSalesCall, listSalesCalls, updateCallStatus, createAppointment, updateAppointment, deleteAppointment };
