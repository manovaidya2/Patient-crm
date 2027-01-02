import { useSearchParams } from 'react-router-dom';
import { CalendarDays, X } from 'lucide-react';
import JourneyBar from '../../components/JourneyBar.jsx';
import usePeople from '../../usePeople.js';
import { PageHeader, Tabs } from '../../components/HrUi.jsx';
import AttendanceToday from './AttendanceToday.jsx';
import AttendanceMonth from './AttendanceMonth.jsx';
import HoursReport from './HoursReport.jsx';
import LeaveRequests from './LeaveRequests.jsx';
import LeaveBalances from './LeaveBalances.jsx';
import HolidaysRules from './HolidaysRules.jsx';
import WorkFromHome from './WorkFromHome.jsx';
import AttendanceChanges from './AttendanceChanges.jsx';
import { useAuth } from '../../../context/AuthContext.jsx';

const TABS = [
  { key: 'today', label: 'Daily register' },
  { key: 'month', label: 'Monthly register' },
  { key: 'hours', label: 'Hours report' },
  { key: 'leave', label: 'Leave requests' },
  { key: 'wfh', label: 'Work from home' },
  { key: 'balance', label: 'Leave balance' },
  { key: 'holidays', label: 'Holidays and rules' },
];
// Only the Super Admin (asked 2026-12-21): every mark set or changed by hand, and who did it.
const OWNER_TABS = [{ key: 'changes', label: 'Changes by HR' }];

// Attendance & Leave (sample page "hratt"): mark the day, see the month, decide leave, keep balances.
// ?tab=today|month|hours|leave|wfh|balance|holidays (and changes, Super Admin only) opens a tab; ?person=<id from the Employees list> shows that person only
// (their month first) and fills them in on a new leave request.
export default function Attendance() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const tabs = user?.isSuperAdmin ? [...TABS, ...OWNER_TABS] : TABS;
  const personId = params.get('person') || '';
  const { everyone } = usePeople();
  const person = personId ? everyone.find((p) => p.id === personId || p.profileId === personId) : null;
  const tab = tabs.some((t) => t.key === params.get('tab')) ? params.get('tab') : personId ? 'month' : 'today';
  const set = (key, value) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: true }); };
  return (
    <div className="space-y-5">
      <JourneyBar kind="people" current="attendance" />
      <PageHeader title="Attendance & Leave" icon={CalendarDays}>
        The daily register with start, lunch and end, the month at a glance, the hours report, leave requests and balances. Approved leave also shows on the Care Schedule for people with a login.
      </PageHeader>
      <Tabs tabs={tabs} value={tab} onChange={(key) => set('tab', key)} />
      {personId && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-charcoal/75">
          Showing <strong className="text-charcoal">{person?.name || 'one person'}</strong> only.
          <button type="button" onClick={() => set('person', '')} className="inline-flex items-center gap-1 rounded-full bg-[#FBF0DC] px-2.5 py-1 text-xs font-semibold text-[#7C5B2E]"><X size={12} aria-hidden="true" />Show everyone</button>
        </p>
      )}
      {tab === 'today' && <AttendanceToday personId={personId} />}
      {tab === 'month' && <AttendanceMonth personId={personId} />}
      {tab === 'hours' && <HoursReport personId={personId} />}
      {tab === 'leave' && <LeaveRequests personId={personId} />}
      {tab === 'wfh' && <WorkFromHome personId={personId} profileId={person?.profileId || ''} />}
      {tab === 'balance' && <LeaveBalances personId={personId} />}
      {tab === 'holidays' && <HolidaysRules />}
      {tab === 'changes' && <AttendanceChanges />}
    </div>
  );
}
