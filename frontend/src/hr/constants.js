// The HR business system (see backend/src/hr/constants.js). This file imports nothing from the app, so the shared
// role list can read it.
export const HR_KEY = 'hr';
export const HR_HOME = '/admin/hr';
export const HR_ROLES = { ADMIN: 'hr_admin', STAFF: 'hr_staff' };
export const HR_ROLE_LIST = [HR_ROLES.ADMIN, HR_ROLES.STAFF];
export const HR_ROLE_LABELS = { [HR_ROLES.ADMIN]: 'HR Admin', [HR_ROLES.STAFF]: 'HR' };
export const isHrLogin = (user) => HR_ROLE_LIST.includes(user?.role);

// Badge tone per status (components/ui/Badge.jsx).
export const STATUS = {
  active: { label: 'Active', tone: 'green' },
  probation: { label: 'Probation', tone: 'amber' },
  notice: { label: 'On notice', tone: 'orange' },
  on_leave: { label: 'On leave', tone: 'purple' },
  exited: { label: 'Exited', tone: 'inactive' },
};
export const STATUS_KEYS = Object.keys(STATUS);
export const EMPLOYMENT_TYPES = { full_time: 'Full time', part_time: 'Part time', contract: 'Contract', intern: 'Intern', consultant: 'Consultant' };
export const GENDERS = { female: 'Female', male: 'Male', other: 'Other' };
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// '2026-12-09' -> '09 Dec 2026'
export const formatDay = (day, options = { day: '2-digit', month: 'short', year: 'numeric' }) => {
  if (!day) return '';
  const date = new Date(`${String(day).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-IN', options);
};
export const formatStamp = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
// '10:00' + 10 -> '10:10'
export const addMinutes = (clock, minutes) => {
  const [hours, mins] = String(clock || '').split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(mins)) return '';
  const total = (((hours * 60 + mins + Number(minutes || 0)) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};
// '19:00' -> '7:00 PM'
export const formatClock = (clock) => {
  const [hours, minutes] = String(clock || '').split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return '';
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
};

// The HR Admin and the Super Admin: they see the Admin panel as well as the HR panel.
export const isHrAdminUser = (user) => Boolean(user?.isSuperAdmin) || user?.role === HR_ROLES.ADMIN;

// Same lists as backend/src/hr/constants.js.
export const ROLE_FAMILIES = [
  { key: 'counsellor', name: 'Sales Counsellor / Telecaller', department: 'Sales', login: 'sales_team' },
  { key: 'postcounsellor', name: 'Post Counsellor (patient care)', department: 'Post Counselling', login: 'post_counselor' },
  { key: 'reception', name: 'Receptionist', department: 'Reception', login: 'receptionist' },
  { key: 'clinical', name: 'Assistant Doctor / PCC', department: 'PCC & Care', login: 'assistant_doctor' },
  { key: 'doctor', name: 'Doctor', department: 'Clinical', login: 'doctor' },
  { key: 'medicine', name: 'Medicine Department', department: 'Medicine Department', login: 'medicine_department' },
  { key: 'dispatch', name: 'Dispatch and Courier (In Transit)', department: 'In Transit', login: 'in_transit' },
  { key: 'accounts', name: 'Accounts', department: 'Accounts', login: '' },
  { key: 'marketing', name: 'Marketing and Creative', department: 'Digital Marketing', login: 'digital_marketing' },
  { key: 'hr', name: 'HR', department: 'HR', login: 'hr_staff' },
  { key: 'manager', name: 'Manager / Team Lead', department: 'Management', login: 'manager' },
  { key: 'other', name: 'Other', department: '', login: '' },
];
export const roleFamilyName = (key) => ROLE_FAMILIES.find((family) => family.key === key)?.name || 'Other';
export const CANDIDATE_STAGES = ['New', 'Contacted', 'Interested', 'Pre-form done', 'Round 1 (HR)', 'Round 2 (Role)', 'Final round', 'Offer', 'Joined (TRP)', 'Hold', 'Rejected', 'Dropped'];
export const PIPELINE_STAGES = CANDIDATE_STAGES.slice(0, 9);
export const INTERVIEW_ROUNDS = ['Round 1 (HR)', 'Round 2 (Role)', 'Trial or task', 'Final round'];
export const CHANNELS = ['Naukri', 'Indeed', 'LinkedIn', 'Apna', 'WorkIndia', 'Facebook groups', 'Instagram', 'Meta hiring ad', 'College or institute', 'Referral', 'Walk-in', 'Other'];
// L is a short-leave day (it used to be "Late"); pages show it with the letter S (codeLetter).
export const codeLetter = (code) => (code === 'L' ? 'S' : code);
export const ATTENDANCE_CODES = { P: 'Present', L: 'Short leave', H: 'Half day', A: 'Absent', V: 'Paid leave', U: 'Unpaid leave', W: 'Weekly off', O: 'Holiday' };
export const DOCUMENTS = ['Resume', 'ID proof', 'Address proof', 'Education certificates', 'Previous relieving letter', 'Photographs', 'Bank details', 'Signed appointment letter', 'Policy acknowledgements'];

// ₹ 25,000
export const formatMoney = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;
// Today in the clinic's time, 'YYYY-MM-DD'.
export const todayDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
