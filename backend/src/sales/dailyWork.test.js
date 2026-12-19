const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SalesAppointment = require('./sheet/models/SalesAppointment');
const { ROLES } = require('../constants/roles');
const { SALES_QUERY_TYPES, SALES_PENDING_PAGES } = require('./constants');
const door = require('./forOperation');
const { METRICS, CALL_KEYS, REPORTING_ROLES } = require('../daily/metrics');
const SUGGESTED = require('../daily/suggested');
const { QUERY_TYPES, queryTypesFor, queryTypeOf } = require('../constants/queryTypes');

const src = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(src, rel), 'utf8');
const filesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(dir, entry.name);
  if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : filesUnder(full);
  return entry.name.endsWith('.js') ? [full] : [];
});

const SALES_LINES = ['sales.booked', 'sales.calls', 'sales.notComing', 'sales.rescheduled', 'sales.dueToday'];

test('the daily report of a Sales person: the Sales lines first, then what every team has', () => {
  const lines = METRICS[ROLES.SALES_TEAM];
  assert.deepEqual(lines.slice(0, SALES_LINES.length).map((line) => line.key), SALES_LINES);
  assert.deepEqual(lines.slice(0, SALES_LINES.length).map((line) => line.label), ['Appointments booked', 'Calls to parents', 'Marked not coming', 'Appointments rescheduled', 'My bookings visiting today']);
  const rest = lines.slice(SALES_LINES.length).map((line) => line.key);
  assert.ok(rest.length > 1 && rest.every((key) => !key.startsWith('sales.')), 'the other lines are the shared ones');
  assert.equal(rest[rest.length - 1], 'phone.calls');
  assert.deepEqual(lines.find((line) => line.key === 'sales.dueToday').group, 'due');
  assert.equal(lines.find((line) => line.key === 'sales.dueToday').live, true);
  assert.ok(REPORTING_ROLES.includes(ROLES.SALES_TEAM), 'Sales still sends a daily report');
  // No other team carries a Sales line.
  for (const role of REPORTING_ROLES.filter((r) => r !== ROLES.SALES_TEAM)) assert.ok(METRICS[role].every((line) => !line.key.startsWith('sales.')), role);
});

test('Sales calls are counted in the calls headline, in the same place', () => {
  assert.deepEqual(door.SALES_CALL_LINES, ['sales.calls']);
  assert.deepEqual(CALL_KEYS.slice(0, 2), ['sales.calls', 'rec.calls']);
  assert.equal(CALL_KEYS.filter((key) => key.startsWith('sales.')).length, 1);
});

test('each Sales line reads the Sales person\'s own rows of the period', async (t) => {
  const asked = [];
  const rows = [{ _id: 'a1', appointmentCode: 'S-1', appointmentDate: '2026-12-19', createdAt: new Date('2026-12-19T05:00:00Z'), createdByName: 'Sara', status: 'active', acceptedAt: null,
    notComingAt: new Date('2026-12-19T06:00:00Z'), notComingReason: 'Out of town', rescheduledAt: new Date('2026-12-19T07:00:00Z'), rescheduledTo: '2026-12-22',
    salesCallHistory: [{ calledBy: 'u1', calledAt: new Date('2026-12-19T06:30:00Z'), status: 'not_picked', notes: 'Try again' }, { calledBy: 'u2', calledAt: new Date('2026-12-19T06:40:00Z'), status: 'connected' }] }];
  t.mock.method(SalesAppointment, 'find', (filter) => { asked.push(filter); return { select: () => ({ lean: async () => rows }) }; });
  const ctx = { user: { _id: 'u1', name: 'Sara' }, day: '2026-12-19', from: new Date('2026-12-19T00:00:00Z'), to: new Date('2026-12-19T12:00:00Z') };
  const period = { $gte: ctx.from, $lt: ctx.to };
  const run = (key) => METRICS[ROLES.SALES_TEAM].find((line) => line.key === key).run(ctx);

  const booked = await run('sales.booked');
  assert.deepEqual(asked.pop(), { createdBy: 'u1', createdAt: period });
  assert.equal(booked.length, 1);
  assert.equal(booked[0].title, 'S-1');
  assert.equal(booked[0].detail, 'Visit on 19 Dec 2026 · S-1');
  assert.equal(booked[0].tag, 'new booking');

  const calls = await run('sales.calls');
  assert.deepEqual(asked.pop(), { salesCallHistory: { $elemMatch: { calledBy: 'u1', calledAt: period } } });
  assert.equal(calls.length, 1, 'only this person\'s call');
  assert.equal(calls[0].tag, 'not picked');
  assert.equal(calls[0].cameWhat, 'Booked by Sara');
  assert.equal(calls[0].wait, null, 'a call is not a delay');

  const notComing = await run('sales.notComing');
  assert.deepEqual(asked.pop(), { notComingAt: period, notComingByName: 'Sara' });
  assert.equal(notComing[0].detail, 'Visit on 19 Dec 2026 · Out of town');

  const moved = await run('sales.rescheduled');
  assert.deepEqual(asked.pop(), { rescheduledAt: period, rescheduledByName: 'Sara' });
  assert.equal(moved[0].detail, 'Was on 19 Dec 2026 · moved to 22 Dec 2026');

  const due = await run('sales.dueToday');
  assert.deepEqual(asked.pop(), { createdBy: 'u1', appointmentDate: '2026-12-19' });
  assert.equal(due[0].tag, 'not accepted yet');
});

