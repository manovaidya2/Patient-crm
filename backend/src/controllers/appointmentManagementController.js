// Reception's Appointment Management: the appointments of a day as Reception works them (those the Sales team confirmed
// and those added directly), its own fields and calls, and the PCC's booking for an existing patient.
// The Sales Appointment Sheet itself belongs to the Sales system (src/sales/sheet). What both sheets share is in
// utils/appointmentSheet.js; the Sales side of an appointment is asked from src/sales/forOperation.js.
const SalesSheetColumn = require('../models/SalesSheetColumn');
const SalesAppointment = require('../models/SalesAppointment');
const AppointmentManagementColumn = require('../models/AppointmentManagementColumn');
const AppointmentManagementEntry = require('../models/AppointmentManagementEntry');
const SalesSheetLayout = require('../models/SalesSheetLayout');
const SalesSheetAudit = require('../models/SalesSheetAudit');
const ConsultationReceipt = require('../models/ConsultationReceipt');
const BankAccount = require('../models/BankAccount');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES, isAdminLike } = require('../constants/roles');
const { isManagementColumnRequired } = require('../utils/appointmentColumnRules');
const { RECEPTION_IDS } = require('../utils/receptionFlow');
const { isFixedReceptionColumn } = require('../utils/fixedColumns');
const { PATIENT_TYPE_ID, EXISTING_PATIENT_ID_FIELD, EXISTING, phaseInUse } = require('../utils/existingPatient');
const { fieldsAreFixed, emitColumnsChanged, emitDateChanged, validDate, consultationFee, advancePayment, OPTION_TYPES, COLUMN_TYPES, normalizeOptions, cleanColumnValue, createAppointmentCode, recordAudit, serializeColumn, columnSection, canEditCall, editCallOn } = require('../utils/appointmentSheet');
const { cleanSalesValues: cleanValues, serializeSalesRow: serializeRow, moveSalesAppointment, cancelConfirmation } = require('../sales/forOperation');

const uploadManagementAttachment = asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'Choose a file first' });
  res.status(201).json({ success: true, file: { url: `/uploads/records/${req.file.filename}`, fileName: req.file.originalname } });
});
const uploadConsultationFeeProof = asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'Choose a payment proof first' });
  res.status(201).json({ success: true, file: { url: `/uploads/consultation-fees/${req.file.filename}`, fileName: req.file.originalname } });
});

const hasMeaningfulSheetValue = (value) => {
  const normalized = String(value ?? '').trim().toLowerCase();
  return Boolean(normalized) && normalized !== 'false';
};
const serializeManagementEntry = (entry, user) => ({
  id: String(entry._id), appointmentDate: entry.appointmentDate,
  values: Object.fromEntries(entry.values || []),
  sourceAppointmentId: entry.sourceAppointment?._id ? String(entry.sourceAppointment._id) : null,
  salesValues: Object.fromEntries(entry.salesValues || []),
  salesCreatedByName: entry.createdByName || '',
  appointmentCode: entry.appointmentCode || `APT-M-${String(entry._id).slice(-8).toUpperCase()}`,
  entryAt: entry.entryAt || entry.createdAt,
  acceptedAt: entry.acceptedAt || null, acceptedByName: entry.acceptedByName || '',
  consultationFee: entry.consultationFee ?? null,
  lastEditedAt: entry.lastEditedAt || null,
  patientId: String(entry.values?.get?.(RECEPTION_IDS.patientId) || ''),
  arrivalStatus: String(entry.values?.get?.(RECEPTION_IDS.arrivalStatus) || ''),
  arrivalTime: String(entry.values?.get?.(RECEPTION_IDS.arrivalTime) || ''),
  tokenNumber: entry.tokenNumber || null,
  registrationStatus: entry.registration?.status || '',
  registrationPostCounselorName: entry.registration?.postCounselorName || '',
  registrationReturned: entry.registration?.returned?.at ? { reason: entry.registration.returned.reason, byName: entry.registration.returned.byName, at: entry.registration.returned.at } : null,
  rescheduleNote: entry.rescheduleNote || '', rescheduledFromDate: entry.rescheduledFromDate || '',
  lastCallAt: entry.sourceAppointment?.lastCallAt || entry.lastCallAt || null,
  numberOfCalls: entry.sourceAppointment?.numberOfCalls || entry.numberOfCalls || 0,
  callStatus: entry.sourceAppointment?.callStatus || entry.callStatus || 'pending',
  lastCallNotes: entry.sourceAppointment?.lastCallNotes || entry.lastCallNotes || '',
  salesNumberOfCalls: entry.sourceAppointment?.salesNumberOfCalls || 0,
  salesCallStatus: entry.sourceAppointment?.salesCallStatus || 'pending',
  salesLastCallAt: entry.sourceAppointment?.salesLastCallAt || null,
  salesLastCallNotes: entry.sourceAppointment?.salesLastCallNotes || '',
  createdBy: String(entry.createdBy), createdByName: entry.createdByName,
  updatedByName: entry.updatedByName || '',
  canEdit: isAdminLike(user) || user.role === ROLES.RECEPTIONIST,
  createdAt: entry.createdAt, updatedAt: entry.updatedAt,
});

