// The HR team's own logins: they are employees too.
const { HR_SYSTEM_KEY, HR_ROLES } = require('../constants');

const DESIGNATIONS = { [HR_ROLES.ADMIN]: 'HR Admin', [HR_ROLES.STAFF]: 'HR Executive' };

module.exports = {
  key: HR_SYSTEM_KEY,
  name: 'HR',
  roles: Object.keys(DESIGNATIONS),
  departmentOf: () => 'HR',
  designationOf: (role) => DESIGNATIONS[role] || '',
  managedAt: 'HR > HR Team & Access',
  loginsAt: 'HR > Roles & Access',
  loginBy: 'HR Admin',
};