test('the business overview counts the bookings through the Sales door', async (t) => {
  const asked = [];
  t.mock.method(SalesAppointment, 'countDocuments', async (filter) => { asked.push(filter); return 7; });
  const range = { $gte: new Date('2026-12-01'), $lt: new Date('2026-12-08') };
  assert.equal(await door.countSalesBookings(range), 7);
  assert.deepEqual(asked, [{ createdAt: range }]);
  assert.match(read('daily/overview.js'), /countSalesBookings\(r\)/);
});

test('routine work suggested for Sales, and the query types of a Sales person', () => {
  assert.equal(SUGGESTED[ROLES.SALES_TEAM], door.SALES_ROUTINE);
  assert.deepEqual(SUGGESTED[ROLES.SALES_TEAM].map((s) => [s.label, s.kind]), [['Leads called today (outside the CRM)', 'count'], ['WhatsApp follow-ups sent', 'count'], ['Tomorrow\'s appointments checked', 'tick']]);
  assert.equal(Object.keys(SUGGESTED)[0], ROLES.SALES_TEAM, 'Sales stays first in Setup');

  assert.deepEqual(queryTypesFor(ROLES.SALES_TEAM).map((type) => type.key), ['lead', 'other']);
  assert.equal(queryTypesFor(ROLES.SALES_TEAM)[0], SALES_QUERY_TYPES[0]);
  assert.equal(queryTypeOf(ROLES.SALES_TEAM, 'lead').subject, 'Lead details');
  assert.equal(queryTypeOf(ROLES.SALES_TEAM, 'stock'), null, 'another team\'s type is not a Sales type');
  assert.ok(Object.keys(QUERY_TYPES).includes(ROLES.SALES_TEAM));
  assert.deepEqual(SALES_PENDING_PAGES, ['/admin/enquiries']);
});

test('Operation keeps no Sales list of its own: they are read from the Sales folder', () => {
  const outside = filesUnder(src).filter((file) => !file.startsWith(path.join(src, 'sales') + path.sep) && !file.endsWith('.test.js'));
  for (const file of outside) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(src, file).replace(/\\/g, '/');
    assert.ok(!/key:\s*'sales\./.test(text), `${rel} defines a Sales report line`);
    assert.ok(!/\[ROLES\.SALES_TEAM\]:\s*\[(?!\.\.\.SALES)/.test(text), `${rel} keeps a list of its own for the Sales role`);
    // Only the door, the plain constants, the routes and the model pointers are taken from the Sales folder.
    for (const [, target] of text.matchAll(/require\('([^']*\/sales\/[^']*|\.\/sales\/[^']*)'\)/g)) {
      const name = target.replace(/^.*\/sales\//, '');
      assert.ok(['forOperation', 'constants', 'routes', 'sheet/routes', 'sheet/models/SalesAppointment', 'sheet/models/SalesSheetColumn', 'utils/access', 'middleware/salesAccess'].includes(name), `${rel} requires sales/${name}`);
    }
  }
  assert.match(read('daily/metrics.js'), /const SALES = salesReportLines\(/);
  assert.match(read('daily/suggested.js'), /\[ROLES\.SALES_TEAM\]: SALES_ROUTINE/);
  assert.match(read('constants/queryTypes.js'), /\[ROLES\.SALES_TEAM\]: \[\.\.\.SALES_QUERY_TYPES, OTHER\]/);
  assert.match(read('controllers/teamPendingController.js'), /\[ROLES\.SALES_TEAM\]: SALES_PENDING_PAGES/);
});
