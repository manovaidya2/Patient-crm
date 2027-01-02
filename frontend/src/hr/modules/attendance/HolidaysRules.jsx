import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Settings2 } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import { useAuth } from '../../../context/AuthContext.jsx';
import { WEEKDAYS, addMinutes, formatClock, formatDay, isHrAdminUser, todayDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { DataTable, Loading, Notice, Panel } from '../../components/HrUi.jsx';

// The holiday calendar and the attendance rules, from HR Settings (changed there by the HR Admin).
export default function HolidaysRules() {
  const { user } = useAuth();
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    api.get('/hr/settings', { skipCache: true }).then(({ data }) => { if (live) setSettings(data.settings); }).catch((err) => { if (live) setError(errorText(err, 'Settings could not be loaded.')); });
    return () => { live = false; };
  }, []);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!settings) return <Loading />;
  const today = todayDay();
  const edit = isHrAdminUser(user) && <Link to={HR_PAGES.settings}><Button size="sm" variant="outline"><Settings2 size={14} />Change in HR Settings</Button></Link>;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Holiday calendar" hint="Holidays are marked O on the register by themselves." action={edit}>
        <DataTable rows={settings.holidays} rowKey={(h) => h.date} empty="No holiday added yet. The HR Admin adds them in HR Settings." columns={[
          { key: 'date', label: 'Date', render: (h) => <span className={h.date < today ? 'text-charcoal/45' : ''}>{formatDay(h.date, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</span> },
          { key: 'name', label: 'Holiday', render: (h) => <span className={`font-semibold ${h.date < today ? 'text-charcoal/45' : ''}`}>{h.name}</span> },
        ]} />
      </Panel>
      <Panel title="Rules" hint="Applied by themselves when staff press Start day, Start lunch, Tea break and End day." action={edit}>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-charcoal/80">
          <li>Office timing {formatClock(settings.shiftStart)} to {formatClock(settings.shiftEnd)}. A person's own timing on their profile is used for them, and every limit below is counted from it.</li>
          <li>Start by {formatClock(addMinutes(settings.shiftStart, settings.graceMinutes))} ({settings.graceMinutes} minutes grace): on time. After that, before {formatClock(addMinutes(settings.shiftStart, settings.shortLeaveUntilMinutes))}: <b>Short leave</b>. From {formatClock(addMinutes(settings.shiftStart, settings.shortLeaveUntilMinutes))}, before {formatClock(addMinutes(settings.shiftStart, settings.halfDayUntilMinutes))}: <b>Half day</b>. Later: <b>Absent</b>.</li>
          <li>End at {formatClock(settings.shiftEnd)} or later: on time. From {formatClock(addMinutes(settings.shiftEnd, -settings.earlyShortLeaveMinutes))}: <b>Short leave</b>. From {formatClock(addMinutes(settings.shiftStart, settings.halfDayLeaveAfterMinutes))}: <b>Half day</b>. Earlier: <b>Absent</b>. Late and early on the same day: Half day (Absent when it is a half day at both ends).</li>
          <li>Every month {settings.shortLeavesFree} short leave{settings.shortLeavesFree === 1 ? '' : 's'} and {settings.halfDaysFree} half day{settings.halfDaysFree === 1 ? '' : 's'} are free (paid in full). After that, each short leave cuts {settings.shortLeaveCutDays} of a day's pay and each half day cuts half a day's pay{settings.halfDayFrom === 'leave' ? ' (or half a day of paid leave, while any is left)' : ''}. An approved half-day leave has no penalty.</li>
          <li>A day's pay = the monthly salary ÷ the days set for that person on the Salary tab (30, 31, 26 or the calendar days of the month). Absent and unpaid leave cut one day's pay.</li>
          <li>Lunch: {settings.lunchMinutes} minutes. Tea break: one a day after the lunch, {settings.teaMinutes} minutes. Both are not counted as working time, the person's screen stays locked during them, and a longer break is flagged.</li>
          <li>A full day is at least {settings.fullDayHours} hours of work; a shorter day is shown in red in the Daily register and the Hours report; under {settings.absentBelowHours} hours the day is Absent.</li>
          <li>Leave is marked in the Daily register (Status box) or by a leave request: both make an approved leave that comes off the balance.</li>
          <li>Weekly off: {WEEKDAYS[settings.weeklyOff]} (the clinic is closed). A different weekly off can be set on a person's profile.</li>
          <li>End day not pressed: half an hour after the shift ends ({formatClock(addMinutes(settings.shiftEnd, 30))} for the office shift) the system ends the day at the shift end and flags it "Day ended by the system".</li>
          <li>{settings.unmarkedDay === 'absent' ? `From ${settings.absentFrom}, a working day with no Start day and no leave is Absent: the system marks it at ${formatClock(addMinutes(settings.shiftEnd, 30))} (half an hour after the shift ends).` : `Days not marked count as ${settings.unmarkedDay === 'unpaid' ? 'loss of pay' : 'paid'} in payroll. Mark attendance before payroll is verified.`}</li>
          <li>Leave: {settings.leaveTypes.map((t) => `${t.code} ${t.name}${t.daysPerYear ? ` ${t.daysPerYear} a year` : ''}${t.paid === false ? ' (unpaid)' : ''}`).join('; ')}.</li>
          <li>Once a month's payroll is approved, that month's attendance is locked until the HR Admin reopens the payroll.</li>
          <li>Check festival dates every year before adding them.</li>
        </ul>
      </Panel>
    </div>
  );
}
