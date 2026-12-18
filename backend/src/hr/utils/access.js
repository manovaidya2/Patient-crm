// Who may do what inside HR. The Super Admin owns every business system, so they pass every HR check; the HR Admin
// runs HR; the HR role does the daily HR work.
const { HR_ROLES, HR_ROLE_LIST, HR_LEVELS } = require('../constants');
const { isSuperAdmin } = require('../../constants/platform');

// The signed-in person's level in HR, or '' when HR is not theirs to open (the Operation Admin included).
const hrLevelOf = (user) => {
  if (!user) return '';
  if (isSuperAdmin(user)) return HR_LEVELS.OWNER;
  if (user.role === HR_ROLES.ADMIN) return HR_LEVELS.ADMIN;
  if (user.role === HR_ROLES.STAFF) return HR_LEVELS.STAFF;
  return '';
};
const isHrAdminLevel = (level) => level === HR_LEVELS.OWNER || level === HR_LEVELS.ADMIN;

// HR logins: an HR Admin's login is made and changed only by the Super Admin; the HR Admin (and the Super Admin)
// make and change the HR logins. Nobody changes their own login from this list.
const canManageHrLogin = (level, targetRole) => {
  if (!HR_ROLE_LIST.includes(targetRole)) return false;
  if (level === HR_LEVELS.OWNER) return true;
  return level === HR_LEVELS.ADMIN && targetRole === HR_ROLES.STAFF;
};

// What the pages switch on and off for this level.
const permissionsOf = (level) => ({
  editEmployees: Boolean(level),
  addEmployees: Boolean(level),
  setAside: isHrAdminLevel(level), // mark a login as "not an employee"
  editSettings: isHrAdminLevel(level),
  addHrAdmin: level === HR_LEVELS.OWNER,
  addHrStaff: isHrAdminLevel(level),
});

module.exports = { hrLevelOf, isHrAdminLevel, canManageHrLogin, permissionsOf };
