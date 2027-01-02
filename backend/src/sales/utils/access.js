// Who may do what inside Sales. The Super Admin owns every business system and makes the Sales logins; the Sales
// team does the sales work. The Operation Admin and the other Operation roles are not part of the Sales system (the
// appointment sheet they share with Sales is opened by its own routes).
const { SALES_ROLE_LIST, SALES_LEVELS } = require('../constants');
const { isSuperAdmin } = require('../../constants/platform');

// The signed-in person's level in Sales, or '' when the Sales system is not theirs to open.
const salesLevelOf = (user) => {
  if (!user) return '';
  if (isSuperAdmin(user)) return SALES_LEVELS.OWNER;
  if (SALES_ROLE_LIST.includes(user.role)) return SALES_LEVELS.STAFF;
  return '';
};

// Sales logins are made and changed by the Super Admin only.
const canManageSalesLogin = (level, targetRole) => level === SALES_LEVELS.OWNER && SALES_ROLE_LIST.includes(targetRole);

// What the pages switch on and off for this level.
const permissionsOf = (level) => ({ manageLogins: level === SALES_LEVELS.OWNER });

module.exports = { salesLevelOf, canManageSalesLogin, permissionsOf };
