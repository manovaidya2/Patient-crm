const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROLES, ALL_ROLES, CREATABLE_ROLES, TEAM_MEMBER_ROLES, STORED_ROLES, ROLE_LABELS, MANAGER_DEPARTMENTS } = require('../constants/roles');
const { systemOfRole, apiOpenToRole, SUPER_ADMIN, BUILT_SYSTEM_KEYS } = require('../constants/platform');
const { SALES_SYSTEM_KEY, SALES_ROLES, SALES_ROLE_LIST, SALES_LEVELS, SALES_OPERATION_API } = require('./constants');
const { salesLevelOf, canManageSalesLogin, permissionsOf } = require('./utils/access');
const { readState, salesClosedFor } = require('./middleware/salesAccess');
const input = require('./utils/input');
const { describeRole, connectedRoles, loginPlaceOf, systemsList } = require('../hr/connectors');

test('the Sales role keeps its stored value and belongs to the Sales system', () => {
  assert.equal(SALES_ROLES.TEAM, ROLES.SALES_TEAM, 'old logins and old records keep working');
  assert.equal(SALES_ROLES.TEAM, 'sales_team');
  assert.ok(BUILT_SYSTEM_KEYS.includes(SALES_SYSTEM_KEY));
  assert.equal(systemOfRole(ROLES.SALES_TEAM), 'sales');
  assert.equal(systemOfRole(ROLES.RECEPTIONIST), 'operation');
  assert.equal(systemOfRole(ROLES.MANAGER), 'operation');
  assert.equal(systemOfRole(SUPER_ADMIN), 'operation');
  assert.equal(ROLE_LABELS[ROLES.SALES_TEAM], 'Sales Team');
  assert.equal(STORED_ROLES.filter((role) => role === ROLES.SALES_TEAM).length, 1, 'stored once');
});

test('Sales logins are not made in Team Members, but Sales stays in the shared tools', () => {
  assert.ok(!TEAM_MEMBER_ROLES.includes(ROLES.SALES_TEAM));
  assert.deepEqual(TEAM_MEMBER_ROLES, CREATABLE_ROLES.filter((role) => role !== ROLES.SALES_TEAM));
  // Team Chat, Enquiries, the Knowledge Library and the live connection list people by these.
  assert.ok(ALL_ROLES.includes(ROLES.SALES_TEAM) && CREATABLE_ROLES.includes(ROLES.SALES_TEAM));
  assert.ok(MANAGER_DEPARTMENTS.includes(ROLES.SALES_TEAM), 'the Manager still covers the Sales sheet');
});

test('a Sales login reaches its own system, its login and the listed parts of Operation only', () => {
  const open = (url) => apiOpenToRole(ROLES.SALES_TEAM, url);
  for (const url of ['/api/sales', '/api/sales/me', '/api/auth/me', '/api/sales-sheet/appointments?date=2026-12-19', '/api/patients', '/api/patients/abc', '/api/appointments-board/x',
    '/api/reception/desk', '/api/tasks/counts', '/api/schedule/reminders', '/api/daily/me', '/api/enquiries/notifications', '/api/team-chat/unread', '/api/knowledge', '/api/speech', '/api/hr/self/today']) {
    assert.equal(open(url), true, url);
  }
  for (const url of ['/api/users', '/api/hr/employees', '/api/hr', '/api/hr/selfish', '/api/platform/systems', '/api/accounts/overview', '/api/medicine-jobs', '/api/purchase-orders', '/api/invoices',
    '/api/advice/unread-count', '/api/worksheet', '/api/salesx', '/api/patientsx']) {
    assert.equal(open(url), false, url);
  }
  // Operation's people are not narrowed, and HR stays inside HR.
  assert.equal(apiOpenToRole(ROLES.RECEPTIONIST, '/api/sales-sheet/management'), true);
  assert.equal(apiOpenToRole(ROLES.ADMIN, '/api/sales/team'), true, 'the route itself refuses the Admin');
  assert.equal(apiOpenToRole('hr_staff', '/api/sales-sheet'), false);
  assert.equal(apiOpenToRole('hr_staff', '/api/sales'), false);
});

test('only the Super Admin manages Sales logins', () => {
  const superAdmin = { role: ROLES.ADMIN, isSuperAdmin: true };
  assert.equal(salesLevelOf(superAdmin), SALES_LEVELS.OWNER);
  assert.equal(salesLevelOf({ role: SUPER_ADMIN }), SALES_LEVELS.OWNER);
  assert.equal(salesLevelOf({ role: ROLES.SALES_TEAM }), SALES_LEVELS.STAFF);
  for (const role of [ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST, 'hr_admin']) assert.equal(salesLevelOf({ role }), '', role);
  assert.equal(salesLevelOf(null), '');
  assert.equal(canManageSalesLogin(SALES_LEVELS.OWNER, ROLES.SALES_TEAM), true);
  assert.equal(canManageSalesLogin(SALES_LEVELS.STAFF, ROLES.SALES_TEAM), false);
  assert.equal(canManageSalesLogin(SALES_LEVELS.OWNER, ROLES.RECEPTIONIST), false, 'never an Operation login');
  assert.equal(canManageSalesLogin('', ROLES.SALES_TEAM), false);
  assert.deepEqual(permissionsOf(SALES_LEVELS.OWNER), { manageLogins: true });
  assert.deepEqual(permissionsOf(SALES_LEVELS.STAFF), { manageLogins: false });
});

