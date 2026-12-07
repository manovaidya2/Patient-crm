import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import useTaskCounts from '../hooks/useTaskCounts.js';
// Super Admin: a tab per business system on top; the open system's menu below (Operation = this menu).
import SystemTabs, { SystemNav, useOtherSystem } from './superadmin/SystemTabs.jsx';
import {
  TrendingUp,
  LayoutGrid,
  Sun,
  Users,
  ClipboardList,
  Layers,
  CalendarClock,
  HeartHandshake,
  IndianRupee,
  CreditCard,
  BadgeCheck,
  Table2,
  ShieldCheck,
  Megaphone,
  TrendingDown,
  PackageCheck,
  PackageOpen,
  ClipboardCheck,
  Truck,
  Store,
  Bot,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  Settings,
  UserX,
  BookOpen,
  FileArchive,
  FileText,
  CheckSquare,
  RotateCcw,
  History,
  Briefcase,
  PhoneCall,
  PhoneIncoming,
  Receipt,
  PackageX,
  UserPlus,
  Send,
  Target,
  Activity,
  BarChart3,
  FlaskConical,
  Ban,
  LayoutDashboard,
  CalendarCheck,
  ListChecks,
  Library,
  MessageSquareWarning,
  FolderArchive,
  DoorOpen,
  PackagePlus,
  PackageMinus,
  ShoppingCart,
  MessagesSquare,
  UserCheck,
  UserMinus,
  MessageCircleQuestion,
  Lightbulb,
  Pill,
  ListOrdered,
  Boxes,
  Warehouse,
  Archive,
  NotebookPen,
  BookOpenCheck,
  UsersRound,
  ConciergeBell,
  MessageCircleHeart,
  Route,
  TestTubes,
  HeartPulse,
  Wrench,
  CalendarHeart,
  Contact,
  FileSignature,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { STAGES, STAGE_LABELS } from '../constants/treatmentStages.js';
import { HR_ACCESS_ROLES, ROLES, isAdminLike, roleAllowed } from '../constants/roles.js';
import api from '../api/axios.js';
import BrandLogo from './BrandLogo.jsx';

// Pages shown at the very top of a role's menu, in this order.
const ROLE_FIRST_PAGES = {
  [ROLES.DOCTOR]: ['/admin/my-day', '/admin/exception-payments'],
  [ROLES.POST_COUNSELOR]: ['/admin/my-day', '/admin/post-counseling-patients', '/admin/patients', '/admin/package-not-bought', '/admin/treatment-not-given', '/admin/post-counseling-done', '/admin/digital-po'],
};

// The Manager sees every page the Admin sees.
// The Manager sees the pages of the departments they cover (not the Admin-only ones).
export const canSeeNavItem = (item, role) => (!item.adminOnly || role === ROLES.ADMIN) && (!item.roles || roleAllowed(item.roles, role)) && !item.hiddenFor?.includes(role);

export const navItems = [
  // Every role's open work in one list (the orange counts, item by item).
  { to: '/admin/my-day', icon: Sun, label: 'My day', roles: Object.values(ROLES).filter((role) => role !== ROLES.HR) },
  // Every appointment of a day and how the visit went - for everyone.
  { to: '/admin/appointments', icon: CalendarCheck, label: 'OPD Sheets', roles: Object.values(ROLES) },
  // Expenses & vouchers: Admin / Doctor see both kinds together; each department has its own page in its group.
  { to: '/admin/all-expenses', icon: Receipt, label: 'All Expenses', roles: [ROLES.ADMIN, ROLES.DOCTOR] },
  { to: '/admin/clinic-expenses', icon: Receipt, label: 'Clinic Expenses', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST], group: 'reception' },
  { to: '/admin/medicine-purchases', icon: Receipt, label: 'Medicine Purchases', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT], group: 'medicine' },
  { to: '/admin/team-pending', icon: Users, label: 'Team pending', roles: [ROLES.ADMIN, ROLES.MANAGER] },
  { to: '/admin', icon: LayoutDashboard, label: 'Control Room', end: true, roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR] },
  { to: '/admin', icon: LayoutDashboard, label: 'Dashboard', end: true, roles: [ROLES.RECEPTIONIST], hiddenFor: [ROLES.MANAGER] }, // the Manager has Control Room on the same page
  { to: '/admin/hr', type: 'hr', roles: HR_ACCESS_ROLES },
  { to: '/admin/appointment-management', icon: CalendarCheck, label: 'Appointment Management', roles: [ROLES.ADMIN, ROLES.RECEPTIONIST, ROLES.SALES_TEAM], group: 'reception' },
  { to: '/admin/receptionist-checklist', icon: ListChecks, label: 'Reception Checklist', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST], group: 'reception' },
  { to: '/admin/knowledge-library', icon: Library, label: 'Knowledge Library', roles: Object.values(ROLES).filter((role) => role !== ROLES.HR) },
  { to: '/admin/team-chat', icon: MessagesSquare, label: 'Team Chat', roles: Object.values(ROLES).filter((role) => role !== ROLES.HR) },
  { to: '/admin/enquiries', icon: MessageSquareWarning, label: 'Enquiries & Escalations', roles: Object.values(ROLES).filter((role) => role !== ROLES.HR) },
  { to: '/admin/record-room', icon: FolderArchive, label: 'Record Room', roles: [ROLES.ADMIN, ROLES.RECEPTIONIST], group: 'reception' },
  { to: '/admin/record-room-overdue', icon: FolderArchive, label: 'Record Room Overdue', roles: [ROLES.ADMIN, ROLES.MANAGER], group: 'reception' },
  { to: '/admin/visitors', icon: DoorOpen, label: 'Visitor Register', roles: [ROLES.ADMIN, ROLES.RECEPTIONIST], group: 'reception' },
  { to: '/admin/incoming-couriers', icon: PackagePlus, label: 'Incoming Couriers', roles: [ROLES.ADMIN, ROLES.RECEPTIONIST], group: 'reception' },
  { to: '/admin/outgoing-couriers', icon: PackageMinus, label: 'Outgoing Couriers', roles: [ROLES.ADMIN, ROLES.RECEPTIONIST], group: 'reception' },
  { to: '/admin/patients', icon: Users, label: 'All Patients', roles: [ROLES.ADMIN, ROLES.MANAGER, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR, ROLES.DOCTOR, ROLES.RECEPTIONIST, ROLES.SALES_TEAM, ROLES.IN_TRANSIT] },
  { to: '/admin/purchase-orders', icon: ShoppingCart, label: 'Purchase Orders', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MANAGER, ROLES.POST_COUNSELOR, ROLES.IN_TRANSIT] },
  { to: '/admin/treatment-papers', icon: FileText, label: 'Make Treatment Paper', roles: [ROLES.ADMIN, ROLES.MEDICINE_DEPARTMENT], group: 'medicine' },
  { to: '/admin/final-check', icon: FileText, label: 'Medicine Final Check', roles: [ROLES.ADMIN, ROLES.ASSISTANT_DOCTOR], group: 'care' },
  { to: '/admin/medicine-explanations', icon: MessagesSquare, label: 'Medicine Explanations', roles: [ROLES.ADMIN, ROLES.ASSISTANT_DOCTOR], group: 'care' },
  { to: '/admin/care-schedule', icon: CalendarHeart, label: 'Follow-ups & Family Sessions', roles: [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR], group: 'care' },
  { to: '/admin/next-phase', icon: Route, label: 'Ready for Next Phase', roles: [ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR], group: 'care' },
  { to: '/admin/concern-library', icon: BookOpen, label: 'Concern Library', roles: [ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR], group: 'care' },
  { to: '/admin/patient-360', icon: Contact, label: 'Patient 360°', roles: [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR, ROLES.POST_COUNSELOR] },
  { to: '/admin/pcc-report', icon: BarChart3, label: 'PCC Report', roles: [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR], group: 'care' },
  // The PCC's own numbers (the same page, their row only). The Manager covers the PCCs but has "PCC Report" (every
  // PCC) on this same page, so this second link to it is hidden for the Manager.
  { to: '/admin/pcc-report', icon: BarChart3, label: 'My Report', roles: [ROLES.ASSISTANT_DOCTOR], hiddenFor: [ROLES.MANAGER], group: 'care' },
  { to: '/admin/inactive-patients', icon: UserX, label: 'Inactive Patients', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.POST_COUNSELOR] },
  { to: '/admin/post-counseling-patients', icon: UserCheck, label: 'Post Counseling Patients', roles: [ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.MANAGER], group: 'postcounselling' },
  { to: '/admin/post-counseling-done', icon: ClipboardCheck, label: 'Post Counseling Done', roles: [ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.MANAGER], group: 'postcounselling' },
  // Digital purchase orders the parents signed on the link (consent + signature).
  { to: '/admin/digital-po', icon: FileSignature, label: 'Digital PO', roles: [ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.MANAGER], group: 'postcounselling' },
  { to: '/admin/treatment-not-given', icon: Ban, label: 'Treatment Not Given', roles: [ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.MANAGER], group: 'postcounselling' },
  { to: '/admin/package-not-bought', icon: UserMinus, label: 'Package Not Bought', roles: [ROLES.ADMIN, ROLES.POST_COUNSELOR], group: 'postcounselling' },
  { to: '/admin/patient-approvals', icon: ShieldCheck, label: 'Patient Approvals', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT], group: 'transit' },
  { to: '/admin/exception-payments', icon: ShieldCheck, label: 'Exception Payment', roles: [ROLES.DOCTOR, ROLES.ADMIN], group: 'care' },
  { to: '/admin/patient-improvement', icon: TrendingUp, label: 'Patient Improvement', roles: [ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR, ROLES.DOCTOR, ROLES.DIGITAL_MARKETING], group: 'care' },
  { type: 'stages', roles: [ROLES.ADMIN, ROLES.DOCTOR] },
  { to: '/admin/request-for-advice', icon: MessageCircleQuestion, label: 'Request for Advice', roles: [ROLES.ADMIN, ROLES.DOCTOR], group: 'care' },
  { to: '/admin/patient-queries', icon: MessageCircleQuestion, label: 'Patient Queries', roles: [ROLES.ADMIN, ROLES.ASSISTANT_DOCTOR], group: 'care' },
  { to: '/admin/advice-given', icon: Lightbulb, label: 'Advice Given', roles: [ROLES.ADMIN, ROLES.DOCTOR], group: 'care' },
  { to: '/admin/medicine-requests', icon: Pill, label: 'Medicine Requests', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT], group: 'medicine' },
  { to: '/admin/medicine-jobs', icon: ListOrdered, label: 'Fulfilment Queue', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT, ROLES.IN_TRANSIT, ROLES.ASSISTANT_DOCTOR], group: 'medicine' },
  { to: '/admin/stocks', icon: Boxes, label: 'Stocks', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT], group: 'medicine' },
  { to: '/admin/medicine-use', icon: ClipboardCheck, label: 'Daily Medicine Use', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT], group: 'medicine' },
  { to: '/admin/formulation-master', icon: FlaskConical, label: 'Formulation Master', roles: [ROLES.ADMIN, ROLES.DOCTOR], group: 'medicine' },
  { to: '/admin/medicine-made', icon: PackageCheck, label: 'Medicine Made', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT], group: 'medicine' },
  { to: '/admin/medicine-inventory', icon: Warehouse, label: 'Medicine Inventory', roles: [ROLES.ADMIN], group: 'medicine' },
  { to: '/admin/clinic-inventory', icon: Archive, label: 'Clinic Inventory', roles: [ROLES.ADMIN, ROLES.RECEPTIONIST], group: 'reception' },
  { to: '/admin/self-pickup-schedule', icon: Store, label: 'Self Pickup Schedule', roles: [ROLES.ADMIN, ROLES.IN_TRANSIT], group: 'transit' },
  { to: '/admin/ready-not-delivered', icon: PackageX, label: 'Ready, Not Delivered', roles: [ROLES.ADMIN, ROLES.IN_TRANSIT, ROLES.DOCTOR], group: 'transit' },
  { to: '/admin/transit-follow-ups', icon: PhoneCall, label: 'In Transit Follow-ups', roles: [ROLES.ADMIN, ROLES.IN_TRANSIT], group: 'transit' },
  { to: '/admin/incoming-calls', icon: PhoneIncoming, label: 'Incoming Call Log', roles: [ROLES.ADMIN, ROLES.IN_TRANSIT], group: 'transit' },
  { to: '/admin/courier', icon: Truck, label: 'Porter / Courier Schedule', roles: [ROLES.ADMIN, ROLES.IN_TRANSIT], group: 'transit' },
  { to: '/admin/payments', icon: CreditCard, label: 'Payments', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR], group: 'transit' },
  { to: '/admin/approved-payments', icon: BadgeCheck, label: 'Approved Payments', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR], group: 'transit' },
  { to: '/admin/invoices', type: 'invoices', roles: [ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.RECEPTIONIST] },
  { to: '/admin/accounts', icon: IndianRupee, label: 'Accounts Dashboard', end: true, roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST], hiddenFor: [ROLES.RECEPTIONIST], group: 'transit' },
  { to: '/admin/accounts/consultations', icon: NotebookPen, label: 'Consultation Ledger', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST], group: 'reception' },
  { to: '/admin/accounts/treatment', icon: BookOpenCheck, label: 'Treatment Ledger', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT], group: 'transit' },
  { to: '/admin/accounts/expenses', icon: TrendingDown, label: 'Expenses', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST], hiddenFor: [ROLES.RECEPTIONIST], group: 'transit' },
  { to: '/admin/accounts/refunds', icon: RotateCcw, label: 'Refund Register', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT], group: 'transit' },
  { to: '/admin/worksheet', icon: Table2, label: 'Worksheet', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR], group: 'care' },
  { to: '/admin/digital-marketing', icon: Megaphone, label: 'Digital Marketing', roles: [ROLES.ADMIN, ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR, ROLES.DIGITAL_MARKETING], group: 'admin' },
  
  // Calls with patients from the staff phones (call app webhook) and their recordings.
  { to: '/admin/phone-calls', icon: PhoneCall, label: 'Calls & Recordings', adminOnly: true, group: 'admin' },
  { to: '/admin/team', icon: UsersRound, label: 'Team Members', adminOnly: true, group: 'admin' },
  { to: '/admin/history', icon: History, label: 'History & Timeline', adminOnly: true, group: 'admin' },
  { to: '/admin/settings', icon: Settings, label: 'Settings', adminOnly: true, group: 'admin' },
  { to: '/admin/payment-settings', icon: Settings, label: 'Payment Settings', adminOnly: true, group: 'admin' },
  { to: '/sales', icon: Table2, label: 'Sales Appointment Sheet', roles: [ROLES.ADMIN, ROLES.RECEPTIONIST, ROLES.SALES_TEAM], group: 'reception' },
  { to: '/admin/chatgpt', icon: Bot, label: 'CRM Assistant', roles: [ROLES.ADMIN, ROLES.DOCTOR], group: 'admin' },
  
];

