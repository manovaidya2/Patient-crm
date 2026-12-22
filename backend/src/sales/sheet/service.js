// The Sales Appointment Sheet: its fields, its rows and what each person may do with a row.
// Operation is reached only through ../connectors/operation.js.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const SalesSheetColumn = require('./models/SalesSheetColumn');
const SalesAppointment = require('./models/SalesAppointment');
const { ROLES, isAdminLike } = require('../../constants/roles');
const { cleanColumnValue, columnSection, createAppointmentCode, recordAudit, applyExistingPatient, removeFromAppointmentManagement } = require('../connectors/operation');

const migrateLegacyAttachment = (value) => {
  const match = String(value || '').match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const extension = ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'application/pdf': '.pdf' }[match[1]] || '.bin');
  const fileName = `appointment-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${extension}`;
  const uploadDir = path.join(__dirname, '../../../uploads/records');
  fs.mkdirSync(uploadDir, { recursive: true });
  fs.writeFileSync(path.join(uploadDir, fileName), Buffer.from(match[2], 'base64'));
  return `/uploads/records/${fileName}`;
};
const migrateLegacyFiles = async (row, columns, field = 'values') => {
  const values = row[field];
  let changed = false;
  for (const column of columns.filter((item) => item.type === 'file')) {
    const key = String(column._id);
    const migrated = migrateLegacyAttachment(values?.get ? values.get(key) : values?.[key]);
    if (migrated) { values.set(key, migrated); changed = true; }
  }
  if (changed) await row.save();
};

// A row as the sheet shows it, with what this person may do with it.
const serializeRow = (row, user) => ({
  id: String(row._id), appointmentDate: row.appointmentDate,
  appointmentCode: row.appointmentCode || `APT-${String(row._id).slice(-8).toUpperCase()}`,
  values: Object.fromEntries(row.values || []), createdBy: String(row.createdBy),
  createdByName: row.createdByName, updatedByName: row.updatedByName || '',
  canEdit: row.status === 'active' && (isAdminLike(user) || (user.role === ROLES.RECEPTIONIST && !row.acceptedAt) || (!row.acceptedAt && String(row.createdBy) === String(user._id))),
  canDelete: ![ROLES.SALES_TEAM, ROLES.MANAGER].includes(user.role) && (user.role === ROLES.ADMIN || (!row.acceptedAt && String(row.createdBy) === String(user._id))),
  canReschedule: row.status === 'active' && ([ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST].includes(user.role) || (!row.acceptedAt && user.role === ROLES.SALES_TEAM && String(row.createdBy) === String(user._id))),
  canMarkNotComing: !row.acceptedAt && (row.status === 'active' || row.status === 'not_coming') && ([ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST].includes(user.role) || String(row.createdBy) === String(user._id)),
  canAccept: row.status === 'active' && !row.acceptedAt && (isAdminLike(user) || (user.role === ROLES.SALES_TEAM && String(row.createdBy) === String(user._id))),
  acceptedAt: row.acceptedAt || null, acceptedByName: row.acceptedByName || '',
  entryAt: row.createdAt, lastEditedAt: row.lastEditedAt || null,
  consultationFee: row.consultationFee ?? null,
  salesNumberOfCalls: row.salesNumberOfCalls || 0, salesCallStatus: row.salesCallStatus || 'pending', salesLastCallAt: row.salesLastCallAt || null, salesLastCallNotes: row.salesLastCallNotes || '',
  status: row.status || 'active', notComingReason: row.notComingReason || '', notComingAt: row.notComingAt || null, notComingByName: row.notComingByName || '', rescheduledTo: row.rescheduledTo || '',
  lastCallAt: row.lastCallAt || null, numberOfCalls: row.numberOfCalls || 0,
  callStatus: row.callStatus || 'pending', lastCallNotes: row.lastCallNotes || '',
  rescheduledAt: row.rescheduledAt || null, rescheduledByName: row.rescheduledByName || '', rescheduleNote: row.rescheduleNote || '', rescheduledFromDate: row.rescheduledFromDate || '',
  createdAt: row.createdAt, updatedAt: row.updatedAt,
});

