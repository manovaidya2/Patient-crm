// Business systems (asked 2026-11-30). Everything built so far is one business system, "Operation", whose top role is
// the Admin. Above every system sits the Super Admin: they add the business's other systems (Marketing, Sales, ...) in
// their settings and open any system from the tabs on top of the sidebar.
const { ROLES } = require('./roles');

const SUPER_ADMIN = 'superadmin';
const SUPER_ADMIN_LABEL = 'Super Admin';

// The built-in system: the whole CRM built so far. It lives in code (no database row) and cannot be renamed or removed.
const OPERATION_SYSTEM = Object.freeze({
  id: 'operation',
  key: 'operation',
  name: 'Operation',
  description: 'The current CRM: reception, sales, post counselling, In Transit, medicine, PCC & care, accounts and HR.',
  builtIn: true,
  isActive: true,
  order: -1,
});
// Keys a new system cannot take (used in page addresses and code).
const RESERVED_SYSTEM_KEYS = ['operation', 'admin', 'super', 'superadmin', 'system', 'systems', 'settings', 'api'];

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

module.exports = { SUPER_ADMIN, SUPER_ADMIN_LABEL, OPERATION_SYSTEM, RESERVED_SYSTEM_KEYS, isSuperAdmin, actAsOperationAdmin, accountRole };
