const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROLES } = require('../../constants/roles');
const { canWriteSalesRow, openSalesRowFilter, serializeRow } = require('../sheet/service');
const forOperation = require('../forOperation');
const connector = require('../connectors/operation');

const SRC = path.join(__dirname, '..', '..');
const BACKEND = path.join(SRC, '..');
const filesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(dir, entry.name);
  if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : filesUnder(full);
  return entry.name.endsWith('.js') ? [full] : [];
});
const requiresOf = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/require\('([^']+)'\)/g)].map((match) => match[1]);
const rel = (file) => path.relative(SRC, file).split(path.sep).join('/');
const isTest = (file) => file.endsWith('.test.js');

// The Sales sheet is its own code. These two checks read the files as text (no database, no server), so a later change
// that reaches across the two systems some other way fails here and is seen.
test('the Sales sheet reaches Operation only through its connector', () => {
  const sheetDir = path.join(__dirname);
  const files = filesUnder(sheetDir).filter((file) => !isTest(file));
  assert.ok(files.length >= 5, 'the sheet files were read');
  for (const file of files) {
    for (const target of requiresOf(file).filter((name) => name.startsWith('.'))) {
      const resolved = rel(path.resolve(path.dirname(file), target));
      const allowed = resolved.startsWith('sales/sheet/') // its own files
        || resolved === 'sales/connectors/operation' // the one door to Operation
        || resolved.startsWith('middleware/') || resolved.startsWith('constants/'); // shared by every system
      assert.ok(allowed, `${rel(file)} requires ${resolved}: Operation is reached through sales/connectors/operation.js`);
    }
  }
});

test('Operation reaches the Sales sheet only through forOperation and the two model pointers', () => {
  const doors = ['models/SalesAppointment.js', 'models/SalesSheetColumn.js'];
  const outside = filesUnder(SRC).filter((file) => !rel(file).startsWith('sales/') && !isTest(file));
  assert.ok(outside.length > 150, 'the rest of the backend was read');
  for (const file of outside) {
    for (const target of requiresOf(file).filter((name) => name.startsWith('.'))) {
      const resolved = rel(path.resolve(path.dirname(file), target));
      if (!resolved.startsWith('sales/sheet')) continue;
      assert.ok(doors.includes(rel(file)), `${rel(file)} requires ${resolved}: use sales/forOperation.js`);
    }
  }
  // The pointers give the very same models (one registration, old and new code see the same rows).
  assert.equal(require('../../models/SalesAppointment'), require('./models/SalesAppointment'));
  assert.equal(require('../../models/SalesSheetColumn'), require('./models/SalesSheetColumn'));
  // server.js mounts the sheet's routes; nothing else in it touches the sheet.
  const server = fs.readFileSync(path.join(BACKEND, 'server.js'), 'utf8');
  assert.deepEqual([...server.matchAll(/require\('\.\/src\/sales\/sheet\/([^']+)'\)/g)].map((match) => match[1]), ['routes']);
});

test('the Sales sheet and Appointment Management share one address without sharing a route', () => {
  const routesOf = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/^router\.(get|post|put|patch|delete)\('([^']+)'/gm)].map((match) => `${match[1].toUpperCase()} ${match[2]}`);
  const sales = routesOf(path.join(__dirname, 'routes.js'));
  const reception = routesOf(path.join(SRC, 'routes', 'appointmentManagementRoutes.js'));
  assert.equal(sales.length, 18);
  assert.equal(reception.length, 31);
  assert.deepEqual(sales.filter((route) => reception.includes(route)), []);
  assert.ok(sales.every((route) => /^\w+ \/(columns|appointments)(\/|$)/.test(route)), 'the sheet owns /columns and /appointments');
  assert.ok(reception.every((route) => !/^\w+ \/(columns|appointments)(\/|$)/.test(route)), 'Reception owns the rest');
  // Both are mounted at /api/sales-sheet, the sheet first.
  const server = fs.readFileSync(path.join(BACKEND, 'server.js'), 'utf8');
  const mounts = [...server.matchAll(/app\.use\('\/api\/sales-sheet',\s*([^)]+\)?)\)/g)].map((match) => match[1]);
  assert.deepEqual(mounts, ["require('./src/sales/sheet/routes')", 'appointmentManagementRoutes']);
});

// Runs the role checks of a route (everything between the login check and the handler) for a signed-in role.
const passes = (method, routePath, role) => {
  const router = require('./routes');
  const layer = router.stack.find((item) => item.route?.path === routePath && item.route.methods[method.toLowerCase()]);
  assert.ok(layer, `${method} ${routePath} exists`);
  const checks = layer.route.stack.slice(1, -1).map((item) => item.handle);
  const req = { user: { role }, method };
  return checks.every((check) => { let ok = false; check(req, { status: () => ({ json: () => {} }) }, () => { ok = true; }); return ok; });
};

