// The HR business system (asked 2026-12-09): its own tab under the Super Admin, its own Admin and its own HR role.
// All HR code lives in this folder; the shared files only mount it.
// This file needs nothing from the rest of the app, so the shared role and platform lists can read it.
const HR_SYSTEM_KEY = 'hr';

// New role keys. The old 'hr' role stays retired (it belonged to the HR pages taken out on 2026-12-08).
const HR_ROLES = { ADMIN: 'hr_admin', STAFF: 'hr_staff' };
const HR_ROLE_LIST = [HR_ROLES.ADMIN, HR_ROLES.STAFF];
const HR_ROLE_LABELS = { [HR_ROLES.ADMIN]: 'HR Admin', [HR_ROLES.STAFF]: 'HR' };

// Who a signed-in person is inside HR. The Super Admin is above the HR Admin in every check.
const HR_LEVELS = { OWNER: 'owner', ADMIN: 'admin', STAFF: 'staff' };

const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'intern', 'consultant'];
const EMPLOYEE_STATUSES = ['active', 'probation', 'notice', 'on_leave', 'exited'];
const GENDERS = ['female', 'male', 'other'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Role families (the kind of job). A hire's family decides their interview kit, TRP module and KPIs, and the login
// they get in their business system (`login`: the role of the new login; '' = this job has no login).
const ROLE_FAMILIES = [
  { key: 'counsellor', name: 'Sales Counsellor / Telecaller', department: 'Sales', login: 'sales_team' },
  { key: 'postcounsellor', name: 'Post Counsellor (patient care)', department: 'Post Counselling', login: 'post_counselor' },
  { key: 'reception', name: 'Receptionist', department: 'Reception', login: 'receptionist' },
  { key: 'clinical', name: 'Assistant Doctor / PCC', department: 'PCC & Care', login: 'assistant_doctor' },
  { key: 'doctor', name: 'Doctor', department: 'Clinical', login: 'doctor' },
  { key: 'medicine', name: 'Medicine Department', department: 'Medicine Department', login: 'medicine_department' },
  { key: 'dispatch', name: 'Dispatch and Courier (In Transit)', department: 'In Transit', login: 'in_transit' },
  { key: 'accounts', name: 'Accounts', department: 'Accounts', login: '' },
  { key: 'marketing', name: 'Marketing and Creative', department: 'Digital Marketing', login: 'digital_marketing' },
  { key: 'hr', name: 'HR', department: 'HR', login: HR_ROLES.STAFF },
  { key: 'manager', name: 'Manager / Team Lead', department: 'Management', login: 'manager' },
  { key: 'other', name: 'Other', department: '', login: '' },
];
const ROLE_FAMILY_KEYS = ROLE_FAMILIES.map((family) => family.key);
const roleFamilyOf = (key) => ROLE_FAMILIES.find((family) => family.key === key) || ROLE_FAMILIES[ROLE_FAMILIES.length - 1];
// The family of an existing login's role (for people fetched from a system).
const FAMILY_OF_ROLE = {
  sales_team: 'counsellor', post_counselor: 'postcounsellor', receptionist: 'reception', assistant_doctor: 'clinical', psychologist: 'clinical',
  doctor: 'doctor', medicine_department: 'medicine', in_transit: 'dispatch', digital_marketing: 'marketing', manager: 'manager', admin: 'manager',
  [HR_ROLES.ADMIN]: 'hr', [HR_ROLES.STAFF]: 'hr', hr: 'hr',
};

// Hiring.
const CANDIDATE_STAGES = ['New', 'Contacted', 'Interested', 'Pre-form done', 'Round 1 (HR)', 'Round 2 (Role)', 'Final round', 'Offer', 'Joined (TRP)', 'Hold', 'Rejected', 'Dropped'];
const PIPELINE_STAGES = CANDIDATE_STAGES.slice(0, 9);
const CLOSED_STAGES = ['Joined (TRP)', 'Rejected', 'Dropped'];
const INTERVIEW_ROUNDS = ['Round 1 (HR)', 'Round 2 (Role)', 'Trial or task', 'Final round'];
const NEXT_STAGE = { 'Round 1 (HR)': 'Round 2 (Role)', 'Round 2 (Role)': 'Final round', 'Trial or task': 'Final round', 'Final round': 'Offer' };
const CHANNELS = ['Naukri', 'Indeed', 'LinkedIn', 'Apna', 'WorkIndia', 'Facebook groups', 'Instagram', 'Meta hiring ad', 'College or institute', 'Referral', 'Walk-in', 'Other'];
const REQUEST_STATUSES = ['Planned', 'Approved', 'Open', 'Filled', 'Cancelled'];
const OFFER_STATUSES = ['Draft', 'Sent', 'Negotiating', 'Accepted', 'Declined', 'Withdrawn'];

// People.
// L is a short-leave day (it used to be "Late"; shown with the letter S).
const ATTENDANCE_CODES = { P: 'Present', L: 'Short leave', H: 'Half day', A: 'Absent', V: 'Paid leave', U: 'Unpaid leave', W: 'Weekly off', O: 'Holiday' };
const DOCUMENTS = ['Resume', 'ID proof', 'Address proof', 'Education certificates', 'Previous relieving letter', 'Photographs', 'Bank details', 'Signed appointment letter', 'Policy acknowledgements'];

module.exports = {
  HR_SYSTEM_KEY, HR_ROLES, HR_ROLE_LIST, HR_ROLE_LABELS, HR_LEVELS,
  EMPLOYMENT_TYPES, EMPLOYEE_STATUSES, GENDERS, BLOOD_GROUPS, WEEKDAYS,
  ROLE_FAMILIES, ROLE_FAMILY_KEYS, roleFamilyOf, FAMILY_OF_ROLE,
  CANDIDATE_STAGES, PIPELINE_STAGES, CLOSED_STAGES, INTERVIEW_ROUNDS, NEXT_STAGE, CHANNELS, REQUEST_STATUSES, OFFER_STATUSES,
  ATTENDANCE_CODES, DOCUMENTS,
};
