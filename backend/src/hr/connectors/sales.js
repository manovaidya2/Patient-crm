// How HR reads the people of the Sales system (its own business system since 2026-12-19; before that its people were
// read with Operation's). The role keeps its stored value, so a Sales person stays the same person in HR.
const { SALES_SYSTEM_KEY, SALES_ROLE_LIST, SALES_ROLE_LABELS } = require('../../sales/constants');

module.exports = {
  key: SALES_SYSTEM_KEY,
  name: 'Sales',
  roles: SALES_ROLE_LIST,
  departmentOf: () => 'Sales',
  designationOf: (role) => SALES_ROLE_LABELS[role] || '',
  // Where this system's logins are managed (shown on the person's HR profile), and where and by whom a new one is made.
  managedAt: 'Sales > Team & Access',
  loginsAt: 'Sales > Team & Access',
  loginBy: 'Super Admin',
  // Only the Super Admin makes a Sales login (not the HR Admin, not the Operation Admin).
  ownerOnly: true,
};
