const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES } = require('../constants/roles');
const { view, takesTasks, giverRoles } = require('./tasks');

const id = (n) => `64b000000000000000000${String(n).padStart(3, '0')}`;
const staff = { _id: id(1), name: 'Asha', role: ROLES.ASSISTANT_DOCTOR };
const manager = { _id: id(2), name: 'Meera', role: ROLES.MANAGER };
const doctor = { _id: id(3), name: 'Dr. Rao', role: ROLES.DOCTOR };
const admin = { _id: id(4), name: 'Admin', role: ROLES.ADMIN };
const later = new Date(Date.now() + 3600000);
const task = (extra = {}) => ({ _id: id(9), title: 'Call the parents', status: 'open', dueAt: later, assignee: staff._id, assigneeName: 'Asha', assigneeRole: staff.role, givenBy: doctor._id, givenByName: 'Dr. Rao', givenByRole: doctor.role, ...extra });

test('who may write down a task for themself, and who they can name as its giver', () => {
  assert.deepEqual([staff, manager, doctor, admin, null].map(takesTasks), [true, true, false, false, false]);
  assert.deepEqual(giverRoles(staff), [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR]);
  assert.deepEqual(giverRoles(manager), [ROLES.ADMIN, ROLES.DOCTOR], 'the Manager gets tasks only from the Admin and the Doctor');
});

test('a task the person added themself: the giver and the Manager check it, the person can only take it back', () => {
  const own = task({ selfAdded: true });
  const seen = (user, t = own) => { const v = view(t, user); return [v.mine, v.canCheck, v.canRemove, v.selfAdded]; };
  assert.deepEqual(seen(staff), [true, false, true, true], 'the person: no check of their own task, but they can remove it');
  assert.deepEqual(seen(doctor), [false, true, false, true], 'whoever was named as the giver checks it');
  assert.deepEqual(seen(manager), [false, true, false, true], 'the Manager always checks it');
  assert.deepEqual(seen(admin), [false, true, false, true]);
  assert.deepEqual(seen(staff, task({ selfAdded: true, status: 'done' })), [true, false, false, true], 'once done it can no longer be taken back');
  assert.deepEqual(seen(staff, task()), [true, false, false, false], 'a task given by someone else is never removed by the person');
});