const NOT_ON_CREATE = ['6ab3c020c6143a2dc0496498', '6abb64b5297d3a5387593df8', '6abb64e8297d3a5387593e2e', '6abb64f5297d3a5387593e5c', '6abb6525297d3a5387593e92', '6ab6023c71c30693a6638d7a'];
const cleanManagementValues = async (rawValues, role, { skipCalls = false } = {}) => {
  const columns = await AppointmentManagementColumn.find({ isActive: true }).sort({ order: 1 }).lean();
  const values = {};
  for (const column of columns) {
    const value = cleanColumnValue(column, rawValues?.[String(column._id)]);
    // Not asked when adding: arrival status / time, Patient ID and token (the Arrival step), the screenshot, and the
    // package result (filled by the Post Counselor's outcome).
    const later = [RECEPTION_IDS.arrivalStatus, RECEPTION_IDS.arrivalTime, RECEPTION_IDS.patientId, RECEPTION_IDS.tokenNumber, ...NOT_ON_CREATE].includes(String(column._id));
    if (isManagementColumnRequired(column, role) && !value && !(skipCalls && (later || columnSection(column) === 'confirmation'))) {
      const error = new Error(`${column.label} is required`);
      error.statusCode = 400;
      throw error;
    }
    values[String(column._id)] = value;
  }
  return values;
};

const listManagementColumns = asyncHandler(async (req, res) => {
  const columns = await AppointmentManagementColumn.find({ isActive: true }).sort({ order: 1, createdAt: 1 }).lean();
  res.json({ success: true, columns: columns.map(serializeColumn) });
});
const createManagementColumn = asyncHandler(async (req, res) => {
  if (req.body.section === 'confirmation') return fieldsAreFixed(res);
  const label = String(req.body.label || '').trim();
  if (!label) return res.status(400).json({ success: false, message: 'Column name is required' });
  const type = String(req.body.type || 'text');
  const allowed = COLUMN_TYPES;
  if (!allowed.includes(type)) return res.status(400).json({ success: false, message: 'Invalid column type' });
  if (req.body.section && !['details', 'confirmation', 'payments'].includes(req.body.section)) return res.status(400).json({ success: false, message: 'Invalid form section' });
  const last = await AppointmentManagementColumn.findOne({ isActive: true }).sort({ order: -1 }).lean();
  const isPackageStatus = label.toLowerCase() === 'package status';
  const options = normalizeOptions(req.body.options || [], type);
  if (type === 'select' && isPackageStatus && !options.length) options.push('Package Purchased', 'Package Not Purchased');
  const column = await AppointmentManagementColumn.create({ label, type, section: req.body.section || undefined, required: Boolean(req.body.required), options, highlightValue: OPTION_TYPES.includes(type) ? String(req.body.highlightValue || (isPackageStatus && type === 'select' ? 'Package Purchased' : '')).trim() : '', order: (last?.order ?? -1) + 1, createdBy: req.user._id });
  emitColumnsChanged(req);
  res.status(201).json({ success: true, column: serializeColumn(column) });
});
const updateManagementColumn = asyncHandler(async (req, res) => {
  if (isFixedReceptionColumn(req.params.id) || req.body.section === 'confirmation') return fieldsAreFixed(res);
  const column = await AppointmentManagementColumn.findOne({ _id: req.params.id, isActive: true });
  if (!column) return res.status(404).json({ success: false, message: 'Column not found' });
  if (req.body.label !== undefined) column.label = String(req.body.label || '').trim();
  if (!column.label) return res.status(400).json({ success: false, message: 'Column name is required' });
  if (req.body.type !== undefined) {
    if (!COLUMN_TYPES.includes(req.body.type)) return res.status(400).json({ success: false, message: 'Invalid column type' });
    column.type = req.body.type;
  }
  if (req.body.required !== undefined) column.required = Boolean(req.body.required);
  if (req.body.section !== undefined) {
    if (!['details', 'confirmation', 'payments'].includes(req.body.section)) return res.status(400).json({ success: false, message: 'Invalid form section' });
    column.section = req.body.section;
  }
  if (req.body.options !== undefined && !Array.isArray(req.body.options)) return res.status(400).json({ success: false, message: 'Options must be a list' });
  if (req.body.order !== undefined) column.order = Number(req.body.order);
  if (req.body.options !== undefined) column.options = normalizeOptions(req.body.options, column.type);
  if (req.body.highlightValue !== undefined) column.highlightValue = String(req.body.highlightValue || '').trim();
  if (!OPTION_TYPES.includes(column.type)) { column.options = []; column.highlightValue = ''; }
  else if (column.type === 'multi_select') column.options = normalizeOptions(column.options, column.type);
  if (OPTION_TYPES.includes(column.type) && !column.options.includes(column.highlightValue)) column.highlightValue = '';
  await column.save(); emitColumnsChanged(req);
  res.json({ success: true, column: serializeColumn(column) });
});
const deleteManagementColumn = asyncHandler(async (req, res) => {
  if (isFixedReceptionColumn(req.params.id)) return fieldsAreFixed(res);
  const column = await AppointmentManagementColumn.findById(req.params.id);
  if (!column) return res.status(404).json({ success: false, message: 'Column not found' });
  column.isActive = false; await column.save(); emitColumnsChanged(req);
  res.json({ success: true });
});

