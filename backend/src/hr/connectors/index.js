// One connector per business system whose people HR keeps. HR reads another system only through its connector, so a
// new system (Marketing, Sales ...) joins HR by adding one file here and listing it below.
const operation = require('./operation');
const hr = require('./hr');
const sales = require('./sales');

const CONNECTORS = [operation, sales, hr];
const connectorOf = (key) => CONNECTORS.find((connector) => connector.key === key) || null;
const connectorOfRole = (role) => CONNECTORS.find((connector) => connector.roles.includes(role)) || null;

// Every role whose people show in HR (the Super Admin is the owner, not an employee, and has no connector).
const connectedRoles = () => CONNECTORS.flatMap((connector) => connector.roles);

// What HR starts with for a login of this role.
const describeRole = (role) => {
  const connector = connectorOfRole(role);
  if (!connector) return { system: '', systemName: '', department: '', designation: '', managedAt: '' };
  return { system: connector.key, systemName: connector.name, department: connector.departmentOf(role), designation: connector.designationOf(role), managedAt: connector.managedAt };
};
// Where the login of a role is made and by whom (login requests, "create their login" on an offer). Null for a role
// of no connected system.
const loginPlaceOf = (role) => {
  const connector = connectorOfRole(role);
  return connector ? { system: connector.key, systemName: connector.name, where: connector.loginsAt || connector.managedAt, by: connector.loginBy || 'Admin', ownerOnly: Boolean(connector.ownerOnly) } : null;
};
const systemsList = () => CONNECTORS.map(({ key, name }) => ({ key, name }));
const defaultDepartments = () => [...new Set(CONNECTORS.flatMap((connector) => connector.roles.map((role) => connector.departmentOf(role))).filter(Boolean))];

module.exports = { CONNECTORS, connectorOf, connectorOfRole, connectedRoles, describeRole, loginPlaceOf, systemsList, defaultDepartments };
