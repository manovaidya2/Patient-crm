import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCheck, Download } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { WEEKDAYS, addMinutes, formatClock, formatDay, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Avatar, Empty, Field, Loading, Notice, TodayTile, inputClass } from '../../components/HrUi.jsx';
import { AWAY_CODES, FLAG_TEXT, codeName, downloadCsv, flagText, flagTone, hoursText, isTimelessAbsent, isUnderHours } from './shared.js';
import StatusSelect, { leaveOf, statusValue } from './StatusSelect.jsx';

const TIMES = [['inTime', 'Start'], ['lunchOut', 'Lunch out'], ['lunchIn', 'Lunch in'], ['teaOut', 'Tea out'], ['teaIn', 'Tea in'], ['outTime', 'End']];
const timesOf = (mark) => Object.fromEntries(TIMES.map(([key]) => [key, mark?.[key] || '']));
const NOTE_TONE = { L: 'text-[#7C5B2E]', H: 'text-[#9F1D1D]', A: 'text-[#9F1D1D]' };
const FILTERS = [['all', 'Everyone'], ['unmarked', 'Not marked yet'], ['under', 'Worked under the full-day hours'], ['exceptions', 'Short leave, half day, absent, flags'], ['leave', 'On leave'], ['open', 'Day not ended']];

// Where the person is right now (today), or what is missing (an earlier day).
const liveOf = (mark, isToday) => {
  if (!mark?.inTime || mark.outTime) return null;
  if (!isToday) return { text: 'End missing', tone: 'amber' };
  if (mark.lunchOut && !mark.lunchIn) return { text: 'On lunch', tone: 'amber' };
  return mark.teaOut && !mark.teaIn ? { text: 'On tea break', tone: 'amber' } : { text: 'Working', tone: 'green' };
};
const isException = (mark, isToday) => Boolean(mark && (['L', 'H', 'A'].includes(mark.code) || mark.flags?.length || (!isToday && mark.inTime && !mark.outTime)));

