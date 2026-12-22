// The Sales business system (see backend/src/sales/constants.js). This file imports nothing from the app, so the
// shared role list can read it.
export const SALES_KEY = 'sales';
export const SALES_HOME = '/admin/sales';
// The stored role value stays 'sales_team' (the logins made before Sales became its own system are Sales logins).
export const SALES_ROLES = { TEAM: 'sales_team' };
export const SALES_ROLE_LIST = [SALES_ROLES.TEAM];
export const SALES_ROLE_LABELS = { [SALES_ROLES.TEAM]: 'Sales Team' };
export const isSalesLogin = (user) => SALES_ROLE_LIST.includes(user?.role);

// The appointment sheet (its own full page) and the Operation pages the Sales team works with, as before.
export const SALES_SHEET = '/sales';
// The same page opened by the Super Admin from the Sales tab (it then shows the Sales name and goes back to Sales Home).
export const SALES_SHEET_FROM_TAB = `${SALES_SHEET}?from=${SALES_KEY}`;
export const SALES_FIRST_PAGE = '/admin/appointment-management';

export const formatDay = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