const listLayout = asyncHandler(async (req, res) => {
  const sheet = req.query.sheet === 'management' ? 'management' : 'sales';
  const layout = await SalesSheetLayout.findOne({ sheet }).lean();
  res.json({ success: true, columns: layout?.columns || [] });
});
const updateLayout = asyncHandler(async (req, res) => {
  const sheet = req.body.sheet === 'management' ? 'management' : 'sales';
  const columns = Array.isArray(req.body.columns) ? req.body.columns.map((item, order) => ({ key: String(item.key), order })) : [];
  const layout = await SalesSheetLayout.findOneAndUpdate({ sheet }, { sheet, columns }, { upsert: true, new: true, setDefaultsOnInsert: true });
  emitColumnsChanged(req);
  res.json({ success: true, columns: layout.columns });
});

const listTimeline = asyncHandler(async (req, res) => {
  const sheet = req.params.sheet === 'management' ? 'management' : 'sales';
  let timeline = await SalesSheetAudit.find({ sheet, rowId: req.params.id }).sort({ createdAt: -1 }).lean();
  if (!timeline.length) {
    const Model = sheet === 'management' ? AppointmentManagementEntry : SalesAppointment;
    const row = await Model.findById(req.params.id).select('appointmentCode createdAt createdByName').lean();
    if (row) timeline = [{ _id: `initial-${row._id}`, action: sheet === 'management' ? 'Management row created' : 'Appointment created', details: 'Initial row record', changedByName: row.createdByName || 'System', createdAt: row.createdAt }];
  }
  res.json({ success: true, timeline: timeline.map((item) => ({ id: String(item._id), action: item.action, details: item.details, changedByName: item.changedByName, createdAt: item.createdAt })) });
});