test('a Manager reopens a not-coming row but never deletes one', () => {
  const reopen = '/appointments/:id/not-coming';
  for (const role of [ROLES.ADMIN, ROLES.MANAGER, ROLES.SALES_TEAM, ROLES.RECEPTIONIST]) assert.equal(passes('DELETE', reopen, role), true, role);
  assert.equal(passes('DELETE', reopen, ROLES.DOCTOR), false);
  assert.equal(passes('POST', reopen, ROLES.MANAGER), true, 'marking it was always open to the Manager');
  // Deleting a row stays closed to the Manager and to Sales.
  assert.equal(passes('DELETE', '/appointments/:id', ROLES.MANAGER), false);
  assert.equal(passes('DELETE', '/appointments/:id', ROLES.SALES_TEAM), false);
  assert.equal(passes('DELETE', '/appointments/:id', ROLES.RECEPTIONIST), true);
  // Every other route still starts with the sheet's own check.
  assert.equal(passes('GET', '/appointments', ROLES.MANAGER), true);
  assert.equal(passes('GET', '/appointments', ROLES.DOCTOR), false);
  assert.equal(passes('POST', '/appointments/:id/accept', ROLES.RECEPTIONIST), false);
});

test('who may change a Sales row from the appointment form', () => {
  const me = '507f1f77bcf86cd799439011';
  const open = { createdBy: me, status: 'active', acceptedAt: null };
  const sales = { _id: me, role: ROLES.SALES_TEAM };
  assert.equal(canWriteSalesRow(open, sales), true);
  assert.equal(canWriteSalesRow({ ...open, createdBy: 'another' }, sales), false, 'only the person who added it');
  assert.equal(canWriteSalesRow({ ...open, acceptedAt: new Date() }, sales), false, 'not after it is confirmed');
  assert.equal(canWriteSalesRow({ ...open, status: 'not_coming' }, sales), false);
  assert.equal(canWriteSalesRow({ ...open, createdBy: 'another' }, { _id: 'r', role: ROLES.RECEPTIONIST }), true, 'Reception, while it is open');
  assert.equal(canWriteSalesRow({ ...open, acceptedAt: new Date() }, { _id: 'r', role: ROLES.RECEPTIONIST }), false);
  for (const role of [ROLES.ADMIN, ROLES.MANAGER]) assert.equal(canWriteSalesRow({ ...open, acceptedAt: new Date(), status: 'rescheduled' }, { _id: 'a', role }), true, role);
  assert.equal(canWriteSalesRow(open, { _id: 'd', role: ROLES.DOCTOR }), false);
  assert.deepEqual(openSalesRowFilter(sales), { status: 'active', acceptedAt: null });
  assert.deepEqual(openSalesRowFilter({ role: ROLES.RECEPTIONIST }), { status: 'active', acceptedAt: null });
  assert.deepEqual(openSalesRowFilter({ role: ROLES.ADMIN }), {});
  assert.deepEqual(openSalesRowFilter({ role: ROLES.MANAGER }), {});
});

test('a Sales row carries what its reader may do with it', () => {
  const me = '507f1f77bcf86cd799439011';
  const row = { _id: me, appointmentDate: '2026-12-21', values: new Map([['a', 'b']]), createdBy: me, createdByName: 'Sara', status: 'active', acceptedAt: null, createdAt: new Date() };
  const mine = serializeRow(row, { _id: me, role: ROLES.SALES_TEAM });
  assert.deepEqual([mine.canEdit, mine.canAccept, mine.canReschedule, mine.canMarkNotComing, mine.canDelete], [true, true, true, true, false], 'the Sales person never deletes');
  const others = serializeRow(row, { _id: 'someone-else', role: ROLES.SALES_TEAM });
  assert.deepEqual([others.canEdit, others.canAccept, others.canReschedule, others.canMarkNotComing, others.canDelete], [false, false, false, false, false]);
  const confirmed = serializeRow({ ...row, acceptedAt: new Date() }, { _id: me, role: ROLES.SALES_TEAM });
  assert.deepEqual([confirmed.canEdit, confirmed.canAccept, confirmed.canReschedule, confirmed.canMarkNotComing], [false, false, false, false], 'a confirmed row is worked in Appointment Management');
  const reception = serializeRow({ ...row, acceptedAt: new Date() }, { _id: 'r', role: ROLES.RECEPTIONIST });
  assert.deepEqual([reception.canEdit, reception.canReschedule], [false, true]);
  assert.equal(mine.appointmentCode, `APT-${me.slice(-8).toUpperCase()}`);
  assert.deepEqual(mine.values, { a: 'b' });
});

test('the two doors between Sales and Operation give what each side uses', () => {
  assert.deepEqual(Object.keys(forOperation).sort(), ['SALES_CALL_LINES', 'SALES_ROUTINE', 'canWriteSalesRow', 'cancelConfirmation', 'cleanSalesValues', 'countSalesBookings', 'moveSalesAppointment', 'openSalesRowFilter', 'salesReportLines', 'serializeSalesRow']);
  for (const name of ['addToAppointmentManagement', 'removeFromAppointmentManagement', 'receiptsOfAccounts', 'recordAdvance', 'activeBank', 'applyExistingPatient', 'recordAudit', 'emitDateChanged', 'cleanColumnValue']) {
    assert.equal(typeof connector[name], 'function', name);
  }
});
