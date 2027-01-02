import {
  Activity, Trash2, CheckSquare, UsersRound as TeamIcon, BriefcaseBusiness, BookOpen, Briefcase, CalendarDays, ClipboardCheck, ClipboardList, Crown, FileText, Footprints,
  Gauge, Inbox, IndianRupee, KeyRound, LayoutDashboard, LineChart, LogOut, Megaphone, MessageSquareWarning,
  Scale, Settings2, ShieldCheck, Sparkles, Target, UserCheck, UsersRound,
} from 'lucide-react';
import { HR_HOME, isHrAdminUser } from './constants.js';
import NavBadge from './components/NavBadge.jsx';

// The HR system's menu (src/systems/registry.js), the same order as the sample: the Admin panel (HR Admin and Super
// Admin only), then the HR panel - Today, 1 Hiring, 2 Joining, 3 People, 4 Policy & exit, 5 Culture.
// { heading } starts a section; `visible` hides an item (or a heading) from the people it is not for.
const admin = (user) => isHrAdminUser(user);
const p = (path) => `${HR_HOME}/${path}`;

export const HR_PAGES = {
  controlRoom: p('control-room'), approvals: p('approvals'), teamWork: p('team-work'), hiringControl: p('hiring-control'), policyAdmin: p('policies-admin'), reports: p('reports'), scorecard: p('scorecard'), verify: p('verify'), settings: p('settings'),
  activity: p('activity'), deleted: p('deleted'), access: p('access'),
  dashboard: HR_HOME, myDay: p('my-day'), myRequests: p('my-requests'), rounds: p('rounds'),
  manpower: p('manpower'), posts: p('posts'), candidates: p('candidates'), interviews: p('interviews'), offers: p('offers'),
  onboarding: p('onboarding'), training: p('training'),
  employees: p('employees'), attendance: p('attendance'), payroll: p('payroll'), performance: p('performance'), kraKpi: p('kra-kpi'),
  letters: p('letters'), policies: p('policies'), exits: p('exits'), grievances: p('grievances'),
  culture: p('culture'), account: p('account'),
};

export const HR_MODULE = {
  name: 'HR',
  description: 'People: employees of every system, hiring, attendance and leave, payroll, policies and exits.',
  title: 'Manovaidya HR System',
  basePath: HR_HOME,
  // The tab opens the Admin Home: only the HR Admin and the Super Admin open HR from a tab; an HR login lands on the
  // HR Dashboard (constants/roles.js getDefaultRoute).
  home: p('control-room'),
  // The orange counts of the menu (what waits for this login on a page), drawn beside each item.
  NavBadge,
  navItems: [
    { heading: 'Admin panel', visible: admin },
    { to: HR_PAGES.controlRoom, icon: Crown, label: 'Admin Home', visible: admin },
    { to: HR_PAGES.approvals, icon: CheckSquare, label: 'Approvals', visible: admin },
    { to: HR_PAGES.teamWork, icon: TeamIcon, label: 'HR Team Work', visible: admin },
    { to: HR_PAGES.scorecard, icon: Gauge, label: 'HR Scorecard', visible: admin },
    { to: HR_PAGES.hiringControl, icon: BriefcaseBusiness, label: 'Hiring Control', visible: admin },
    { to: HR_PAGES.policyAdmin, icon: Scale, label: 'Policies & Grievances', visible: admin },
    { to: HR_PAGES.reports, icon: LineChart, label: 'HR Analytics & Reports', visible: admin },
    { to: HR_PAGES.activity, icon: Activity, label: 'Activity Log', visible: admin },
    { to: HR_PAGES.deleted, icon: Trash2, label: 'Deleted records', visible: admin },
    { to: HR_PAGES.settings, icon: Settings2, label: 'HR Settings', visible: admin },
    { to: HR_PAGES.access, icon: ShieldCheck, label: 'Roles & Access', visible: admin },

    { heading: 'Today' },
    { to: HR_PAGES.dashboard, icon: LayoutDashboard, label: 'HR Dashboard', end: true },
    // The HR role's own day (checklist and end-of-day report). The HR Admin and the Super Admin read it in HR Team Work.
    { to: HR_PAGES.myDay, icon: ClipboardCheck, label: 'My Day', visible: (user) => !admin(user) },
    // What the HR Admin sent back for changes or rejected, and what still waits for approval (the HR Admin has Approvals).
    { to: HR_PAGES.myRequests, icon: Inbox, label: 'My Requests', visible: (user) => !admin(user) },
    { to: HR_PAGES.rounds, icon: Footprints, label: 'Floor Rounds' },

    { heading: '1 · Hiring' },
    { to: HR_PAGES.manpower, icon: Briefcase, label: 'Manpower & JDs' },
    { to: HR_PAGES.posts, icon: Megaphone, label: 'Job Posts & Sourcing' },
    { to: HR_PAGES.candidates, icon: UsersRound, label: 'Candidates' },
    { to: HR_PAGES.interviews, icon: ClipboardList, label: 'Interviews' },
    { to: HR_PAGES.offers, icon: FileText, label: 'Final Round & Offers' },

    { heading: '2 · Joining' },
    { to: HR_PAGES.onboarding, icon: UserCheck, label: 'Onboarding & TRP' },
    { to: HR_PAGES.training, icon: BookOpen, label: 'Training' },

    { heading: '3 · People' },
    { to: HR_PAGES.employees, icon: UsersRound, label: 'Employees (360°)' },
    { to: HR_PAGES.attendance, icon: CalendarDays, label: 'Attendance & Leave' },
    { to: HR_PAGES.payroll, icon: IndianRupee, label: 'Payroll & Incentives' },
    { to: HR_PAGES.performance, icon: Target, label: 'Performance & Growth' },
    // The KRA & KPI role cards and scorecards of the Operation staff (src/performance): HR runs them with the Admin and the Manager.
    { to: HR_PAGES.kraKpi, icon: Gauge, label: 'KRA & KPI Scorecards' },

    { heading: '4 · Policy & exit' },
    { to: HR_PAGES.letters, icon: FileText, label: 'Letters & Templates' },
    { to: HR_PAGES.policies, icon: Scale, label: 'Policies' },
    { to: HR_PAGES.exits, icon: LogOut, label: 'Exit Management' },
    { to: HR_PAGES.grievances, icon: MessageSquareWarning, label: 'Grievances' },

    { heading: '5 · Culture' },
    { to: HR_PAGES.culture, icon: Sparkles, label: 'Culture & Engagement' },

    { heading: 'Account' },
    { to: HR_PAGES.account, icon: KeyRound, label: 'My account' },
  ],
};

