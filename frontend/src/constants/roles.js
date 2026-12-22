import { HR_ROLE_LIST, HR_HOME } from '../hr/constants.js';
import { SALES_ROLE_LIST } from '../sales/constants.js';

export const ROLES = {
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

// The staff roles of the CRM. The Sales Team role belongs to the Sales business system (src/sales): its logins are made
// by the Super Admin there, so Team Members uses TEAM_MEMBER_ROLES below.
export const CREATABLE_ROLES = [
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

// The roles the Admin makes and changes in Team Members (admin itself is seeded, not created here).
export const TEAM_MEMBER_ROLES = CREATABLE_ROLES.filter((role) => !SALES_ROLE_LIST.includes(role));

// Roles no longer in use (kept so old records still show who did the work). Family sessions are done by the PCC; the
// HR system was taken out of this CRM (2026-12-08).
export const RETIRED_ROLES = [ROLES.PSYCHOLOGIST, ROLES.HR];

export const ROLE_LABELS = {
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
};

// The Manager covers five departments (In Transit, Reception, PCC, Sales Team, Medicine Department): their work, edits,
// cancellations and notifications, never deleting. Inside those pages the Manager acts like the Admin.
export const ADMIN_LIKE_ROLES = [ROLES.ADMIN, ROLES.MANAGER];
export const MANAGER_DEPARTMENTS = [ROLES.IN_TRANSIT, ROLES.RECEPTIONIST, ROLES.ASSISTANT_DOCTOR, ROLES.SALES_TEAM, ROLES.MEDICINE_DEPARTMENT];
export const isAdminLike = (userOrRole) => ADMIN_LIKE_ROLES.includes(typeof userOrRole === 'string' ? userOrRole : userOrRole?.role);
// True when `roles` lets this user act. The Manager acts where one of their departments may.
export const roleAllowed = (roles = [], userOrRole) => {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role;
  return roles.includes(role) || (role === ROLES.MANAGER && roles.some((r) => MANAGER_DEPARTMENTS.includes(r)));
};

// Roles that can open All Patients / Patient Details (the PCC is scoped to assigned patients by the backend)
export const PATIENT_ACCESS_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR, ROLES.DOCTOR, ROLES.RECEPTIONIST, ROLES.IN_TRANSIT];
export const ADMIN_LAYOUT_ROLES = [...PATIENT_ACCESS_ROLES, ROLES.MEDICINE_DEPARTMENT, ROLES.DIGITAL_MARKETING, ROLES.SALES_TEAM];

// Roles allowed to assign/reassign a patient's PCC
// Who may change a patient's PCC: the Admin, the Manager, the Doctor and In Transit (a new patient gets one automatically).
export const ASSIGN_DOCTOR_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.IN_TRANSIT];
// Who picks the PCC by hand at "Schedule explanation & assign PCC" (user, 2026-12-17): only the Admin; for In Transit
// and everyone else it is automatic (same as the server, PCC_PICK_ROLES).
export const PCC_PICK_ROLES = [ROLES.ADMIN];
// Who gives a patient to another PCC from the patient details page (user, 2026-12-17): those who could, and a PCC too
// (any approved patient). Still-open work moves to the new PCC (server: utils/pccHandover.js).
export const PATIENT_PCC_CHANGE_ROLES = [...ASSIGN_DOCTOR_ROLES, ROLES.ASSISTANT_DOCTOR];

// Teams that keep a day's log and send daily reports: "My work today" (src/daily) is their page in place of "My day".
export const DAILY_WORK_ROLES = [ROLES.SALES_TEAM, ROLES.RECEPTIONIST, ROLES.POST_COUNSELOR, ROLES.IN_TRANSIT, ROLES.MEDICINE_DEPARTMENT, ROLES.ASSISTANT_DOCTOR];
export const myWorkPage = (role) => (DAILY_WORK_ROLES.includes(role) ? '/admin/daily-work' : '/admin/my-day');

// Where a user lands right after logging in
export const getDefaultRoute = (role) => {
  // The HR system's own logins (HR Admin, HR) work only inside HR.
  if (role === 'hr_admin') return `${HR_HOME}/control-room`;
  if (HR_ROLE_LIST.includes(role)) return HR_HOME;
  if (role === ROLES.SALES_TEAM) return '/admin/appointment-management';
  if (role === ROLES.RECEPTIONIST) return '/admin';
  if (role === ROLES.ADMIN) return '/admin';
  if (role === ROLES.DOCTOR) return '/admin';
  if (role === ROLES.MANAGER) return '/admin';
  // Roles without a dashboard land on their open work.
  if ([ROLES.MEDICINE_DEPARTMENT, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR].includes(role)) return myWorkPage(role);
  if (role === ROLES.DIGITAL_MARKETING) return '/admin/digital-marketing';
  if (PATIENT_ACCESS_ROLES.includes(role)) return '/admin/patients';
  return '/dashboard';
};
