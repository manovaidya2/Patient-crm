// Business systems (asked 2026-11-30; see backend/src/constants/platform.js). Everything built so far is one system,
// "Operation", whose top role is the Admin. The Super Admin sits above every system and opens them from the tabs on
// top of the sidebar.
import { ROLES } from './roles.js';

export const SUPER_ADMIN = 'superadmin';
export const OPERATION_KEY = 'operation';
// Shown before the list comes from the server.
export const OPERATION_SYSTEM = { id: OPERATION_KEY, key: OPERATION_KEY, name: 'Operation', builtIn: true, isActive: true };

export const isSuperAdmin = (user) => Boolean(user?.isSuperAdmin);
// A login of another business system (HR ...) carries that system's code name and works only inside it. Everyone
// else, the Super Admin included, works in Operation.
export const worksInOperation = (user) => !user?.system || user.system === OPERATION_KEY || Boolean(user.isSuperAdmin);

// The Super Admin's session works as the Operation Admin: every page, menu and button that checks for the Admin opens
// for them. Their real account role stays in accountRole.
export const toSessionUser = (user) => {
  if (!user || !(user.role === SUPER_ADMIN || user.isSuperAdmin)) return user;
  return { ...user, role: ROLES.ADMIN, accountRole: SUPER_ADMIN, isSuperAdmin: true, roleLabel: user.roleLabel || 'Super Admin' };
};

// The system's code name from its name, the same way the server makes it ("Digital Marketing" -> "digital-marketing").
export const keyFromName = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  .replace(/^[^a-z]+/, '').slice(0, 40).replace(/-+$/, '');
