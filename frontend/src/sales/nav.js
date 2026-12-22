import { CalendarCheck, LayoutDashboard, Library, MessageSquareWarning, MessagesSquare, ShieldCheck, Sun, Table2, Users } from 'lucide-react';
import { SALES_HOME, SALES_SHEET, SALES_SHEET_FROM_TAB, isSalesLogin } from './constants.js';
import NavBadge from './components/NavBadge.jsx';

// The Sales system's menu (src/systems/registry.js).
// A Sales login sees the same pages, in the same order, as before Sales became its own system. The Super Admin sees
// the system's own pages: the Sales home, the appointment sheet and Team & Access (where the Sales logins are made).
// { divider } draws a line; `visible` hides an item from the people it is not for.
const team = (user) => isSalesLogin(user);
const owner = (user) => Boolean(user?.isSuperAdmin);
const p = (path) => `${SALES_HOME}/${path}`;

export const SALES_PAGES = { home: SALES_HOME, access: p('access'), sheet: SALES_SHEET, sheetFromTab: SALES_SHEET_FROM_TAB };

export const SALES_MODULE = {
  name: 'Sales',
  description: 'Sales team: appointments booked for the clinic, calls to parents, and the sales logins.',
  title: 'Manovaidya Sales System',
  basePath: SALES_HOME,
  home: SALES_HOME,
  // Sales people keep using Operation's shared tools (bells, Team Chat, Enquiries, their pending work).
  usesOperation: true,
  // Sales was already running inside Operation, so it is on before it is added as a tab.
  onBeforeAdded: true,
  // The orange counts of the menu (what waits for this login on a page), drawn beside each item.
  NavBadge,
  navItems: [
    // The Super Admin.
    { to: SALES_PAGES.home, icon: LayoutDashboard, label: 'Sales Home', end: true, visible: owner },
    { to: SALES_PAGES.sheetFromTab, icon: Table2, label: 'Sales Appointment Sheet', visible: owner },
    { to: SALES_PAGES.access, icon: ShieldCheck, label: 'Team & Access', visible: owner },

    // The Sales team.
    { to: '/admin/daily-work', icon: Sun, label: 'My work today', visible: team },
    { divider: 'work', visible: team },
    { to: '/admin/appointment-management', icon: CalendarCheck, label: 'Appointment Management', visible: team },
    { to: SALES_PAGES.sheet, icon: Table2, label: 'Sales Appointment Sheet', visible: team },
    { divider: 'patients', visible: team },
    { to: '/admin/appointments', icon: CalendarCheck, label: 'OPD Sheets', visible: team },
    { to: '/admin/team-chat', icon: MessagesSquare, label: 'Team Chat', visible: team },
    { to: '/admin/patients', icon: Users, label: 'All Patients', visible: team },
    { divider: 'reference', visible: team },
    { to: '/admin/knowledge-library', icon: Library, label: 'Knowledge Library', visible: team },
    { to: '/admin/enquiries', icon: MessageSquareWarning, label: 'Enquiries & Escalations', visible: team },
  ],
};
