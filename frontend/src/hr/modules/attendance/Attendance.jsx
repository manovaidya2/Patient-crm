import { useSearchParams } from 'react-router-dom';
import { CalendarDays } from 'lucide-react';
import JourneyBar from '../../components/JourneyBar.jsx';
import { PageHeader, Tabs } from '../../components/HrUi.jsx';
import AttendanceToday from './AttendanceToday.jsx';
import AttendanceMonth from './AttendanceMonth.jsx';
import LeaveRequests from './LeaveRequests.jsx';
import LeaveBalances from './LeaveBalances.jsx';
import HolidaysRules from './HolidaysRules.jsx';

const TABS = [
  { key: 'today', label: 'Daily register' },
  { key: 'month', label: 'Monthly register' },
  { key: 'leave', label: 'Leave requests' },
  { key: 'balance', label: 'Leave balance' },
  { key: 'holidays', label: 'Holidays and rules' },
];

// Attendance & Leave (sample page "hratt"): mark the day, see the month, decide leave, keep balances.
export default function Attendance() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'today';
  const open = (key) => { const next = new URLSearchParams(params); next.set('tab', key); setParams(next, { replace: true }); };
  return (
    <div className="space-y-5">
      <JourneyBar kind="people" current="attendance" />
      <PageHeader title="Attendance & Leave" icon={CalendarDays}>
        The daily register, the month at a glance, leave requests and balances. Approved leave also shows on the Care Schedule for people with a login.
      </PageHeader>
      <Tabs tabs={TABS} value={tab} onChange={open} />
      {tab === 'today' && <AttendanceToday />}
      {tab === 'month' && <AttendanceMonth />}
      {tab === 'leave' && <LeaveRequests />}
      {tab === 'balance' && <LeaveBalances />}
      {tab === 'holidays' && <HolidaysRules />}
    </div>
  );
}
