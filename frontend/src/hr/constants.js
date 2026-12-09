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
  const total = (hours * 60 + mins + Number(minutes || 0)) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};
// '19:00' -> '7:00 PM'
export const formatClock = (clock) => {
  const [hours, minutes] = String(clock || '').split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return '';
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
};