// Desktop: the sidebar stays closed (icons only) and opens while the cursor is on it; the page moves with it.
// "Pinned" keeps it open and gives it its own space (remembered on this browser).
const PIN_KEY = 'crm_sidebar_pinned';
const GROUP_STORAGE_KEY = 'crm_sidebar_groups';

// Department groups (in this order). Pages without a group are common and stay at the top.
const NAV_GROUPS = [
  { key: 'reception', label: 'Reception', icon: ConciergeBell },
  { key: 'postcounselling', label: 'Post Counselling', icon: MessageCircleHeart },
  { key: 'transit', label: 'In Transit', icon: Route },
  { key: 'medicine', label: 'Medicine Department', icon: TestTubes },
  { key: 'care', label: 'PCC & Care', icon: HeartPulse },
  { key: 'admin', label: 'Admin & Tools', icon: Wrench },
];
// A role's own department comes first and starts open.
const HOME_GROUP = {
  [ROLES.RECEPTIONIST]: 'reception', [ROLES.POST_COUNSELOR]: 'postcounselling', [ROLES.IN_TRANSIT]: 'transit',
  [ROLES.MEDICINE_DEPARTMENT]: 'medicine', [ROLES.ASSISTANT_DOCTOR]: 'care',
};
const readOpenGroups = () => { try { return JSON.parse(localStorage.getItem(GROUP_STORAGE_KEY) || '{}'); } catch { return {}; } };