const listManagedAppointments = asyncHandler(async (req, res) => {
  const dateFilter = validDate(req.query.date) ? { appointmentDate: req.query.date } : {};
  const accepted = await SalesAppointment.find({ ...dateFilter, acceptedAt: { $ne: null }, status: { $ne: 'rescheduled' } }).lean();
  // Only an accepted appointment that has no row here yet is added. (Asking for all of them wrote to every row of the
  // day each time this list was opened: nothing changed but the row's "Updated" time, and every other screen had to
  // read those rows again.)
  const have = accepted.length ? new Set((await AppointmentManagementEntry.find({ sourceAppointment: { $in: accepted.map((row) => row._id) } }).select('sourceAppointment').lean()).map((entry) => String(entry.sourceAppointment))) : new Set();
  const missing = accepted.filter((row) => !have.has(String(row._id)));
  if (missing.length) {
    await AppointmentManagementEntry.bulkWrite(missing.map((row) => ({ updateOne: { filter: { sourceAppointment: row._id }, update: { $setOnInsert: { appointmentDate: row.appointmentDate, sourceAppointment: row._id, appointmentCode: row.appointmentCode || `APT-${String(row._id).slice(-8).toUpperCase()}`, entryAt: row.createdAt, acceptedAt: row.acceptedAt, acceptedByName: row.acceptedByName || '', salesValues: row.values || {}, values: {}, createdBy: row.acceptedBy || row.createdBy, createdByName: row.createdByName } }, upsert: true } })));
  }
  const rows = await AppointmentManagementEntry.find(dateFilter).select('-callHistory').populate('sourceAppointment', 'consultationAccount consultationFee numberOfCalls callStatus lastCallAt lastCallNotes salesNumberOfCalls salesCallStatus salesLastCallAt salesLastCallNotes').sort({ createdAt: 1 });
  const accountIds = [...new Set(rows.filter((row) => row.sourceAppointment).map((row) => String(row.sourceAppointment.consultationAccount || row.sourceAppointment._id)))];
  const appointmentIds = rows.map((row) => row._id);
  const [accounts, receipts] = await Promise.all([
    accountIds.length ? SalesAppointment.find({ _id: { $in: accountIds } }).select('_id consultationFee').lean() : [],
    accountIds.length || appointmentIds.length ? ConsultationReceipt.find({ $or: [
      ...(accountIds.length ? [{ salesAppointment: { $in: accountIds } }] : []),
      ...(appointmentIds.length ? [{ appointment: { $in: appointmentIds } }] : []),
    ], status: { $ne: 'cancelled' } }).select('salesAppointment appointment amount status').lean() : [],
  ]);
  const feeByAccount = new Map(accounts.map((account) => [String(account._id), account.consultationFee]));
  const paymentByAccount = new Map();
  receipts.forEach((receipt) => {
    const key = String(receipt.salesAppointment || receipt.appointment);
    const summary = paymentByAccount.get(key) || { received: 0, verified: 0, pending: 0, receiptCount: 0, verifiedCount: 0 };
    summary.received += receipt.amount;
    summary.receiptCount += 1;
    if (receipt.status === 'approved') { summary.verified += receipt.amount; summary.verifiedCount += 1; }
    else if (receipt.status === 'pending') summary.pending += receipt.amount;
    paymentByAccount.set(key, summary);
  });
  res.json({ success: true, appointments: rows.map((row) => {
    const accountId = String(row.sourceAppointment?.consultationAccount || row.sourceAppointment?._id || row._id);
    const accountPayments = paymentByAccount.get(accountId);
    const appointmentPayments = accountId === String(row._id) ? null : paymentByAccount.get(String(row._id));
    const consultationPayments = ['received', 'verified', 'pending', 'receiptCount', 'verifiedCount'].reduce((summary, key) => {
      summary[key] = (accountPayments?.[key] || 0) + (appointmentPayments?.[key] || 0);
      return summary;
    }, {});
    return { ...serializeManagementEntry(row, req.user),
      consultationFee: feeByAccount.get(accountId) ?? row.consultationFee ?? row.sourceAppointment?.consultationFee ?? null,
      consultationPayments };
  }) });
});

const cancelAcceptance = asyncHandler(async (req, res) => {
  const entry = await AppointmentManagementEntry.findById(req.params.id);
  if (!entry?.sourceAppointment) return res.status(404).json({ success: false, message: 'Accepted sales appointment not found' });
  const source = await SalesAppointment.findById(entry.sourceAppointment);
  if (!source?.acceptedAt || source.status !== 'active') return res.status(409).json({ success: false, message: 'This appointment is no longer accepted in Sales' });
  const receptionValues = Object.values(Object.fromEntries(entry.values || []));
  const salesValues = Object.fromEntries(entry.salesValues || []);
  const sourceValues = Object.fromEntries(source.values || []);
  const salesFieldsChanged = Object.keys(salesValues).some((key) => String(salesValues[key] || '') !== String(sourceValues[key] || ''));
  if (receptionValues.some(hasMeaningfulSheetValue) || salesFieldsChanged) {
    return res.status(409).json({ success: false, message: 'Reception details have been entered. Clear or resolve them before cancelling acceptance.' });
  }
  if (await ConsultationReceipt.exists({ appointment: entry._id })) {
    return res.status(409).json({ success: false, message: 'Consultation receipts are linked to this management entry. Resolve them before cancelling acceptance.' });
  }
  const reverted = await cancelConfirmation(source, req.user);
  if (!reverted) return res.status(409).json({ success: false, message: 'Appointment acceptance changed. Refresh and try again.' });
  await AppointmentManagementEntry.deleteOne({ _id: entry._id, sourceAppointment: source._id });
  await recordAudit(req, { sheet: 'sales', rowId: source._id, appointmentCode: source.appointmentCode, action: 'Acceptance cancelled', details: `Returned to Sales by ${req.user.name}` });
  await recordAudit(req, { sheet: 'management', rowId: entry._id, appointmentCode: entry.appointmentCode, action: 'Acceptance cancelled', details: `Returned to Sales by ${req.user.name}` });
  emitDateChanged(req, source.appointmentDate);
  res.json({ success: true, appointment: serializeRow(reverted, req.user) });
});