// The Sales fields of an appointment, checked and cleaned. Reception's direct appointments and the PCC's bookings carry the
// same fields, so they are cleaned here too (through ../forOperation.js).
const cleanValues = async (rawValues, requireComplete = true, { skipCalls = false } = {}) => {
  const columns = await SalesSheetColumn.find({ isActive: true }).sort({ order: 1 }).lean();
  const values = {};
  for (const column of columns) {
    const value = cleanColumnValue(column, rawValues?.[String(column._id)]);
    if (requireComplete && column.required && !value && !(skipCalls && columnSection(column) === 'confirmation')) {
      const error = new Error(`${column.label} is required`);
      error.statusCode = 400;
      throw error;
    }
    values[String(column._id)] = value;
  }
  return applyExistingPatient(values, { requireId: requireComplete });
};

// Who may change a Sales row from the appointment form: the Admin always; Reception and the Sales person who added it
// only while the row is active and not confirmed yet.
const canWriteSalesRow = (row, user) => isAdminLike(user) || (!row.acceptedAt && row.status === 'active' && (user.role === ROLES.RECEPTIONIST || (user.role === ROLES.SALES_TEAM && String(row.createdBy) === String(user._id))));
// The same rule as a query filter, so a row confirmed in the meantime is not changed.
const openSalesRowFilter = (user) => (isAdminLike(user) ? {} : { status: 'active', acceptedAt: null });

// Moves a Sales appointment to another date: the new date gets a copy (calls and details included), the old row is marked
// rescheduled with the note, and the Reception entry for the old date is removed.
const moveSalesAppointment = async (req, row, nextDate, note) => {
  const replacement = await SalesAppointment.create({ appointmentCode: createAppointmentCode(), appointmentDate: nextDate, consultationAccount: row.consultationAccount || row._id, values: Object.fromEntries(row.values || []), createdBy: row.createdBy, createdByName: row.createdByName, updatedByName: req.user.name, rescheduleNote: note, rescheduledFromDate: row.appointmentDate, lastCallAt: row.lastCallAt, numberOfCalls: row.numberOfCalls, callStatus: row.callStatus, lastCallNotes: row.lastCallNotes, callHistory: row.callHistory || [], salesLastCallAt: row.salesLastCallAt, salesNumberOfCalls: row.salesNumberOfCalls, salesCallStatus: row.salesCallStatus, salesLastCallNotes: row.salesLastCallNotes, salesCallHistory: row.salesCallHistory || [] });
  row.status = 'rescheduled';
  row.rescheduledTo = nextDate;
  row.rescheduledAt = new Date();
  row.rescheduledByName = req.user.name;
  row.rescheduleNote = note;
  row.rescheduledAppointment = replacement._id;
  await row.save();
  await recordAudit(req, { sheet: 'sales', rowId: row._id, appointmentCode: row.appointmentCode, action: 'Appointment rescheduled', details: `Moved to ${nextDate}; replacement ${replacement.appointmentCode}` });
  await recordAudit(req, { sheet: 'sales', rowId: replacement._id, appointmentCode: replacement.appointmentCode, action: 'Rescheduled appointment created', details: `Created from ${row.appointmentCode}` });
  await removeFromAppointmentManagement(row, replacement);
  return replacement;
};

// Reception sent a confirmed appointment back to Sales: the row is open again. -> the row, or null if it changed meanwhile.
const cancelConfirmation = (source, user) => SalesAppointment.findOneAndUpdate({ _id: source._id, acceptedAt: source.acceptedAt, status: 'active' }, {
  $set: { acceptedAt: null, acceptedBy: null, acceptedByName: '', updatedByName: user.name, lastEditedAt: new Date() },
}, { new: true });

module.exports = { migrateLegacyFiles, serializeRow, cleanValues, canWriteSalesRow, openSalesRowFilter, moveSalesAppointment, cancelConfirmation };
