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
      <Panel title="Rules" action={edit}>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-charcoal/80">
          <li>Office timing {formatClock(settings.shiftStart)} to {formatClock(settings.shiftEnd)}. A start after {formatClock(addMinutes(settings.shiftStart, settings.graceMinutes))} ({settings.graceMinutes} minutes grace) is Late. A person's own timing on their profile is used for them.</li>
          <li>{settings.lateToHalfDay ? `Every ${settings.lateToHalfDay} late marks in a month cost half a day of pay.` : 'Late marks do not cost pay.'}</li>
          <li>Weekly off: {WEEKDAYS[settings.weeklyOff]} (the clinic is closed). A different weekly off can be set on a person's profile.</li>
          <li>Days not marked count as {settings.unmarkedDay === 'unpaid' ? 'loss of pay' : 'paid'} in payroll. Mark attendance before payroll is verified.</li>
          <li>Leave: {settings.leaveTypes.map((t) => `${t.code} ${t.name}${t.daysPerYear ? ` ${t.daysPerYear} a year` : ''}${t.paid === false ? ' (unpaid)' : ''}`).join('; ')}.</li>
          <li>Once a month's payroll is approved, that month's attendance is locked until the HR Admin reopens the payroll.</li>
          <li>Check festival dates every year before adding them.</li>
        </ul>
      </Panel>
    </div>
  );
}
