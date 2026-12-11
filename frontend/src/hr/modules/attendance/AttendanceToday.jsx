import { useCallback, useEffect, useState } from 'react';
import { CheckCheck } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { WEEKDAYS, addMinutes, formatClock, formatDay, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Avatar, Empty, Loading, Notice, TodayTile, inputClass } from '../../components/HrUi.jsx';
import { CODE_STYLE, HAND_CODES, codeName } from './shared.js';

// The daily register: one row per person. A start time decides Present or Late on the server.
export default function AttendanceToday({ personId = '' }) {
  const [date, setDate] = useState(todayDay());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState({}); // personId -> true
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(() => {
    setError('');
    return api.get('/hr/attendance/day', { params: { date }, skipCache: true })
      .then(({ data: body }) => setData(body))
      .catch((err) => setError(errorText(err, 'The register could not be loaded. Check the connection and reload.')));
  }, [date]);
  useEffect(() => { setData(null); load(); }, [load]);

  const save = async (row, patch) => {
    const next = { code: row.mark?.code || '', inTime: row.mark?.inTime || '', outTime: row.mark?.outTime || '', note: row.mark?.note || '', ...patch };
    setSaving((s) => ({ ...s, [row.id]: true })); setError(''); setNotice('');
    try {
      const { data: body } = await api.put(`/hr/attendance/day/${row.id}`, { date, ...next });
      setData((prev) => {
        const rows = prev.rows.map((r) => (r.id === row.id ? { ...r, profileId: body.profileId, mark: body.mark } : r));
        const expected = rows.filter((r) => !r.auto);
        return { ...prev, rows, counts: { ...prev.counts, marked: expected.filter((r) => r.mark).length } };
      });
    } catch (err) { setError(`${row.name}: ${errorText(err)}`); } finally { setSaving((s) => ({ ...s, [row.id]: false })); }
  };
  const markAll = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: body } = await api.post('/hr/attendance/day/mark-present', { date });
      setNotice(body.marked ? `${body.marked} people marked present.` : 'Everyone is already marked.');
      await load();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  const words = query.trim().toLowerCase();
  const rows = (data?.rows || []).filter((r) => !personId || r.id === personId || r.profileId === personId).filter((r) => !words || `${r.name} ${r.code} ${r.designation} ${r.department}`.toLowerCase().includes(words));
  const counts = data?.counts || { expected: 0, marked: 0 };
  const late = (data?.rows || []).filter((r) => r.mark?.code === 'L').length;
  const absent = (data?.rows || []).filter((r) => r.mark?.code === 'A').length;
  const onLeave = (data?.rows || []).filter((r) => ['V', 'U'].includes(r.mark?.code)).length;

  return (
    <div className="space-y-4">
      <Notice>Staff press Start day / End day on top of their own panel; those times show here marked "Marked by self". HR marks the rest (people without a login, anyone who forgot) and corrects mistakes.</Notice>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block">
          <span className="mb-1 block text-[12.5px] font-semibold text-charcoal">Date</span>
          <input className={`${inputClass} sm:w-44`} type="date" max={todayDay()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <input className={`${inputClass} sm:max-w-xs`} type="search" placeholder="Search a person" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search a person" />
        <div className="sm:ml-auto">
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
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <TodayTile label="Marked" value={`${counts.marked}/${counts.expected}`} sub="People expected at work" tone={counts.marked < counts.expected ? 'warn' : 'good'} />
            <TodayTile label="Late" value={late} sub={`After ${formatClock(addMinutes(data.office.shiftStart, data.office.graceMinutes))}`} tone={late ? 'warn' : ''} />
            <TodayTile label="Absent" value={absent} tone={absent ? 'bad' : ''} />
            <TodayTile label="On leave" value={onLeave} sub={`Weekly off: ${WEEKDAYS[data.office.weeklyOff]}`} />
          </div>
          {rows.length === 0 ? <Empty>{data.rows.length ? 'No one matches the search.' : 'No one was working on this day.'}</Empty> : (
            <ul className="divide-y divide-[#F0E8D8] overflow-hidden rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
              {rows.map((row) => {
                const leave = Boolean(row.mark?.leave);
                const locked = data.frozen || leave || saving[row.id];
                const code = row.mark?.code || '';
                return (
                  <li key={row.id} className="flex flex-col gap-2.5 px-4 py-3 lg:flex-row lg:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar name={row.name} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-charcoal">{row.name}</p>
                        <p className="truncate text-xs text-charcoal/55">{[row.designation || row.department, `${formatClock(row.shiftStart)} start`].filter(Boolean).join(' · ')}</p>
                      </div>
                      {row.auto && !row.mark && <Badge tone="default">{row.auto === 'W' ? 'Weekly off' : 'Holiday'}</Badge>}
                      {leave && <Badge tone="purple">{row.mark.half ? 'Half-day leave' : 'On leave'}</Badge>}
                      {row.mark?.source === 'self' && <Badge tone="teal">Marked by self</Badge>}
                    </div>
                    <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2 lg:w-[26rem]">
                      <select aria-label={`Status of ${row.name}`} className={`${inputClass} ${code ? CODE_STYLE[code] : ''}`} value={code} disabled={locked} onChange={(e) => save(row, { code: e.target.value, ...(e.target.value && !['P', 'L'].includes(e.target.value) ? { inTime: '', outTime: '' } : {}) })}>
                        <option value="">{row.auto ? `${codeName(row.auto)} (automatic)` : 'Not marked'}</option>
                        {(leave ? [code] : HAND_CODES).map((c) => <option key={c} value={c}>{c} · {codeName(c)}</option>)}
                      </select>
                      <input aria-label={`Start time of ${row.name}`} className={inputClass} type="time" disabled={locked} defaultValue={row.mark?.inTime || ''} key={`in-${row.id}-${row.mark?.inTime || ''}`}
                        onBlur={(e) => { if (e.target.value !== (row.mark?.inTime || '')) save(row, { inTime: e.target.value, code: e.target.value && ['', 'P', 'L'].includes(code) ? '' : code }); }} />
                      <input aria-label={`End time of ${row.name}`} className={inputClass} type="time" disabled={locked} defaultValue={row.mark?.outTime || ''} key={`out-${row.id}-${row.mark?.outTime || ''}`}
                        onBlur={(e) => { if (e.target.value !== (row.mark?.outTime || '')) save(row, { outTime: e.target.value }); }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-xs text-charcoal/55">A start time sets Present or Late by itself (late after the shift start plus {data.office.graceMinutes} minutes). Leave days are set by approving a leave request.</p>
        </>
      )}
    </div>
  );
}