// One collapsible department group; its header carries the sum of the orange counts inside.
const NavGroup = ({ group, items, open, onToggle, count, active, renderItem }) => {
  const Icon = group.icon;
  return (
    <div className="pt-1">
      <button type="button" aria-expanded={open} onClick={onToggle} className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12px] font-bold transition-colors ${active ? 'text-offwhite-100' : 'text-teal-100/80 hover:bg-teal-800 hover:text-offwhite-100'}`}>
        <Icon size={15} strokeWidth={2} className="shrink-0" />
        <span className="min-w-0 flex-1 leading-tight">{group.label}</span>
        {count > 0 && !open && <span className="rounded-full bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-white" title="Waiting for you">{count > 99 ? '99+' : count}</span>}
        <ChevronDown size={14} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="ml-[18px] mt-0.5 space-y-0.5 border-l border-offwhite-100/10 pl-1 [&_a]:!px-2.5">{items.map(renderItem)}</div>}
    </div>
  );
};
// "Patients by Phase" nav item expands into the 6 phase links instead of linking directly.
export const StageMenu = ({ collapsed, onNavigate }) => {
  const location = useLocation();
  const isOnStages = location.pathname.startsWith('/admin/stages');
  const [open, setOpen] = useState(isOnStages);

  if (collapsed) {
    return (
      <NavLink
        to="/admin/stages/1"
        onClick={onNavigate}
        title="Patients by Phase"
        className={`flex items-center justify-center rounded-lg px-0 py-2.5 text-sm font-medium transition-colors duration-150 ${
          isOnStages
            ? 'bg-teal-700 text-offwhite-100 shadow-sm'
            : 'text-teal-100/70 hover:bg-teal-800 hover:text-offwhite-100'
        }`}
      >
        <Layers size={17} strokeWidth={2} className="shrink-0" />
      </NavLink>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium leading-tight transition-colors duration-150 ${
          isOnStages ? 'text-offwhite-100' : 'text-teal-100/70 hover:bg-teal-800 hover:text-offwhite-100'
        }`}
      >
        <Layers size={16} strokeWidth={2} className="shrink-0" />
        <span className="flex-1 text-left">Patients by Phase</span>
        <ChevronDown size={15} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="mt-1 ml-4 pl-3.5 border-l border-offwhite-100/10 space-y-0.5">
          {STAGES.map((n) => (
            <NavLink
              key={n}
              to={`/admin/stages/${n}`}
              onClick={onNavigate}
              className={({ isActive }) =>
                `block rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 ${
                  isActive
                    ? 'bg-teal-700 text-offwhite-100 shadow-sm'
                    : 'text-teal-100/60 hover:bg-teal-800 hover:text-offwhite-100'
                }`
              }
            >
              {STAGE_LABELS[n]}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
};

const InvoiceMenu = ({ collapsed, onNavigate }) => {
  const location = useLocation();
  const isOnInvoices = location.pathname.startsWith('/admin/invoices');
  const [open, setOpen] = useState(isOnInvoices);
  useEffect(() => { if (isOnInvoices) setOpen(true); }, [isOnInvoices]);
  if (collapsed) return <NavLink to="/admin/invoices/final-bill" onClick={onNavigate} title="Invoices" aria-label="Invoices" className={`flex items-center justify-center rounded-lg py-2.5 ${isOnInvoices ? 'bg-teal-700 text-white' : 'text-teal-100/70 hover:bg-teal-800'}`}><FileText size={17} /></NavLink>;
  return <div>
    <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium leading-tight ${isOnInvoices ? 'bg-teal-800 text-white' : 'text-teal-100/70 hover:bg-teal-800 hover:text-white'}`}>
      <FileText size={16} /><span className="flex-1 text-left">Invoices</span><ChevronDown size={15} className={open ? 'rotate-180' : ''} />
    </button>
    {open && <div className="ml-4 mt-1 space-y-0.5 border-l border-offwhite-100/10 pl-3.5">
      {[['final-bill', 'Final Bills'], ['part-payment', 'Part-payment Bills'], ['consultation', 'Consultation Bills']].map(([type, label]) => <NavLink key={type} to={`/admin/invoices/${type}`} onClick={onNavigate} className={({ isActive }) => `block rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-teal-700 text-white shadow-sm' : 'text-teal-100/60 hover:bg-teal-800 hover:text-white'}`}>{label}</NavLink>)}
    </div>}
  </div>;
};

const HrMenu = ({ collapsed, onNavigate }) => {
  const location = useLocation();
  const isOnHr = location.pathname.startsWith('/admin/hr');
  const [open, setOpen] = useState(isOnHr);
  useEffect(() => { if (isOnHr) setOpen(true); }, [isOnHr]);
  const links = [
    ['/admin/hr', 'HR Dashboard', LayoutGrid],
    ['/admin/hr/requirements', 'Hiring Requirements', ClipboardCheck],
    ['/admin/hr/job-descriptions', 'Job Descriptions', FileText],
    ['/admin/hr/campaigns', 'Job Campaigns', Megaphone],
    ['/admin/hr/candidates', 'Candidates', UserPlus],
    ['/admin/hr/calls', 'Manual Call Register', PhoneCall],
    ['/admin/hr/interviews', 'Interviews', CalendarClock],
    ['/admin/hr/offers', 'Offers', Send],
    ['/admin/hr/onboarding', 'Onboarding', CheckSquare],
    ['/admin/hr/employees', 'Employees', Users],
    ['/admin/hr/attendance', 'Attendance', CalendarClock],
    ['/admin/hr/leaves', 'Leave Administration', ClipboardList],
    ['/admin/hr/holidays', 'Holiday Calendar', CalendarClock],
    ['/admin/hr/training', 'Training', BadgeCheck],
    ['/admin/hr/kpis', 'Team KPIs', Target],
    ['/admin/hr/performance', 'Performance', Activity],
    ['/admin/hr/appraisals', 'Appraisals', BadgeCheck],
    ['/admin/hr/pip', 'PIP', TrendingDown],
    ['/admin/hr/grievances', 'Grievances', HeartHandshake],
    ['/admin/hr/policies', 'Policies', ShieldCheck],
    ['/admin/hr/payroll', 'Payroll Records', IndianRupee],
    ['/admin/hr/exits', 'Exit Management', UserX],
    ['/admin/hr/worksheet', 'Daily HR Worksheet', ClipboardCheck],
    ['/admin/hr/incidents','Complaints & Conflicts', HeartHandshake],
    ['/admin/hr/expenses', 'Clinic Expenses', IndianRupee],
    ['/admin/hr/reports', 'HR Reports', BarChart3],
  ];
  if (collapsed) return <NavLink to="/admin/hr" onClick={onNavigate} title="HR Management" aria-label="HR Management" className={`flex items-center justify-center rounded-lg py-2.5 ${isOnHr ? 'bg-teal-700 text-white' : 'text-teal-100/70 hover:bg-teal-800'}`}><Briefcase size={17} /></NavLink>;
  return <div className="my-2 border-y border-offwhite-100/10 py-2">
    <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-semibold ${isOnHr ? 'bg-teal-800 text-white' : 'text-teal-100/80 hover:bg-teal-800 hover:text-white'}`}>
      <Briefcase size={17} /><span className="flex-1 text-left">HR Management</span><ChevronDown size={15} className={open ? 'rotate-180' : ''} />
    </button>
    {open && <div className="ml-4 mt-1 space-y-0.5 border-l border-offwhite-100/10 pl-3.5">{links.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/admin/hr'} onClick={onNavigate} className={({ isActive }) => `flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-teal-700 text-white shadow-sm' : 'text-teal-100/60 hover:bg-teal-800 hover:text-white'}`}><Icon size={15} />{label}</NavLink>)}</div>}
  </div>;
};

const Sidebar = ({ mobile = false, onClose }) => {
  const { user, logout } = useAuth();
  const [pinned, setPinned] = useState(() => { try { return localStorage.getItem(PIN_KEY) === 'true'; } catch { return false; } });
  const [hovered, setHovered] = useState(false);
  const hoverTimer = useRef(null);
  const [adviceUnreadCount, setAdviceUnreadCount] = useState(0);
  const [urgentAdviceCount, setUrgentAdviceCount] = useState(0);
  // Open work per page for this role (orange badges); drops as soon as the steps are completed.
  const location = useLocation();
  const taskCounts = useTaskCounts(`${user?.role}|${location.pathname}`);
  const canSeeAdviceCount = isAdminLike(user) || user?.role === ROLES.DOCTOR;
  // One link per page: two items with the same address would be drawn with the same key, and the menu then leaves
  // stray copies of that row behind every time it opens or closes. The first one listed is kept.
  const roleItems = navItems.filter(
    (item) => canSeeNavItem(item, user?.role)
  ).filter((item, index, list) => list.findIndex((other) => other.to === item.to) === index);
  // Some roles want their daily pages first; everything else follows in the usual order.
  const firstPages = ROLE_FIRST_PAGES[user?.role] || [];
  const rank = (item) => { const at = firstPages.indexOf(item.to); return at === -1 ? firstPages.length : at; };
  const visibleNavItems = firstPages.length ? [...roleItems].sort((x, y) => rank(x) - rank(y)) : roleItems;
  const otherSystem = useOtherSystem(user);
  useEffect(() => {
    if (!canSeeAdviceCount) {
      setAdviceUnreadCount(0);
      setUrgentAdviceCount(0);
      return undefined;
    }

    const fetchUnreadCount = async () => {
      try {
        const { data } = await api.get('/advice/unread-count');
        setAdviceUnreadCount(Number(data.count || 0));
        setUrgentAdviceCount(Number(data.urgentCount || 0));
      } catch {
        setAdviceUnreadCount(0);
        setUrgentAdviceCount(0);
      }
    };

    fetchUnreadCount();
    const intervalId = window.setInterval(fetchUnreadCount, 15000);
    return () => window.clearInterval(intervalId);
  }, [canSeeAdviceCount]);

  const togglePinned = () => {
    setPinned((prev) => {
      const next = !prev;
      try { localStorage.setItem(PIN_KEY, String(next)); } catch { /* optional */ }
      return next;
    });
    setHovered(false);
  };
  // Small delays so passing the cursor over the edge does not flicker it open/closed.
  const onEnter = () => { if (mobile || pinned) return; window.clearTimeout(hoverTimer.current); hoverTimer.current = window.setTimeout(() => setHovered(true), 120); };
  const onLeave = () => { if (mobile || pinned) return; window.clearTimeout(hoverTimer.current); hoverTimer.current = window.setTimeout(() => setHovered(false), 200); };
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  // Close the hover panel after a page is chosen.
  useEffect(() => { setHovered(false); }, [location.pathname]);

  const isCollapsed = mobile ? false : !(pinned || hovered);
  const [openGroups, setOpenGroups] = useState(readOpenGroups);
  // The open menu opens where it was left: collapsing (icons only) shortens the list and the browser scrolls it to the top.
  // While open, the place of the current page's link in the menu (how far below the menu's top) is kept - and the link
  // just clicked, at the click. When the menu opens again, the list is held so that link sits at the same place for the
  // whole opening animation (long names wrap while it widens, so a plain scroll position would land elsewhere).
  const navRef = useRef(null);
  const menuSpot = useRef({ top: null, offset: null });
  const placingUntil = useRef(0);
  const offsetOf = (nav, link) => (link ? link.getBoundingClientRect().top - nav.getBoundingClientRect().top : null);
  const keepSpot = (link) => {
    const nav = navRef.current;
    if (!nav || isCollapsed) return;
    menuSpot.current = { top: nav.scrollTop, offset: offsetOf(nav, link || nav.querySelector('a[aria-current="page"]')) };
  };
  const onNavScroll = () => { if (performance.now() > placingUntil.current) keepSpot(); };
  const onNavClick = (event) => { const link = event.target.closest?.('a'); if (link) keepSpot(link); };
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav || isCollapsed) return undefined;
    const { top, offset } = menuSpot.current;
    const place = () => {
      const active = nav.querySelector('a[aria-current="page"]');
      if (active && offset != null) nav.scrollTop += offsetOf(nav, active) - offset;
      else if (top != null) nav.scrollTop = top;
    };
    place();
    const until = performance.now() + 320;
    placingUntil.current = until + 50;
    let frame = 0;
    const step = () => { place(); if (performance.now() < until) frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [isCollapsed]); // eslint-disable-line react-hooks/exhaustive-deps

  const aside = (
    <aside
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      className={`${mobile ? 'fixed inset-y-0 left-0 z-50 flex w-72 max-w-[90vw] !h-dvh shadow-2xl' : `sidebar-compact flex ${isCollapsed ? 'w-16' : 'w-60'} sticky top-0 z-40 will-change-[width]`} h-screen flex-col overflow-visible bg-teal-950 text-offwhite-100 transition-[width] duration-200 ease-out`}
    >
      {/* Pin: keep the sidebar open; unpinned it opens on hover */}
      {!mobile && <button
        onClick={togglePinned}
        aria-label={pinned ? 'Unpin sidebar (open on hover)' : 'Keep sidebar open'}
        title={pinned ? 'Unpin: open only on hover' : 'Keep sidebar open'}
        className="absolute -right-3 top-6 h-6 w-6 rounded-full bg-teal-700 border border-teal-950 text-offwhite-100 flex items-center justify-center hover:bg-teal-600 transition-colors z-10"
      >
        {pinned ? <ChevronLeft size={13} /> : <ChevronRight size={13} />}
      </button>}

      <div
        className={`flex items-center gap-2.5 h-16 border-b border-offwhite-100/10 ${
          isCollapsed ? 'justify-center px-0' : 'px-6'
        }`}
      >
        <BrandLogo size="sm" />
        {!isCollapsed && <span className="max-w-[160px] font-display text-xs font-bold leading-tight">{user?.isSuperAdmin ? 'Manovaidya Business OS' : 'Manovaidya Operation System'}</span>}
        {mobile && <button type="button" onClick={onClose} aria-label="Close navigation" className="ml-auto p-2 text-teal-100/70 hover:text-offwhite-100"><X size={18} /></button>}
      </div>
      {user?.isSuperAdmin && <SystemTabs collapsed={isCollapsed} onNavigate={onClose} />}

      <nav ref={navRef} onScroll={onNavScroll} onClickCapture={onNavClick} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 py-4 scrollbar-thin">
        {otherSystem ? <SystemNav systemKey={otherSystem} collapsed={isCollapsed} onNavigate={onClose} /> : (() => {
        const renderItem = (item) => {
          if (item.type === 'stages') {
            return <StageMenu key="stages" collapsed={isCollapsed} onNavigate={onClose} />;
          }
          if (item.type === 'invoices') {
            return <InvoiceMenu key="invoices" collapsed={isCollapsed} onNavigate={onClose} />;
          }
          if (item.type === 'hr') {
            return <HrMenu key="hr" collapsed={isCollapsed} onNavigate={onClose} />;
          }
          const { to, icon: Icon, label, end } = item;
          const taskCount = to === '/admin/my-day' ? Object.values(taskCounts).reduce((sum, n) => sum + Number(n || 0), 0) : Number(taskCounts[to] || 0);
          const showEmergencyAlert = to === '/admin/request-for-advice' && urgentAdviceCount > 0;
          // Waiting queries show as the orange count (like every pending page); "! n" marks the emergencies.
          const showAdviceBadge = to === '/admin/request-for-advice' && (showEmergencyAlert || (adviceUnreadCount > 0 && !taskCount));
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onClose}
              title={isCollapsed ? label : undefined}
              className={({ isActive }) =>
                `relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium leading-tight transition-colors duration-150 ${
                  isCollapsed ? 'justify-center px-0' : ''
                } ${
                  showEmergencyAlert
                    ? 'animate-pulse bg-[#B42318] text-white shadow-sm hover:bg-[#971B12]'
                    :
                  isActive
                    ? 'bg-teal-700 text-offwhite-100 shadow-sm'
                    : 'text-teal-100/70 hover:bg-teal-800 hover:text-offwhite-100'
                }`
              }
            >
              <Icon size={16} strokeWidth={2} className="shrink-0" />
              {!isCollapsed && (
                <>
                  <span className="min-w-0 flex-1 break-words">{label}</span>
                  {taskCount > 0 && <span className="rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-bold text-white" title="Waiting for you">{taskCount > 99 ? '99+' : taskCount}</span>}
                  {showAdviceBadge && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${showEmergencyAlert ? 'bg-white text-[#B42318]' : 'bg-[#D9B66F] text-teal-950'}`}>
                      {showEmergencyAlert ? `! ${urgentAdviceCount > 99 ? '99+' : urgentAdviceCount}` : adviceUnreadCount > 99 ? '99+' : adviceUnreadCount}
                    </span>
                  )}
                </>
              )}
              {isCollapsed && taskCount > 0 && !showAdviceBadge && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-orange-500" />}
              {isCollapsed && showAdviceBadge && (
                <span className={`absolute right-1 top-1 h-2.5 w-2.5 rounded-full ${showEmergencyAlert ? 'bg-white' : 'bg-[#D9B66F]'}`} />
              )}
            </NavLink>
          );
        };
        const countOf = (item) => (item.to === '/admin/my-day' ? 0 : Number(taskCounts[item.to] || 0));
        const hrItem = visibleNavItems.find((item) => item.type === 'hr');
        // Order inside the menu: home pages, the role's own work, patient pages, then reference pages at the bottom.
        const TOP = ['/admin/my-day', ...(user?.role === ROLES.DOCTOR ? ['/admin/exception-payments'] : []), '/admin/team-pending', '/admin'];
        const REFERENCE = ['/admin/knowledge-library', '/admin/enquiries'];
        const top = visibleNavItems.filter((item) => TOP.includes(item.to));
        const reference = visibleNavItems.filter((item) => REFERENCE.includes(item.to));
        const patientPages = visibleNavItems.filter((item) => !item.group && item.type !== 'hr' && !TOP.includes(item.to) && !REFERENCE.includes(item.to));
        const workPages = visibleNavItems.filter((item) => item.group && !TOP.includes(item.to));
        const home = HOME_GROUP[user?.role];
        // Admin and Doctor see every department, so every department keeps its own group.
        const fullMenu = isAdminLike(user) || user?.role === ROLES.DOCTOR;
        const allGroups = NAV_GROUPS
          .map((group) => ({ group, items: workPages.filter((item) => item.group === group.key) }))
          .filter((g) => g.items.length);
        const groups = allGroups.filter((g) => fullMenu || g.items.length > 2 || g.group.key === home)
          .sort((a, b) => (b.group.key === home) - (a.group.key === home));
        const loose = allGroups.filter((g) => !groups.includes(g)).flatMap((g) => g.items);
        const divider = (key) => <div key={key} className="my-2 border-t border-offwhite-100/10" />;
        // Collapsed bar, or all work in one department: a plain list in the same order.
        // Only Admin and Doctor get department groups; every other role gets a plain list.
        if (isCollapsed || !fullMenu || allGroups.length <= 1) {
          return <>
            {top.map(renderItem)}
            {workPages.length > 0 && divider('d1')}
            {workPages.map(renderItem)}
            {patientPages.length > 0 && divider('d2')}
            {patientPages.map(renderItem)}
            {reference.length > 0 && divider('d3')}
            {reference.map(renderItem)}
            {hrItem && renderItem(hrItem)}
          </>;
        }
        const isActiveIn = (items) => items.some((item) => item.to && (item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)));
        const groupList = (list) => list.map(({ group, items }) => {
            const active = isActiveIn(items);
            const stored = openGroups[group.key];
            const open = stored === undefined ? active || group.key === home : stored || active;
            return <NavGroup key={group.key} group={group} items={items} open={open} active={active} count={items.reduce((sum, item) => sum + countOf(item), 0)} renderItem={renderItem}
              onToggle={() => setOpenGroups((prev) => { const next = { ...prev, [group.key]: !open }; try { localStorage.setItem(GROUP_STORAGE_KEY, JSON.stringify(next)); } catch { /* optional */ } return next; })} />;
          });
        if (!fullMenu) {
          // Department roles: home, own department (open), its smaller tasks, patient pages, other departments, reference.
          const own = groups.filter((g) => g.group.key === home);
          const others = groups.filter((g) => g.group.key !== home);
          return <>
            {top.map(renderItem)}
            {divider('d1')}
            {groupList(own)}
            {loose.map(renderItem)}
            {others.length > 0 && groupList(others)}
            {divider('d2')}
            {patientPages.map(renderItem)}
            {reference.length > 0 && divider('d3')}
            {reference.map(renderItem)}
            {hrItem && renderItem(hrItem)}
          </>;
        }
        return <>
          {top.map(renderItem)}
          {patientPages.map(renderItem)}
          {reference.map(renderItem)}
          {loose.map(renderItem)}
          <div className="my-2 border-t border-offwhite-100/10" />
          {groups.map(({ group, items }) => {
            const active = isActiveIn(items);
            const stored = openGroups[group.key];
            const open = stored === undefined ? active || group.key === home : stored || active;
            return <NavGroup key={group.key} group={group} items={items} open={open} active={active} count={items.reduce((sum, item) => sum + countOf(item), 0)} renderItem={renderItem}
              onToggle={() => setOpenGroups((prev) => { const next = { ...prev, [group.key]: !open }; try { localStorage.setItem(GROUP_STORAGE_KEY, JSON.stringify(next)); } catch { /* optional */ } return next; })} />;
          })}
          {hrItem && renderItem(hrItem)}
        </>;
        })()}
      </nav>

      <div className="shrink-0 border-t border-offwhite-100/10 px-3 py-4">
        {!isCollapsed && (
          <div className="px-3.5 py-2 mb-2">
            <p className="text-sm font-semibold truncate">{user?.name}</p>
            <p className="text-xs text-teal-100/50 truncate">{user?.roleLabel}</p>
          </div>
        )}
        <button
          onClick={logout}
          title={isCollapsed ? 'Log out' : undefined}
          className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium text-teal-100/70 hover:bg-teal-800 hover:text-offwhite-100 transition-colors duration-150 ${
            isCollapsed ? 'justify-center px-0' : ''
          }`}
        >
          <LogOut size={17} strokeWidth={2} className="shrink-0" />
          {!isCollapsed && 'Log out'}
        </button>
      </div>
    </aside>
  );
  if (mobile) return aside;
  // Desktop: the sidebar sits beside the page, so the page narrows and widens with it as it opens and closes.
  // The page stays joined to the sidebar and moves with it, but in one step: its space changes at once (no width
  // animation here) and only the sidebar itself animates, so heavy pages (Control Room) are laid out once per
  // open / close instead of on every frame - quick passes of the cursor stay smooth.
  return <div className={`hidden shrink-0 bg-teal-950 md:block ${isCollapsed ? 'w-16' : 'w-60'}`}>{aside}</div>;
};

export default Sidebar;
