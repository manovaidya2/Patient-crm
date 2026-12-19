// Central list of roles used across the CRM.
// ADMIN is created only via the seed script, never via the API.
const ROLES = {
  ADMIN: 'admin',
  MANAGER: 'manager',
  POST_COUNSELOR: 'post_counselor',
  ASSISTANT_DOCTOR: 'assistant_doctor',
  DOCTOR: 'doctor',
  PSYCHOLOGIST: 'psychologist',
  MEDICINE_DEPARTMENT: 'medicine_department',
  IN_TRANSIT: 'in_transit',
  DIGITAL_MARKETING: 'digital_marketing',
  SALES_TEAM: 'sales_team',
  RECEPTIONIST: 'receptionist',
  HR: 'hr',
};

// The staff roles of the CRM: everyone who uses its shared tools (Team Chat, Enquiries, the Knowledge Library).
// The Sales Team role is in this list for those tools, but it belongs to the Sales business system (src/sales): its
// logins are made by the Super Admin there, not in Team Members (see TEAM_MEMBER_ROLES below).
const CREATABLE_ROLES = [
  ROLES.MANAGER,
  ROLES.POST_COUNSELOR,
  ROLES.ASSISTANT_DOCTOR,
  ROLES.DOCTOR,
  ROLES.MEDICINE_DEPARTMENT,
  ROLES.IN_TRANSIT,
  ROLES.DIGITAL_MARKETING,
  ROLES.SALES_TEAM,
  ROLES.RECEPTIONIST,
];

const ALL_ROLES = [ROLES.ADMIN, ...CREATABLE_ROLES];
// Roles no longer in use. Existing accounts keep the value so old records still show who did the work,
// but these accounts cannot sign in and no new account can get the role. Family sessions now belong to the PCC;
// the HR system was taken out of this CRM (2026-12-08; its records stay in the database).
const RETIRED_ROLES = [ROLES.PSYCHOLOGIST, ROLES.HR];
const isRetiredRole = (role) => RETIRED_ROLES.includes(role);
// What a retired-role account is told when it tries to sign in.
const RETIRED_ROLE_MESSAGES = {
  [ROLES.PSYCHOLOGIST]: 'The Psychologist role has been retired. Family sessions are now done by the PCC. Ask the admin to give your account a new role.',
  [ROLES.HR]: 'The HR system has been removed from this CRM. Ask the admin to give your account a new role.',
};
const retiredRoleMessage = (role) => RETIRED_ROLE_MESSAGES[role] || 'This role has been retired. Ask the admin to give your account a new role.';
// The HR business system has its own roles (HR Admin, HR). They are not Operation roles: its code is in src/hr.
const { HR_ROLE_LIST, HR_ROLE_LABELS } = require('../hr/constants');
// The Sales business system (src/sales): its role keeps the stored value 'sales_team'.
const { SALES_ROLE_LIST, SALES_ROLE_LABELS } = require('../sales/constants');
// The roles the Operation Admin makes and changes in Team Members: the staff roles that are not another system's.
const TEAM_MEMBER_ROLES = CREATABLE_ROLES.filter((role) => !SALES_ROLE_LIST.includes(role));
// Every value a stored user may carry (active roles + retired ones + the roles of the other business systems).
const STORED_ROLES = [...new Set([...ALL_ROLES, ...RETIRED_ROLES, ...HR_ROLE_LIST, ...SALES_ROLE_LIST])];

// Roles that can open All Patients / Patient Details and see every patient, same as Admin.
const PATIENT_FULL_ACCESS_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.RECEPTIONIST, ROLES.IN_TRANSIT];

// The PCC (assistant_doctor) can also open those pages, but only for patients assigned to them.
const PATIENT_ACCESS_ROLES = [...PATIENT_FULL_ACCESS_ROLES, ROLES.ASSISTANT_DOCTOR];

// Roles allowed to assign/reassign a patient's Assistant Doctor and Psychologist.
// Who may change a patient's PCC (asked 2026-11-27): the Admin, the Manager, the Doctor and In Transit. A new patient
// gets one automatically at "Schedule explanation & assign PCC" (fewest patients, utils/pccWorkload.js).
const ASSIGN_DOCTOR_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.IN_TRANSIT];
// Who picks the PCC by hand at "Schedule explanation & assign PCC" in the purchase order flow (user, 2026-12-17): only
// the Admin (the Super Admin works as one). For everyone else, In Transit too, it is automatic: the patient's own PCC,
// or for a patient without one the PCC with the fewest patients (utils/pccWorkload.js).
const PCC_PICK_ROLES = [ROLES.ADMIN];
// Who gives a patient to another PCC from the patient details page (user, 2026-12-17): those above, and a PCC too (any
// approved patient). What is still to be done for the patient moves to the new PCC (utils/pccHandover.js).
const PATIENT_PCC_CHANGE_ROLES = [...ASSIGN_DOCTOR_ROLES, ROLES.ASSISTANT_DOCTOR];

// The Manager works like the Admin everywhere (sees and fills every role's work), except deleting anything and
// reading other people's private Team Chat - those stay with the Admin only.
const ADMIN_LIKE_ROLES = [ROLES.ADMIN, ROLES.MANAGER];
// The departments the Manager covers: anything their staff can do (and correct or cancel), the Manager can do too,
// with their notifications and pending work. Nothing that belongs only to the Admin (settings, deleting).
const MANAGER_DEPARTMENTS = [ROLES.IN_TRANSIT, ROLES.RECEPTIONIST, ROLES.ASSISTANT_DOCTOR, ROLES.SALES_TEAM, ROLES.MEDICINE_DEPARTMENT];
const isAdminLike = (userOrRole) => ADMIN_LIKE_ROLES.includes(typeof userOrRole === 'string' ? userOrRole : userOrRole?.role);

const ROLE_LABELS = {
  [ROLES.ADMIN]: 'Admin',
  [ROLES.MANAGER]: 'Manager',
  [ROLES.POST_COUNSELOR]: 'Post Counselor',
  [ROLES.ASSISTANT_DOCTOR]: 'PCC (Patient Care Coordinator)', // role key stays assistant_doctor
  [ROLES.DOCTOR]: 'Doctor',
  [ROLES.PSYCHOLOGIST]: 'Psychologist (retired role)',
  [ROLES.MEDICINE_DEPARTMENT]: 'Medicine Department',
  [ROLES.IN_TRANSIT]: 'In Transit',
  [ROLES.DIGITAL_MARKETING]: 'Digital Marketing',
  [ROLES.SALES_TEAM]: 'Sales Team',
  [ROLES.RECEPTIONIST]: 'Receptionist',
  [ROLES.HR]: 'HR (retired role)',
  ...HR_ROLE_LABELS,
  ...SALES_ROLE_LABELS,
};

module.exports = {
  ROLES,
  CREATABLE_ROLES,
  TEAM_MEMBER_ROLES,
  ALL_ROLES,
  RETIRED_ROLES,
  isRetiredRole,
  retiredRoleMessage,
  STORED_ROLES,
  ROLE_LABELS,
  PATIENT_FULL_ACCESS_ROLES,
  PATIENT_ACCESS_ROLES,
  ASSIGN_DOCTOR_ROLES,
  PCC_PICK_ROLES,
  PATIENT_PCC_CHANGE_ROLES,
  ADMIN_LIKE_ROLES,
  isAdminLike,
  MANAGER_DEPARTMENTS,
};
