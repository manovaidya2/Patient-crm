// What the Sales system uses of Operation. The Sales sheet's code (src/sales/sheet) reaches Operation only through
// this file, so the join between the two systems is in one place:
//   - a confirmed appointment goes to Reception's Appointment Management, and leaves it when it moves to another date;
//   - the advance a Sales person records is a consultation receipt (Accounts verifies it), paid into one of the banks;
//   - an existing patient is checked against the patient records;
//   - the mechanics both appointment sheets share (field values, fee checks, row history, live updates).
// The other direction (what Operation uses of Sales) is src/sales/forOperation.js.
const AppointmentManagementEntry = require('../../models/AppointmentManagementEntry');
const ConsultationReceipt = require('../../models/ConsultationReceipt');
const BankAccount = require('../../models/BankAccount');
const { applyExistingPatient } = require('../../utils/existingPatient');
const sheet = require('../../utils/appointmentSheet');

// Sales confirmed an appointment: it shows in Reception's Appointment Management (once; a second call changes nothing).
const addToAppointmentManagement = (row, user) => AppointmentManagementEntry.findOneAndUpdate({ sourceAppointment: row._id }, { $setOnInsert: { appointmentDate: row.appointmentDate, sourceAppointment: row._id, appointmentCode: row.appointmentCode, entryAt: row.createdAt, acceptedAt: row.acceptedAt, acceptedByName: user.name, salesValues: Object.fromEntries(row.values || []), values: {}, createdBy: user._id, createdByName: row.createdByName } }, { upsert: true, new: true });

// A Sales appointment moved to another date (`replacement` is its row on the new date): Reception's entry for the old
// date goes. Whatever Reception collected against it stays with the patient's consultation account, so nothing is orphaned.
const removeFromAppointmentManagement = async (row, replacement) => {
  const entry = await AppointmentManagementEntry.findOne({ sourceAppointment: row._id }).select('_id').lean();
  if (entry) await ConsultationReceipt.updateMany({ appointment: entry._id }, { $set: { salesAppointment: replacement.consultationAccount, appointment: null } });
  await AppointmentManagementEntry.deleteOne({ sourceAppointment: row._id });
};

// The consultation money of these Sales appointments (cancelled receipts left out).
const receiptsOfAccounts = (accountIds) => ConsultationReceipt.find({ salesAppointment: { $in: accountIds }, status: { $ne: 'cancelled' } }).select('salesAppointment amount status').lean();
// The advance taken by Sales, recorded as a consultation receipt.
const recordAdvance = (receipt) => ConsultationReceipt.create(receipt);
const activeBank = (id) => BankAccount.findOne({ _id: id, isActive: true });

module.exports = { ...sheet, applyExistingPatient, addToAppointmentManagement, removeFromAppointmentManagement, receiptsOfAccounts, recordAdvance, activeBank };