// Reception moves an appointment that has not arrived yet. It leaves Appointment Management and shows on the new date in the
// Sales sheet (direct reception entries simply move to the new date).
const rescheduleManagedAppointment = asyncHandler(async (req, res) => {
  const nextDate = String(req.body.appointmentDate || '');
  const note = String(req.body.note || '').trim().slice(0, 1000);
  if (!validDate(nextDate)) return res.status(400).json({ success: false, message: 'Valid reschedule date is required' });
  if (note.length < 3) return res.status(400).json({ success: false, message: 'Write a note for the reschedule' });
  const entry = await AppointmentManagementEntry.findById(req.params.id);
  if (!entry) return res.status(404).json({ success: false, message: 'Appointment not found' });
  if (nextDate === entry.appointmentDate) return res.status(400).json({ success: false, message: 'Choose a different appointment date' });
  const arrived = ['Arrived', 'Online'].includes(entry.values?.get(RECEPTION_IDS.arrivalStatus)) || entry.values?.get(RECEPTION_IDS.patientId) || entry.registration?.status;
  if (arrived) return res.status(409).json({ success: false, message: 'This patient has already arrived, so the appointment cannot be rescheduled' });

  const previousDate = entry.appointmentDate;
  if (!entry.sourceAppointment) {
    entry.appointmentDate = nextDate;
    entry.rescheduleNote = note;
    entry.rescheduledFromDate = previousDate;
    entry.updatedByName = req.user.name;
    entry.lastEditedAt = new Date();
    await entry.save();
    await recordAudit(req, { sheet: 'management', rowId: entry._id, appointmentCode: entry.appointmentCode, action: 'Appointment rescheduled', details: `Moved from ${previousDate} to ${nextDate}. Note: ${note}` });
    emitDateChanged(req, previousDate);
    emitDateChanged(req, nextDate);
    return res.json({ success: true, movedTo: nextDate, inSales: false });
  }

  const source = await SalesAppointment.findById(entry.sourceAppointment);
  if (!source || source.status !== 'active') return res.status(409).json({ success: false, message: 'This appointment is no longer active in Sales' });
  const replacement = await moveSalesAppointment(req, source, nextDate, note);
  await recordAudit(req, { sheet: 'management', rowId: entry._id, appointmentCode: entry.appointmentCode, action: 'Rescheduled by Reception', details: `Moved to ${nextDate} in the Sales sheet. Note: ${note}` });
  emitDateChanged(req, previousDate);
  emitDateChanged(req, nextDate);
  res.json({ success: true, movedTo: nextDate, inSales: true, salesAppointmentCode: replacement.appointmentCode });
});

const editManagementCall = editCallOn(AppointmentManagementEntry, 'management', { sourceAppointment: null });

