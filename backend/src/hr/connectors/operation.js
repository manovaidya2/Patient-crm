// How HR reads the people of the Operation system (the current CRM): which roles are its staff, and the department
// and designation each role starts with in HR. HR can change both on the person's profile.
const { ROLES, ROLE_LABELS } = require('../../constants/roles');

const DEPARTMENTS = {
  [ROLES.ADMIN]: 'Management',
  [ROLES.MANAGER]: 'Management',
  [ROLES.DOCTOR]: 'Clinical',
  [ROLES.PSYCHOLOGIST]: 'Clinical',
  [ROLES.ASSISTANT_DOCTOR]: 'PCC & Care',
  [ROLES.POST_COUNSELOR]: 'Post Counselling',
  [ROLES.RECEPTIONIST]: 'Reception',
  [ROLES.IN_TRANSIT]: 'In Transit',
  [ROLES.MEDICINE_DEPARTMENT]: 'Medicine Department',
  [ROLES.DIGITAL_MARKETING]: 'Digital Marketing',
  [ROLES.HR]: 'HR',
};
const DESIGNATIONS = {
  [ROLES.ASSISTANT_DOCTOR]: 'Patient Care Coordinator',
  [ROLES.PSYCHOLOGIST]: 'Psychologist',
  [ROLES.HR]: 'HR',
};

module.exports = {
  key: 'operation',
  name: 'Operation',
  roles: Object.keys(DEPARTMENTS),
  departmentOf: (role) => DEPARTMENTS[role] || '',
  designationOf: (role) => DESIGNATIONS[role] || ROLE_LABELS[role] || '',
  // Where this system's logins are managed (shown on the person's HR profile), and where and by whom a new one is made.
  managedAt: 'Operation > Team Members',
  loginsAt: 'Operation > Team Members',
  loginBy: 'Admin',
};
