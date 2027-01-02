// Business systems (asked 2026-11-30). Everything built so far is one business system, "Operation", whose top role is
// the Admin. Above every system sits the Super Admin: they add the business's other systems (Marketing, Sales, ...) in
// their settings and open any system from the tabs on top of the sidebar.
const { ROLES } = require('./roles');
const { HR_SYSTEM_KEY, HR_ROLE_LIST } = require('../hr/constants');
const { SALES_SYSTEM_KEY, SALES_ROLE_LIST, SALES_OPERATION_API } = require('../sales/constants');

const SUPER_ADMIN = 'superadmin';
const SUPER_ADMIN_LABEL = 'Super Admin';

// The built-in system: the whole CRM built so far. It lives in code (no database row) and cannot be renamed or removed.
const OPERATION_SYSTEM = Object.freeze({
  id: 'operation',
  key: 'operation',
  name: 'Operation',
  description: 'The current CRM: reception, post counselling, In Transit, medicine, PCC & care, and accounts.',
  builtIn: true,
  isActive: true,
  order: -1,
});
// Keys a new system cannot take (used in page addresses and code).
const RESERVED_SYSTEM_KEYS = ['operation', 'admin', 'super', 'superadmin', 'system', 'systems', 'settings', 'api'];

// The systems built in code besides Operation, each with its own roles. A person with one of these roles works only
// inside that system; every other role belongs to Operation. The Super Admin is above all of them.
const SYSTEM_ROLES = { [HR_SYSTEM_KEY]: HR_ROLE_LIST, [SALES_SYSTEM_KEY]: SALES_ROLE_LIST };
// The parts of Operation a system's people still work with (Sales: the appointment sheet it shares with Reception, the
// patient list, Team Chat ...). HR has none.
const SYSTEM_OPERATION_API = { [SALES_SYSTEM_KEY]: SALES_OPERATION_API };
// What belongs to no single system: the Performance scorecards (src/performance) are a layer over all of them, so the
// logins of every system reach them (HR runs the role cards with the Admin and the Manager).
const SHARED_API = ['/api/performance'];
const BUILT_SYSTEM_KEYS = Object.keys(SYSTEM_ROLES);
const systemOfRole = (role) => BUILT_SYSTEM_KEYS.find((key) => SYSTEM_ROLES[key].includes(role)) || OPERATION_SYSTEM.key;
// The API a role may call: Operation's people everything that is not another system's; another system's people only
// their own system (/api/<key>), their login (/api/auth) and the parts of Operation listed for their system. Each
// route still checks the role itself.
const apiOpenToRole = (role, url) => {
  const path = String(url || '').split('?')[0];
  const under = (base) => path === base || path.startsWith(`${base}/`);
  const system = systemOfRole(role);
  if (system === OPERATION_SYSTEM.key) return true;
  return under(`/api/${system}`) || under('/api/auth') || SHARED_API.some(under) || (SYSTEM_OPERATION_API[system] || []).some(under);
};

const isSuperAdmin = (user) => Boolean(user && (user.role === SUPER_ADMIN || user.$locals?.isSuperAdmin || user.isSuperAdmin === true));

// Inside the Operation system the Super Admin works as its Admin, so every Admin check (route, page, button) lets them
// through without each check knowing about the Super Admin. This changes only the signed-in copy of the account for
// this request: the stored role stays 'superadmin' (the path is unmarked, so even a save of this document never
// writes it).
const actAsOperationAdmin = (user) => {
  if (!user || user.role !== SUPER_ADMIN) return user;
  if (user.$locals) user.$locals.isSuperAdmin = true;
  else user.isSuperAdmin = true;
  user.role = ROLES.ADMIN;
  if (typeof user.unmarkModified === 'function') user.unmarkModified('role');
  return user;
};

// The role to show and record for a signed-in user ('superadmin' for the Super Admin, who works as the Admin).
const accountRole = (user) => (isSuperAdmin(user) ? SUPER_ADMIN : user?.role);

module.exports = { SUPER_ADMIN, SUPER_ADMIN_LABEL, OPERATION_SYSTEM, RESERVED_SYSTEM_KEYS, BUILT_SYSTEM_KEYS, systemOfRole, apiOpenToRole, isSuperAdmin, actAsOperationAdmin, accountRole };