test('Sales is on unless the Super Admin hides it', async () => {
  assert.equal(readState(null).on, true, 'not added as a tab yet: the team keeps working');
  assert.equal(readState(null).added, false);
  assert.equal(readState({ name: 'Sales', isActive: true }).on, true);
  assert.deepEqual({ on: readState({ name: 'Sales', isActive: false }).on, added: readState({ name: 'Sales', isActive: false }).added }, { on: false, added: true });
  // Nobody but a Sales login is ever asked (no database read for them).
  assert.equal(await salesClosedFor({ role: ROLES.RECEPTIONIST }, '/api/patients'), false);
  assert.equal(await salesClosedFor({ role: ROLES.ADMIN }, '/api/sales/team'), false);
  assert.equal(await salesClosedFor(null, '/api/patients'), false);
  // A Sales login's own login routes are never closed.
  assert.equal(await salesClosedFor({ role: ROLES.SALES_TEAM }, '/api/auth/me'), false);
  assert.equal(await salesClosedFor({ role: ROLES.SALES_TEAM }, '/api/auth'), false);
});

test('login form values are cleaned', () => {
  assert.equal(input.text('  Asha   Rao  ', 100), 'Asha Rao');
  assert.equal(input.email(' Asha@Example.IN '), 'asha@example.in');
  assert.equal(input.email('not-an-email'), undefined);
  assert.equal(input.phone(''), '');
  assert.equal(input.phone('98765 43210'), '98765 43210');
  assert.equal(input.phone('12'), undefined);
});

test('HR reads Sales people from the Sales system', () => {
  assert.deepEqual(describeRole(ROLES.SALES_TEAM), { system: 'sales', systemName: 'Sales', department: 'Sales', designation: 'Sales Team', managedAt: 'Sales > Team & Access' });
  assert.ok(connectedRoles().includes(ROLES.SALES_TEAM), 'a Sales login still has its Start / End of the day');
  assert.equal(connectedRoles().filter((role) => role === ROLES.SALES_TEAM).length, 1, 'in one system only');
  assert.deepEqual(systemsList().map((system) => system.key), ['operation', 'sales', 'hr']);
  assert.deepEqual(loginPlaceOf(ROLES.SALES_TEAM), { system: 'sales', systemName: 'Sales', where: 'Sales > Team & Access', by: 'Super Admin', ownerOnly: true });
  assert.deepEqual(loginPlaceOf(ROLES.RECEPTIONIST), { system: 'operation', systemName: 'Operation', where: 'Operation > Team Members', by: 'Admin', ownerOnly: false });
  assert.equal(loginPlaceOf('hr_staff').where, 'HR > Roles & Access');
  assert.equal(loginPlaceOf(''), null);
});

// A route file that names the Sales role must be inside the list of Operation API a Sales login may call; otherwise
// the page that uses it would be refused for the Sales team. (Reads the route files as text: no database, no server.)
test('every Operation route file that names the Sales role is reachable by a Sales login', () => {
  const root = path.join(__dirname, '..', '..');
  const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const names = Object.fromEntries([...server.matchAll(/const (\w+) = require\('(\.\/src\/[^']+)'\)/g)].map((m) => [m[1], m[2]]));
  const mounts = [...server.matchAll(/app\.use\('(\/api\/[^']+)',\s*(?:require\('([^']+)'\)|(\w+))\)/g)].map((m) => ({ base: m[1], file: m[2] || names[m[3]] }));
  assert.ok(mounts.length > 40 && mounts.every((mount) => mount.file), 'the mounts were read');
  const named = mounts.filter(({ file }) => !file.includes('/src/sales/') && !file.includes('/src/hr/'))
    .filter(({ file }) => /SALES_TEAM|sales_team|ALL_ROLES/.test(fs.readFileSync(path.join(root, `${file}.js`), 'utf8')))
    .map(({ base }) => base);
  assert.ok(named.includes('/api/sales-sheet') && named.includes('/api/patients') && named.includes('/api/team-chat'), 'the check sees the routes that name Sales');
  for (const base of named) assert.ok(SALES_OPERATION_API.includes(base), `${base} names the Sales role but is not in SALES_OPERATION_API`);
});

test('the Sales role list is the only thing that makes a login a Sales login', () => {
  assert.deepEqual(SALES_ROLE_LIST, ['sales_team']);
  assert.ok(SALES_OPERATION_API.every((base) => base.startsWith('/api/') && !base.endsWith('/')));
});
