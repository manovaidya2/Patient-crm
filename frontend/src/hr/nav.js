import { LayoutDashboard, UsersRound, ShieldCheck, Settings2 } from 'lucide-react';
import { HR_HOME } from './constants.js';

// The HR system's place in the app (src/systems/registry.js): its tab for the Super Admin and its menu, which is the
// whole sidebar for an HR login. A heading starts a section; new HR pages are added under their section here.
export const HR_MODULE = {
  name: 'HR',
  description: 'People: employees of every system, hiring, attendance and leave, payroll, policies and exits.',
  title: 'Manovaidya HR System',
  basePath: HR_HOME,
  home: HR_HOME,
  navItems: [
    { heading: 'Today' },
    { to: HR_HOME, icon: LayoutDashboard, label: 'HR Dashboard', end: true },
    { heading: 'People' },
    { to: `${HR_HOME}/employees`, icon: UsersRound, label: 'Employees' },
    { heading: 'Setup' },
    { to: `${HR_HOME}/team`, icon: ShieldCheck, label: 'HR Team & Access' },
    { to: `${HR_HOME}/settings`, icon: Settings2, label: 'HR Settings' },
  ],
};
