const User = require('../models/User');
const { ROLES, ROLE_LABELS } = require('../constants/roles');

// "Booked by" on the OPD Sheets and their Excel: which team booked the appointment, and the person.
//
// Who booked it:
// - An appointment that came from the Sales sheet was booked by the person who added that Sales row. (The Reception
//   entry made from it keeps the person who confirmed it as its own createdBy, so the Sales row is read.)
// - One added by Reception in Appointment Management, from a patient's page ("Book appointment") or from Ready for
//   Next Phase was booked by the person who added it.
// The team is that person's role: Sales, Reception (direct) or PCC; any other role is named as it is (Admin, Manager).
const TEAM = {
  [ROLES.SALES_TEAM]: 'Sales',
  [ROLES.RECEPTIONIST]: 'Reception (direct)',
  [ROLES.ASSISTANT_DOCTOR]: 'PCC',
  superadmin: 'Super Admin',
};
const teamOf = (role) => TEAM[role] || ROLE_LABELS[role] || '';

// The person who booked: { id, name, role (kept on the booking itself, when it was), fromSales }.
const bookerOf = (entry) => {
  const source = entry?.sourceAppointment;
  const sales = source && typeof source === 'object' && source.createdBy ? source : null;
  const by = sales || entry || {};
  return { id: by.createdBy ? String(by.createdBy) : '', name: String(by.createdByName || '').trim(), role: sales ? '' : String(entry?.bookedByRole || ''), fromSales: Boolean(sales) };
};

// roleOf: Map of user id -> role (the logins of the people who booked). No database here.
const bookedByOf = (entry, roleOf = new Map()) => {
  const booker = bookerOf(entry);
  // The role written on the booking at that time first; else the person's role now. When the login is not found any
  // more, the place it was booked from still tells the team: the Sales sheet, or Reception.
  const team = teamOf(booker.role) || teamOf(roleOf.get(booker.id)) || (booker.fromSales ? TEAM[ROLES.SALES_TEAM] : TEAM[ROLES.RECEPTIONIST]);
  return { team, name: booker.name };
};

// Map of entry id -> { team, name } for these entries (lean, with sourceAppointment populated with createdBy and
// createdByName). One read of the logins.
const loadBookedBy = async (entries = []) => {
  const ids = [...new Set(entries.map((entry) => bookerOf(entry).id).filter(Boolean))];
  const users = ids.length ? await User.find({ _id: { $in: ids } }).select('role').lean() : [];
  const roleOf = new Map(users.map((user) => [String(user._id), user.role]));
  return new Map(entries.map((entry) => [String(entry._id), bookedByOf(entry, roleOf)]));
};

module.exports = { bookedByOf, loadBookedBy };
