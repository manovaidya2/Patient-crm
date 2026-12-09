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

module.exports = {
  HR_SYSTEM_KEY, HR_ROLES, HR_ROLE_LIST, HR_ROLE_LABELS, HR_LEVELS,
  EMPLOYMENT_TYPES, EMPLOYEE_STATUSES, GENDERS, BLOOD_GROUPS, WEEKDAYS,
};