// The daily register: one row per person, with start, lunch, tea break, end and the hours worked. A day worked under
// the full-day hours (8) stands out in red. Staff fill it themselves with Start day / Start lunch / Tea break / End day; the attendance rules (HR Settings) decide what the day counts as. HR marks the
// rest, chooses leave by its type, and corrects mistakes (a status set by hand on a day with times needs a reason).
export default function AttendanceToday({ personId = '' }) {
  const [date, setDate] = useState(todayDay());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState({}); // personId -> true
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [show, setShow] = useState('all');
  const [byHand, setByHand] = useState(null); // { row, code, reason }

  const load = useCallback(() => {
    setError('');
    return api.get('/hr/attendance/day', { params: { date }, skipCache: true })
      .then(({ data: body }) => setData(body))
      .catch((err) => setError(errorText(err, 'The register could not be loaded. Check the connection and reload.')));
  }, [date]);
  useEffect(() => { setData(null); load(); }, [load]);
  // Today moves by itself (people start, go to lunch, end): refreshed every two minutes while nothing is being typed.
  useEffect(() => {
    if (date !== todayDay()) return undefined;
    const timer = window.setInterval(() => { if (!['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) load(); }, 2 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [date, load]);

  const send = async (row, body, { reload = false } = {}) => {
    setSaving((s) => ({ ...s, [row.id]: true })); setError(''); setNotice('');
    try {
      const { data: saved } = await api.put(`/hr/attendance/day/${row.id}`, { date, ...body });
      setData((prev) => {
        const rows = prev.rows.map((r) => (r.id === row.id ? { ...r, profileId: saved.profileId, mark: saved.mark } : r));
        const expected = rows.filter((r) => !r.auto);
        return { ...prev, rows, counts: { ...prev.counts, marked: expected.filter((r) => r.mark).length } };
      });
      // A leave changes the balance shown in the status box.
      if (reload) load();
      return true;
    } catch (err) { setError(`${row.name}: ${errorText(err)}`); return false; } finally { setSaving((s) => ({ ...s, [row.id]: false })); }
  };
  const pickStatus = (row, value) => {
    const mark = row.mark;
    const times = timesOf(mark);
    const wasLeave = Boolean(mark?.leave);
    const leave = leaveOf(value);
    if (leave) return send(row, { ...leave, ...(leave.halfDay ? times : {}) }, { reload: true });
    // Back to "not marked": a day with times goes back to what the rules say; a day without is cleared.
    if (!value) return send(row, times.inTime ? { ...times, dropLeave: true } : { code: '' }, { reload: wasLeave });
    if (AWAY_CODES.includes(value) || !times.inTime) return send(row, { code: value, dropLeave: true }, { reload: wasLeave });
    // A status set by hand on a day that has times goes against the rules: the reason is asked.
    setByHand({ row, code: value, reason: '' });
    return null;
  };
  const saveByHand = async (event) => {
    event.preventDefault();
    const { row, code, reason } = byHand;
    const done = await send(row, { ...timesOf(row.mark), code, regularise: reason.trim(), dropLeave: true }, { reload: Boolean(row.mark?.leave) });
    if (done) setByHand(null);
  };
  const saveTime = (row, key, value) => {
    const mark = row.mark;
    if ((mark?.[key] || '') === value) return null;
    const times = { ...timesOf(mark), [key]: value };
    if (mark?.leave) return mark.half ? send(row, { leaveType: mark.leaveType, halfDay: true, ...times }) : null;
    if (TIMES.every(([name]) => !times[name])) return send(row, { code: '' });
    // A day HR set by hand keeps its status and reason; otherwise the rules decide from the times.
    return send(row, mark?.regularised ? { ...times, code: mark.code, regularise: mark.regularised.reason } : times);
  };
  const markAll = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: body } = await api.post('/hr/attendance/day/mark-present', { date });
      setNotice(body.marked ? `${body.marked} people marked present.` : 'Everyone is already marked.');
      await load();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  const isToday = date === todayDay();
  const all = data?.rows || [];
  const words = query.trim().toLowerCase();
  const rows = all.filter((r) => !personId || r.id === personId || r.profileId === personId)
    .filter((r) => !words || `${r.name} ${r.code} ${r.designation} ${r.department}`.toLowerCase().includes(words))
    .filter((r) => show === 'all' || (show === 'unmarked' && !r.mark && !r.auto) || (show === 'under' && isUnderHours(r.mark)) || (show === 'exceptions' && isException(r.mark, isToday)) || (show === 'leave' && r.mark?.leave) || (show === 'open' && r.mark?.inTime && !r.mark.outTime));
  const counts = data?.counts || { expected: 0, marked: 0 };
  const count = (test) => all.filter((r) => r.mark && test(r.mark)).length;
  const rules = data?.rules;
  const under = all.filter((r) => isUnderHours(r.mark));
  const onBreak = (m) => m.inTime && !m.outTime && ((m.lunchOut && !m.lunchIn) || (m.teaOut && !m.teaIn));
  const exportCsv = () => downloadCsv(`attendance-${date}.csv`, [
    ['Name', 'Employee code', 'Department', 'Status', 'Leave', 'Start', 'Lunch out', 'Lunch in', 'Tea out', 'Tea in', 'End', 'Worked', 'Lunch (min)', 'Tea (min)', 'Reason', 'Flags', 'Marked by'],
    ...all.map((r) => [r.name, r.code, r.department, r.mark ? `${codeName(r.mark.code)}${r.mark.half ? ' (half day)' : ''}` : r.auto ? codeName(r.auto) : 'Not marked', r.mark?.leaveName || '', r.mark?.inTime || '', r.mark?.lunchOut || '', r.mark?.lunchIn || '', r.mark?.teaOut || '', r.mark?.teaIn || '', r.mark?.outTime || '',
      hoursText(r.mark?.workMinutes), r.mark?.lunchMinutes ?? '', r.mark?.teaMinutes ?? '', r.mark?.regularised ? `Set by ${r.mark.regularised.byName}: ${r.mark.regularised.reason}` : r.mark?.ruleNote || '', (r.mark?.flags || []).map((f) => FLAG_TEXT[f] || f).join('; '), r.mark ? (r.mark.source === 'self' ? 'Self' : r.mark.byName) : '']),
  ]);

  return (
    <div className="space-y-4">
      <Notice>Staff press Start day, Start lunch, Tea break and End day on top of their own panel: those times land here by themselves and the attendance rules decide the status. HR marks the rest (people without a login, anyone who forgot), chooses leave, and corrects mistakes.</Notice>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <label className="block">
          <span className="mb-1 block text-[12.5px] font-semibold text-charcoal">Date</span>
          <input className={`${inputClass} lg:w-44`} type="date" max={todayDay()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[12.5px] font-semibold text-charcoal">Show</span>
          <select className={`${inputClass} lg:w-64`} value={show} onChange={(e) => setShow(e.target.value)}>{FILTERS.map(([key, label]) => <option key={key} value={key}>{key === 'under' && rules ? `Worked under ${rules.fullDayHours} hours` : label}</option>)}</select>
        </label>
        <input className={`${inputClass} lg:max-w-xs`} type="search" placeholder="Search a person" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search a person" />
        <div className="flex flex-wrap gap-2 lg:ml-auto">
          <Button variant="outline" onClick={exportCsv} disabled={!data}><Download size={15} />Export</Button>
          <Button onClick={markAll} disabled={busy || !data || data.frozen || counts.marked >= counts.expected}><CheckCheck size={15} />{busy ? 'Marking...' : 'Mark unmarked as present'}</Button>
        </div>
      </div>
      {data?.frozen && <Notice tone="warn">Payroll for this month is approved, so its attendance is locked. The HR Admin can reopen the payroll to change it.</Notice>}
      {data?.holiday && <Notice>{formatDay(date)} is a holiday: {data.holiday.name}.</Notice>}
      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading>Loading the register...</Loading>}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <TodayTile label="Marked" value={`${counts.marked}/${counts.expected}`} sub="People expected at work" tone={counts.marked < counts.expected ? 'warn' : 'good'} />
            <TodayTile label={isToday ? 'At work now' : 'Day not ended'} value={count((m) => m.inTime && !m.outTime)} sub={isToday ? `${count(onBreak)} on lunch or tea break` : 'Start without End'} tone={!isToday && count((m) => m.inTime && !m.outTime) ? 'warn' : ''} />
            <TodayTile label="Short leave" value={count((m) => m.code === 'L')} sub={`Start after ${formatClock(addMinutes(data.office.shiftStart, data.office.graceMinutes))}`} tone={count((m) => m.code === 'L') ? 'warn' : ''} />
            <TodayTile label="Half day" value={count((m) => m.code === 'H')} tone={count((m) => m.code === 'H') ? 'warn' : ''} />
            <TodayTile label="Absent" value={count((m) => m.code === 'A')} tone={count((m) => m.code === 'A') ? 'bad' : ''} />
            <TodayTile label="On leave" value={count((m) => ['V', 'U'].includes(m.code))} sub={`Weekly off: ${WEEKDAYS[data.office.weeklyOff]}`} />
          </div>
          {under.length > 0 && (
            <div role="status" className="flex flex-col gap-2 rounded-xl border border-[#F3B7B4] bg-[#FDECEB] px-3.5 py-3 text-sm text-[#7F1D1D] sm:flex-row sm:items-center">
              <span className="flex min-w-0 flex-1 items-start gap-2.5"><AlertTriangle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
                <span className="min-w-0 leading-relaxed"><b>{under.length} {under.length === 1 ? 'person' : 'people'} worked under {rules.fullDayHours} hours {isToday ? 'today' : 'on this day'}:</b> {under.map((r) => `${r.name} (${hoursText(r.mark.workMinutes)})`).join(', ')}.</span>
              </span>
              <button type="button" onClick={() => setShow(show === 'under' ? 'all' : 'under')} className="shrink-0 self-start rounded-full border border-[#E79A96] bg-white px-3 py-1.5 text-xs font-bold text-[#9F1D1D] hover:bg-[#FFF5F4] sm:self-auto">{show === 'under' ? 'Show everyone' : 'Show only them'}</button>
            </div>
          )}
          {rows.length === 0 ? <Empty>{all.length ? 'No one matches.' : 'No one was working on this day.'}</Empty> : (
            <ul className="divide-y divide-[#F0E8D8] overflow-hidden rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
              {rows.map((row) => {
                const mark = row.mark;
                const longLeave = Boolean(mark?.leave && mark.leaveFrom !== mark.leaveTo);
                const locked = data.frozen || saving[row.id] || longLeave;
                const fullLeave = Boolean(mark?.leave && !mark.half);
                // Absent: no times can be typed until the status is changed.
                const absent = isTimelessAbsent(mark);
                const live = liveOf(mark, isToday);
                const short = isUnderHours(mark);
                return (
                  <li key={row.id} className={`flex flex-col gap-2.5 px-4 py-3 min-[1800px]:flex-row min-[1800px]:items-start ${short ? 'border-l-4 border-l-[#C0392B] bg-[#FFF6F5] pl-3' : ''}`}>
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar name={row.name} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-charcoal">
                          <span className="truncate">{row.name}</span>
                          {live && <Badge tone={live.tone}>{live.text}</Badge>}
                          {row.auto && !mark && <Badge tone="default">{row.auto === 'W' ? 'Weekly off' : 'Holiday'}</Badge>}
                          {mark?.leave && <Badge tone="purple">{mark.leaveName || 'Leave'}{mark.half ? ', half day' : ''}{longLeave ? ` · ${formatDay(mark.leaveFrom, { day: 'numeric', month: 'short' })} to ${formatDay(mark.leaveTo, { day: 'numeric', month: 'short' })}` : ''}</Badge>}
                          {mark?.source === 'self' && <Badge tone="teal">Marked by self</Badge>}
                          {mark?.code === 'A' && mark.byName === 'System' && !mark.inTime && <Badge tone="danger">Absent: no Start day</Badge>}
                          {(row.wfh || mark?.wfh) && <Badge tone="purple">Work from home</Badge>}
                          {mark?.inNetwork && !mark.wfh && <Badge tone="default">Started on {mark.inNetwork}</Badge>}
                          {mark?.inIp && !mark.inNetwork && !mark.wfh && data.networks?.saved > 0 && <Badge tone="amber">Started outside the office network</Badge>}
                          {(mark?.flags || []).map((flag) => <Badge key={flag} tone={flagTone(flag)}>{flagText(flag, rules)}</Badge>)}
                        </p>
                        <p className="truncate text-xs text-charcoal/55">{[row.designation || row.department, `Shift ${formatClock(row.shiftStart)} to ${formatClock(row.shiftEnd)}`].filter(Boolean).join(' · ')}</p>
                        {mark?.regularised
                          ? <p className="mt-0.5 text-xs text-charcoal/70">Set by {mark.regularised.byName}: {mark.regularised.reason}{mark.ruleNote ? <span className="text-charcoal/45"> · By the rules: {mark.ruleNote}</span> : null}</p>
                          : mark?.ruleNote && <p className={`mt-0.5 text-xs font-semibold ${NOTE_TONE[mark.code] || 'text-charcoal/60'}`}>{mark.ruleNote}{mark.chargedTo ? ` · half day taken from ${mark.chargedTo} leave` : ''}</p>}
                        {longLeave && <p className="mt-0.5 text-xs text-charcoal/55">Part of a longer leave: change it in Leave requests.</p>}
                        {absent && !locked && <p className="mt-0.5 text-xs text-charcoal/55">Marked Absent: change the status to enter times.</p>}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 2xl:grid-cols-[minmax(0,2fr)_repeat(6,minmax(0,1fr))_minmax(0,0.9fr)] min-[1800px]:w-[70rem]">
                      <label className="col-span-2 block sm:col-span-4 2xl:col-span-1">
                        <span className="mb-0.5 block text-[10.5px] font-bold uppercase tracking-wide text-charcoal/45">Status</span>
                        <StatusSelect label={`Status of ${row.name}`} value={statusValue(mark)} code={mark?.code || ''} disabled={locked} leaveTypes={data.leaveTypes} leaveLeft={row.leaveLeft}
                          emptyLabel={row.auto ? `${codeName(row.auto)} (automatic)` : 'Not marked'} onChange={(value) => pickStatus(row, value)} />
                      </label>
                      {TIMES.map(([key, label]) => (
                        <label key={key} className="block">
                          <span className="mb-0.5 block text-[10.5px] font-bold uppercase tracking-wide text-charcoal/45">{label}</span>
                          <input aria-label={`${label} time of ${row.name}`} className={`${inputClass} px-2`} type="time" disabled={locked || fullLeave || absent} title={absent ? 'Absent: change the status to enter times' : undefined} defaultValue={mark?.[key] || ''} key={`${key}-${row.id}-${mark?.[key] || ''}-${mark?.updatedAt || ''}`}
                            onBlur={(e) => saveTime(row, key, e.target.value)} />
                        </label>
                      ))}
                      <div className="col-span-2 2xl:col-span-1">
                        <span className="mb-0.5 block text-[10.5px] font-bold uppercase tracking-wide text-charcoal/45">Worked</span>
                        <p className={`flex min-h-[38px] items-center text-[13px] font-bold tabular-nums ${short ? 'text-[#9F1D1D]' : 'text-charcoal'}`}>{mark?.workMinutes != null ? hoursText(mark.workMinutes) : live ? <span className="font-semibold text-charcoal/50">{isToday ? 'Running' : 'No end'}</span> : <span className="text-charcoal/30">—</span>}</p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {rules && (
            <p className="text-xs leading-relaxed text-charcoal/55">
              The rules (HR Settings, counted from each person's own shift; office shift {formatClock(data.office.shiftStart)} to {formatClock(data.office.shiftEnd)}): a start by {formatClock(addMinutes(data.office.shiftStart, rules.graceMinutes))} is on time, before {formatClock(addMinutes(data.office.shiftStart, rules.shortLeaveUntilMinutes))} a Short leave, before {formatClock(addMinutes(data.office.shiftStart, rules.halfDayUntilMinutes))} a Half day, later Absent.
              An end from {formatClock(addMinutes(data.office.shiftEnd, -rules.earlyShortLeaveMinutes))} is a Short leave, from {formatClock(addMinutes(data.office.shiftStart, rules.halfDayLeaveAfterMinutes))} a Half day, earlier Absent. Each month {rules.shortLeavesFree} short leave{rules.shortLeavesFree === 1 ? '' : 's'} and {rules.halfDaysFree} half day{rules.halfDaysFree === 1 ? '' : 's'} are free; after that a short leave cuts {rules.shortLeaveCutDays} of a day's pay and a half day cuts half.
              Lunch {rules.lunchMinutes} minutes and one tea break of {rules.teaMinutes} minutes after it, both taken out of the working time. A full day is {rules.fullDayHours} hours of work: a shorter day is shown in red; under {rules.absentBelowHours} hours of work is Absent. Leave is chosen in the Status box by its type: it becomes an approved leave and comes off the balance.
              Half an hour after a person's shift ends, a day not ended is ended at the shift end{data.unmarkedDay === 'absent' ? ', and a day with no Start day and no leave is marked Absent' : ''}.
            </p>
          )}
        </>
      )}

      <Modal open={Boolean(byHand)} onClose={() => !saving[byHand?.row.id] && setByHand(null)} title={byHand ? `${byHand.row.name}: set ${codeName(byHand.code)} by hand` : ''}>
        {byHand && (
          <form onSubmit={saveByHand} className="space-y-4">
            <Notice tone="warn">This day has times, so the attendance rules decide its status{byHand.row.mark?.ruleNote ? ` (${byHand.row.mark.ruleNote})` : ''}. Setting it by hand goes over the rules and is kept with your name and reason.</Notice>
            <Field label="Reason" required hint="For example: client visit in the morning, the system was down, approved by the doctor.">
              <textarea className={`${inputClass} min-h-[80px]`} required minLength={5} maxLength={300} value={byHand.reason} onChange={(e) => setByHand({ ...byHand, reason: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setByHand(null)} disabled={saving[byHand.row.id]}>Cancel</Button>
              <Button type="submit" disabled={saving[byHand.row.id]}>{saving[byHand.row.id] ? 'Saving...' : `Set ${codeName(byHand.code)}`}</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