const logManagementCall = asyncHandler(async (req, res) => {
  if (![ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST].includes(req.user.role)) return res.status(403).json({ success: false, message: 'Only Admin and Receptionist can record calls' });
  const status = req.body?.status;
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
  if (!['connected', 'no_answer', 'follow_up'].includes(status)) return res.status(400).json({ success: false, message: 'Select the call outcome' });
  if (!notes || notes.length > 2000) return res.status(400).json({ success: false, message: 'Enter call details (up to 2000 characters)' });
  const calledAt = new Date();
  const row = await AppointmentManagementEntry.findOneAndUpdate({ _id: req.params.id, sourceAppointment: null }, {
    $inc: { numberOfCalls: 1 },
    $set: { lastCallAt: calledAt, callStatus: status, lastCallNotes: notes },
    $push: { callHistory: { status, notes, calledAt, calledBy: req.user._id, calledByName: req.user.name } },
  }, { new: true, runValidators: true });
  if (!row) return res.status(409).json({ success: false, message: 'Use the linked sales appointment for this call' });
  await recordAudit(req, { sheet: 'management', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Call logged', details: `Call ${row.numberOfCalls} | ${status.replace('_', ' ')} | ${notes}` });
  emitDateChanged(req, row.appointmentDate);
  res.json({ success: true, appointment: serializeManagementEntry(row, req.user) });
});

const listManagementCalls = asyncHandler(async (req, res) => {
  if (![ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST].includes(req.user.role)) return res.status(403).json({ success: false, message: 'Only Admin and Receptionist can view call history' });
  const row = await AppointmentManagementEntry.findById(req.params.id).select('sourceAppointment numberOfCalls callStatus lastCallAt callHistory').lean();
  if (!row) return res.status(404).json({ success: false, message: 'Appointment not found' });
  if (row.sourceAppointment) return res.status(409).json({ success: false, message: 'Use the linked sales appointment for this call' });
  const calls = (row.callHistory || []).map((call, index) => ({
    id: String(call._id), number: Math.max(0, (row.numberOfCalls || 0) - row.callHistory.length) + index + 1,
    status: call.status, notes: call.notes, calledAt: call.calledAt,
    calledBy: String(call.calledBy), calledByName: call.calledByName,
    editedAt: call.editedAt || null, editedByName: call.editedByName || '',
    canEdit: canEditCall(call, req.user),
  })).reverse();
  res.json({ success: true, calls, numberOfCalls: row.numberOfCalls || 0,
    legacyCount: Math.max(0, (row.numberOfCalls || 0) - calls.length),
    callStatus: row.callStatus || 'pending', lastCallAt: row.lastCallAt || null, canLog: true });
});

// ---- Next appointment of an existing patient, booked by the PCC (or admin / manager) at any time (the team cannot
// always tell when the last phase finished, so it is not tied to the phase status):
// the same direct appointment Reception adds, as an Existing patient with the old Patient ID, the patient's details
// filled in from the record. It shows on Reception's Appointment Management for that date.
const BOOKING = {
  leadType: '6ab7ba37bf916b34dfda213e', caseCategory: '6ab7b471bf916b34dfda0863', mode: '6ab7b494bf916b34dfda0875', timeTold: '6ab7b4ccbf916b34dfda08ab',
  patientName: '6ab7b2adbf916b34dfd9f5f7', age: '6ab7b2b6bf916b34dfd9f609', gender: '6ab7b2e2bf916b34dfd9f643', guardianName: '6ab7b2fdbf916b34dfd9f66b',
  primaryMobile: '6ab7b33fbf916b34dfd9f6c2', alternateMobile: '6ab7b34ebf916b34dfd9f6d4', city: '6ab7b3d5bf916b34dfda083f', state: '6ab7b3e7bf916b34dfda0851',
};
const CASE_FROM_CATEGORY = { mental_health: 'Mental Health', autism_adhd: 'Autism + ADHD', other: 'Other' };
const BOOKING_MODES = ['Clinic Visit', 'Online'];
const LEAD_TYPES = ['B2C', 'B2B'];
const CASE_CATEGORIES = ['Autism', 'ADHD', 'Autism + ADHD', 'Mental Health', 'Other'];
const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const bookingContext = async (req) => {
  const Patient = require('../models/Patient');
  const patient = await Patient.findById(req.params.id).select('patientName patientCode age gender guardianName number alternateNumber city state category isActive assignedDoctor stages.number stages.status stages.purchaseOrder stages.packageName stages.totalAmount stages.payments stages.poPaper').lean();
  if (!patient) throw Object.assign(new Error('Patient not found'), { statusCode: 404 });
  if (req.user.role === ROLES.ASSISTANT_DOCTOR && String(patient.assignedDoctor || '') !== String(req.user._id)) throw Object.assign(new Error('This patient is not assigned to you'), { statusCode: 403 });
  const used = (patient.stages || []).filter(phaseInUse).sort((a, b) => a.number - b.number);
  const latest = used[used.length - 1] || null;
  const reason = patient.isActive === false ? 'This patient is closed.'
    : !patient.patientCode ? 'This patient has no Patient ID yet.'
      : '';
  const upcoming = patient.patientCode ? await AppointmentManagementEntry.find({ [`salesValues.${EXISTING_PATIENT_ID_FIELD}`]: patient.patientCode, appointmentDate: { $gte: istToday() } })
    .select('appointmentCode appointmentDate createdByName bookedByRole').sort({ appointmentDate: 1 }).lean() : [];
  return { patient, latest, reason, upcoming };
};
// @route GET /api/patients/:id/book-appointment
const getAppointmentBooking = asyncHandler(async (req, res) => {
  const { patient, latest, reason, upcoming } = await bookingContext(req);
  res.json({
    success: true, allowed: !reason, reason,
    // Where the patient stands, shown next to the button: the latest phase bought and its status.
    latestPhase: latest ? { number: latest.number, status: latest.status || 'not_started' } : null,
    defaults: { caseCategory: CASE_FROM_CATEGORY[patient.category] || '', leadType: 'B2C', mode: 'Clinic Visit' },
    options: { modes: BOOKING_MODES, leadTypes: LEAD_TYPES, caseCategories: CASE_CATEGORIES },
    upcoming: upcoming.map((row) => ({ id: String(row._id), appointmentCode: row.appointmentCode, appointmentDate: row.appointmentDate, bookedBy: row.createdByName || '' })),
  });
});
// @route POST /api/patients/:id/book-appointment  { appointmentDate, time?, mode, leadType, caseCategory, note? }
const bookAppointmentForPatient = asyncHandler(async (req, res) => {
  const { patient, reason } = await bookingContext(req);
  if (reason) return res.status(400).json({ success: false, message: reason });
  const date = String(req.body.appointmentDate || '');
  if (!validDate(date)) return res.status(400).json({ success: false, message: 'Choose the appointment date' });
  if (date < istToday()) return res.status(400).json({ success: false, message: 'The appointment date cannot be in the past' });
  const time = String(req.body.time || '').trim();
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return res.status(400).json({ success: false, message: 'Enter a valid time' });
  const mode = BOOKING_MODES.includes(req.body.mode) ? req.body.mode : '';
  const leadType = LEAD_TYPES.includes(req.body.leadType) ? req.body.leadType : '';
  const caseCategory = CASE_CATEGORIES.includes(req.body.caseCategory) ? req.body.caseCategory : '';
  if (!mode || !leadType || !caseCategory) return res.status(400).json({ success: false, message: 'Choose the mode, lead type and case category' });
  const note = String(req.body.note || '').trim();
  if (note.length > 1000) return res.status(400).json({ success: false, message: 'Keep the note under 1000 characters' });
  const salesValues = await cleanValues({
    [PATIENT_TYPE_ID]: EXISTING, [EXISTING_PATIENT_ID_FIELD]: patient.patientCode,
    [BOOKING.patientName]: patient.patientName, [BOOKING.age]: String(patient.age ?? ''), [BOOKING.gender]: patient.gender || '',
    [BOOKING.guardianName]: patient.guardianName || '', [BOOKING.primaryMobile]: String(patient.number || ''), [BOOKING.alternateMobile]: String(patient.alternateNumber || ''),
    [BOOKING.city]: patient.city || '', [BOOKING.state]: patient.state || '',
    [BOOKING.caseCategory]: caseCategory, [BOOKING.leadType]: leadType, [BOOKING.mode]: mode, [BOOKING.timeTold]: time,
  }, true, { skipCalls: true });
  const row = await AppointmentManagementEntry.create({
    appointmentDate: date, appointmentCode: createAppointmentCode(), entryAt: new Date(), consultationFee: null, salesValues, values: {},
    bookedByRole: req.user.role, bookingNote: note, createdBy: req.user._id, createdByName: req.user.name,
  });
  await recordAudit(req, { sheet: 'management', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Appointment booked by PCC', details: `${patient.patientName} (${patient.patientCode}) on ${date}${time ? ` at ${time}` : ''}${note ? ` | ${note}` : ''}` });
  emitDateChanged(req, date);
  res.status(201).json({ success: true, appointment: { id: String(row._id), appointmentCode: row.appointmentCode, appointmentDate: date } });
});

const createManagedAppointment = asyncHandler(async (req, res) => {
  if (!validDate(req.body.appointmentDate)) return res.status(400).json({ success: false, message: 'Valid appointment date is required' });
  // Added directly at reception (not from Sales): one form without the call steps, so call fields are not required.
  const values = await cleanManagementValues(req.body.values, req.user.role, { skipCalls: true });
  const salesValues = await cleanValues(req.body.salesValues || {}, true, { skipCalls: true });
  const fee = consultationFee(req.body.consultationFee);
  const payment = advancePayment(req.body.payment, fee);
  let bank = null;
  if (payment?.bank) {
    if (!/^[a-f\d]{24}$/i.test(payment.bank)) return res.status(400).json({ success: false, message: 'Select a valid bank' });
    bank = await BankAccount.findOne({ _id: payment.bank, isActive: true });
    if (!bank) return res.status(400).json({ success: false, message: 'Select an active bank' });
  }
  const row = await AppointmentManagementEntry.create({ appointmentDate: req.body.appointmentDate, appointmentCode: createAppointmentCode(), entryAt: new Date(), consultationFee: fee, salesValues, values, createdBy: req.user._id, createdByName: req.user.name });
  try {
    if (payment) {
      const nameColumn = await SalesSheetColumn.findOne({ isActive: true, label: { $regex: /^(patient name|name)$/i } }).lean();
      const patientName = String(nameColumn ? salesValues[String(nameColumn._id)] : '').trim() || `Appointment ${row.appointmentCode}`;
      await ConsultationReceipt.create({ appointment: row._id, collectionStage: 'reception', appointmentCode: row.appointmentCode, patientName, amount: payment.amount, date: payment.date, paymentMode: payment.paymentMode, splits: payment.splits, bank: bank?._id || null, bankName: bank?.displayName || bank?.name || '', reference: payment.reference, cashReceivedByName: payment.cashReceivedByName, files: payment.files, notes: payment.notes, recordedBy: req.user._id, recordedByName: req.user.name, submissionKey: `appointment-payment:${row._id}` });
    }
  } catch (error) {
    await row.deleteOne();
    throw error;
  }
  await recordAudit(req, { sheet: 'management', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Management row created', details: 'Appointment added directly to Appointment Management' });
  if (payment) await recordAudit(req, { sheet: 'management', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Reception payment recorded', details: `Rs ${payment.amount}` });
  emitDateChanged(req, row.appointmentDate);
  res.status(201).json({ success: true, appointment: serializeManagementEntry(row, req.user) });
});
const updateManagedAppointment = asyncHandler(async (req, res) => {
  const row = await AppointmentManagementEntry.findById(req.params.id);
  if (!row) return res.status(404).json({ success: false, message: 'Management appointment not found' });
  if (req.body.salesValues !== undefined) {
    const nextValues = await cleanValues(req.body.salesValues || {});
    if (req.user.role === ROLES.RECEPTIONIST) {
      const { isSalesConfirmationColumn } = require('../utils/appointmentSections');
      const definitions = await SalesSheetColumn.find({ isActive: true }).lean();
      if (definitions.some((column) => isSalesConfirmationColumn(column) && String(nextValues[String(column._id)] || '') !== String(row.salesValues.get(String(column._id)) || ''))) {
        return res.status(403).json({ success: false, message: 'Sales confirmation details are read-only for Reception' });
      }
    }
    row.salesValues = nextValues;
  }
  row.values = await cleanManagementValues(req.body.values, req.user.role);
  row.updatedByName = req.user.name; row.lastEditedAt = new Date(); await row.save(); emitDateChanged(req, row.appointmentDate);
  await recordAudit(req, { sheet: 'management', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Management row updated', details: 'Appointment details edited' });
  res.json({ success: true });
});
const deleteManagedAppointment = asyncHandler(async (req, res) => {
  const row = await AppointmentManagementEntry.findById(req.params.id);
  if (!row) return res.status(404).json({ success: false, message: 'Management appointment not found' });
  const date = row.appointmentDate; await recordAudit(req, { sheet: 'management', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Management row deleted', details: 'Appointment removed from Appointment Management' }); await row.deleteOne(); emitDateChanged(req, date);
  res.json({ success: true });
});

module.exports = { getAppointmentBooking, bookAppointmentForPatient, editManagementCall, listLayout, updateLayout, listManagementColumns, createManagementColumn, updateManagementColumn, deleteManagementColumn, uploadManagementAttachment, uploadConsultationFeeProof, listTimeline, listManagedAppointments, cancelAcceptance, rescheduleManagedAppointment, logManagementCall, listManagementCalls, createManagedAppointment, updateManagedAppointment, deleteManagedAppointment };
