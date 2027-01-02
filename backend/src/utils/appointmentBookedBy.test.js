const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bookedByOf } = require('./appointmentBookedBy');

const roles = new Map([['s1', 'sales_team'], ['r1', 'receptionist'], ['p1', 'assistant_doctor'], ['a1', 'admin'], ['m1', 'manager'], ['x1', 'superadmin']]);

test('an appointment from the Sales sheet is booked by the person who added the Sales row, not by who confirmed it', () => {
  const entry = { createdBy: 'r1', createdByName: 'Rahul', sourceAppointment: { _id: 'row', createdBy: 's1', createdByName: 'Rahul' } };
  assert.deepEqual(bookedByOf(entry, roles), { team: 'Sales', name: 'Rahul' });
});

test('a direct entry of Reception, and a row Reception added on the Sales sheet, are Reception (direct)', () => {
  assert.deepEqual(bookedByOf({ createdBy: 'r1', createdByName: 'Neha' }, roles), { team: 'Reception (direct)', name: 'Neha' });
  assert.deepEqual(bookedByOf({ createdBy: 's1', createdByName: 'Neha', sourceAppointment: { createdBy: 'r1', createdByName: 'Neha' } }, roles), { team: 'Reception (direct)', name: 'Neha' });
});

test('a PCC booking: from the patient page (role kept on the booking) and from Ready for Next Phase', () => {
  // The role written at the time of booking wins, even when the login has another role today.
  assert.deepEqual(bookedByOf({ createdBy: 'm1', createdByName: 'Sakshi', bookedByRole: 'assistant_doctor' }, roles), { team: 'PCC', name: 'Sakshi' });
  assert.deepEqual(bookedByOf({ createdBy: 'p1', createdByName: 'Sakshi' }, roles), { team: 'PCC', name: 'Sakshi' });
});

test('another role is named as it is', () => {
  assert.equal(bookedByOf({ createdBy: 'a1', createdByName: 'Owner' }, roles).team, 'Admin');
  assert.equal(bookedByOf({ createdBy: 'm1', createdByName: 'Manager One' }, roles).team, 'Manager');
  assert.equal(bookedByOf({ createdBy: 'x1', createdByName: 'Boss', sourceAppointment: { createdBy: 'x1', createdByName: 'Boss' } }, roles).team, 'Super Admin');
});

test('a login that is not found any more: the place it was booked from still tells the team', () => {
  assert.deepEqual(bookedByOf({ createdBy: 'gone', createdByName: 'Old Sales', sourceAppointment: { createdBy: 'gone', createdByName: 'Old Sales' } }, roles), { team: 'Sales', name: 'Old Sales' });
  assert.deepEqual(bookedByOf({ createdBy: 'gone', createdByName: 'Old Desk' }, roles), { team: 'Reception (direct)', name: 'Old Desk' });
  // The Sales row was deleted (nothing to read): the entry's own creator is used.
  assert.deepEqual(bookedByOf({ createdBy: 's1', createdByName: 'Rahul', sourceAppointment: null }, roles), { team: 'Sales', name: 'Rahul' });
  assert.deepEqual(bookedByOf({}, new Map()), { team: 'Reception (direct)', name: '' });
});
