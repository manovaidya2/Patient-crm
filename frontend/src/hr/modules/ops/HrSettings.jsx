import { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Plus, Settings2, Trash2, X } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import { WEEKDAYS, addMinutes, formatClock, formatDay, formatStamp } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Empty, Field, Loading, Notice, PageHeader, Panel, inputClass } from '../../components/HrUi.jsx';
import { NUMBER_KEYS, LeaveTypesEditor, LeaveBlockSettings, MoreSettings } from './SettingsParts.jsx';

const formOf = (settings) => ({
  shiftStart: settings.shiftStart, shiftEnd: settings.shiftEnd, graceMinutes: String(settings.graceMinutes),
  weeklyOff: settings.weeklyOff, probationDays: String(settings.probationDays),
  departments: [...settings.departments], holidays: settings.holidays.map((holiday) => ({ ...holiday })),
  // Every other rule the HR modules read (numbers kept as text while typing).
  ...Object.fromEntries(NUMBER_KEYS.map((key) => [key, String(settings[key] ?? '')])),
  pfOn: Boolean(settings.pfOn), esiOn: Boolean(settings.esiOn), unmarkedDay: settings.unmarkedDay || 'paid', absentFrom: settings.absentFrom || '', halfDayFrom: settings.halfDayFrom || 'salary', leaveBlockType: settings.leaveBlockType || 'CL',
  leaveTypes: (settings.leaveTypes || []).map((row) => ({ ...row, daysPerYear: String(row.daysPerYear ?? 0) })),
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The office rules the HR system works with. The HR Admin and the Super Admin change them; HR reads them.
export default function HrSettings() {
  const [settings, setSettings] = useState(null);
  const [can, setCan] = useState({});
  const [form, setForm] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [department, setDepartment] = useState('');
  const [holiday, setHoliday] = useState({ date: '', name: '' });

  useEffect(() => {
    let live = true;
    api.get('/hr/settings', { skipCache: true })
      .then(({ data }) => { if (live) { setSettings(data.settings); setCan(data.can || {}); setForm(formOf(data.settings)); } })
      .catch((err) => { if (live) setLoadError(errorText(err, 'HR Settings could not be loaded. Check the connection and reload.')); });
    return () => { live = false; };
  }, []);

  const start = useMemo(() => (settings ? formOf(settings) : null), [settings]);
  if (loadError) return <Notice tone="error">{loadError}</Notice>;
  if (!form) return <Loading>Loading HR Settings...</Loading>;

  const locked = !can.editSettings;
  const dirty = !same(form, start);
  const change = (patch) => { setNotice(''); setError(''); setForm((prev) => ({ ...prev, ...patch })); };
  const today = new Date().toLocaleDateString('en-CA');

  const addDepartment = () => {
    const name = department.trim().replace(/\s+/g, ' ');
    if (!name) return;
    if (form.departments.some((existing) => existing.toLowerCase() === name.toLowerCase())) { setError(`"${name}" is already in the list.`); return; }
    change({ departments: [...form.departments, name] });
    setDepartment('');
  };
  const addHoliday = () => {
    const name = holiday.name.trim();
    if (!holiday.date || !name) { setError('Choose the date and name the holiday.'); return; }
    if (form.holidays.some((existing) => existing.date === holiday.date)) { setError(`${formatDay(holiday.date)} is already in the list.`); return; }
    change({ holidays: [...form.holidays, { date: holiday.date, name }].sort((a, b) => a.date.localeCompare(b.date)) });
    setHoliday({ date: '', name: '' });
  };

  const save = async () => {
    // Only the parts that were changed are sent (everything, when the starting values are being confirmed as they are).
    const body = dirty ? Object.fromEntries(Object.entries(form).filter(([key, value]) => !same(value, start[key]))) : { ...form };
    if (body.shiftStart !== undefined || body.shiftEnd !== undefined) Object.assign(body, { shiftStart: form.shiftStart, shiftEnd: form.shiftEnd });
    setBusy(true); setError(''); setNotice('');
    try {
      const { data } = await api.put('/hr/settings', body);
      setSettings(data.settings); setForm(formOf(data.settings)); setNotice('HR Settings saved.');
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  const upcoming = form.holidays.filter((row) => row.date >= today);
  const past = form.holidays.filter((row) => row.date < today);

  return (
    <div className="space-y-5 pb-20">
      <PageHeader title="HR Settings" icon={Settings2}>
        Every rule the HR system works with: timing, weekly off, holidays, leave, joining and notice, interviews, performance and payroll. Each employee can have their own timing and weekly off on their profile.
      </PageHeader>

      {locked && <Notice>You can read these settings. Only the HR Admin or the Super Admin can change them.</Notice>}
      {!settings.saved && !locked && <Notice>These are the starting values. Check them once and save.</Notice>}
      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Office timing" hint="The shift everyone follows unless their profile has its own timing. The grace is how late a start still counts as on time.">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Start time"><input className={inputClass} type="time" disabled={locked} value={form.shiftStart} onChange={(event) => change({ shiftStart: event.target.value })} /></Field>
            <Field label="End time"><input className={inputClass} type="time" disabled={locked} value={form.shiftEnd} onChange={(event) => change({ shiftEnd: event.target.value })} /></Field>
            <Field label="Grace (minutes)" className="col-span-2 sm:col-span-1"><input className={inputClass} type="number" min={0} max={120} disabled={locked} value={form.graceMinutes} onChange={(event) => change({ graceMinutes: event.target.value })} /></Field>
          </div>
          <p className="mt-3 rounded-lg bg-offwhite-100 px-3 py-2 text-[13px] text-charcoal/75">
            Office hours {formatClock(form.shiftStart)} to {formatClock(form.shiftEnd)}. A start after <strong className="text-charcoal">{formatClock(addMinutes(form.shiftStart, form.graceMinutes))}</strong> is a Short leave, a Half day or Absent by how late it is (Attendance rules, below).
          </p>
        </Panel>

        <Panel title="Weekly off and probation">
          <Field label="Weekly off" hint="The day the office is closed. The clinic is closed on Wednesday.">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Weekly off">
              {WEEKDAYS.map((day, index) => (
                <button key={day} type="button" role="radio" aria-checked={form.weeklyOff === index} disabled={locked} onClick={() => change({ weeklyOff: index })}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed ${form.weeklyOff === index ? 'border-teal-700 bg-teal-700 text-white' : 'border-cardline bg-white text-charcoal/75 enabled:hover:border-sage/60 disabled:opacity-60'}`}>
                  {day.slice(0, 3)}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Probation (days)" hint="From the joining date. HR is reminded 30 days before it ends." className="mt-4 max-w-[12rem]">
            <input className={inputClass} type="number" min={0} max={365} disabled={locked} value={form.probationDays} onChange={(event) => change({ probationDays: event.target.value })} />
          </Field>
        </Panel>

        <Panel title="Departments" hint="The list offered on an employee's profile. Removing one here does not change anyone already in it.">
          <ul className="flex flex-wrap gap-1.5">
            {form.departments.map((name) => (
              <li key={name} className="inline-flex items-center gap-1 rounded-full border border-cardline bg-offwhite-100 py-1 pl-3 pr-1 text-[13px] text-charcoal">
                {name}
                {!locked && <button type="button" aria-label={`Remove ${name}`} title="Remove" className="rounded-full p-1 text-charcoal/45 hover:bg-[#FBECE9] hover:text-[#8C3B2E]" onClick={() => change({ departments: form.departments.filter((existing) => existing !== name) })}><X size={12} /></button>}
                {locked && <span className="w-2" />}
              </li>
            ))}
          </ul>
          {!locked && (
            <form className="mt-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); addDepartment(); }}>
              <input className={inputClass} maxLength={60} value={department} onChange={(event) => setDepartment(event.target.value)} placeholder="New department" aria-label="New department" />
              <Button type="submit" variant="outline" disabled={!department.trim()}><Plus size={14} />Add</Button>
            </form>
          )}
        </Panel>

        <Panel title="Holidays" hint="Days the office is closed besides the weekly off.">
          {form.holidays.length === 0 && <Empty>No holiday added yet.</Empty>}
          <ul className="divide-y divide-[#F0E8D8]">
            {[...upcoming, ...past].map((row) => (
              <li key={row.date} className={`flex items-center gap-3 py-2 text-sm ${row.date < today ? 'text-charcoal/45' : 'text-charcoal'}`}>
                <span className="w-32 shrink-0 text-[13px] tabular-nums">{formatDay(row.date, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</span>
                <span className="min-w-0 flex-1 truncate font-semibold">{row.name}</span>
                {!locked && <button type="button" aria-label={`Remove ${row.name}`} title="Remove" className="rounded-md p-1.5 text-charcoal/45 hover:bg-[#FBECE9] hover:text-[#8C3B2E]" onClick={() => change({ holidays: form.holidays.filter((existing) => existing.date !== row.date) })}><Trash2 size={14} /></button>}
              </li>
            ))}
          </ul>
          {!locked && (
            <form className="mt-3 grid gap-2 sm:grid-cols-[auto_1fr_auto]" onSubmit={(event) => { event.preventDefault(); addHoliday(); }}>
              <input className={inputClass} type="date" value={holiday.date} onChange={(event) => setHoliday({ ...holiday, date: event.target.value })} aria-label="Holiday date" />
              <input className={inputClass} maxLength={80} value={holiday.name} onChange={(event) => setHoliday({ ...holiday, name: event.target.value })} placeholder="e.g. Diwali" aria-label="Holiday name" />
              <Button type="submit" variant="outline" disabled={!holiday.date || !holiday.name.trim()}><CalendarPlus size={14} />Add</Button>
            </form>
          )}
        </Panel>
      </div>

      <MoreSettings form={form} change={change} locked={locked} />
      <LeaveTypesEditor rows={form.leaveTypes} onChange={(leaveTypes) => change({ leaveTypes })} locked={locked} />
      <LeaveBlockSettings form={form} change={change} locked={locked} />

      {settings.updatedByName && <p className="text-xs text-charcoal/50">Last saved by {settings.updatedByName}{settings.updatedAt ? ` on ${formatStamp(settings.updatedAt)}` : ''}.</p>}

      {!locked && (dirty || !settings.saved) && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-cardline bg-white/95 px-4 py-3 backdrop-blur md:left-16">
          <div className="mx-auto flex max-w-5xl items-center justify-end gap-3">
            <p className="mr-auto text-[13px] text-charcoal/65">{dirty ? 'You have changes that are not saved.' : 'Starting values: save to confirm them.'}</p>
            {dirty && <Button variant="outline" disabled={busy} onClick={() => { setForm(formOf(settings)); setError(''); }}>Discard</Button>}
            <Button disabled={busy} onClick={save}>{busy ? 'Saving...' : 'Save settings'}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
