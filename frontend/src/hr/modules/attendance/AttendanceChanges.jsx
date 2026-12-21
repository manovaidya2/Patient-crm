import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { formatClock, formatDay, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Empty, Loading, Notice, inputClass } from '../../components/HrUi.jsx';
import { codeName, downloadCsv } from './shared.js';

// The Super Admin's record of attendance set or changed by hand (asked 2026-12-21): whose day, which day, what it
// was and what it became, who did it (HR or the HR Admin; never the Super Admin's own changes) and when. Staff pressing their own Start day /
// End day and the system's 7:30 pm day close are not in it: only what someone changed in the register.
const ACTION = { marked: ['Marked', 'teal'], changed: ['Changed', 'amber'], cleared: ['Cleared', 'danger'], leave: ['Leave marked', 'purple'], all_present: ['Marked present (button)', 'default'] };
const LEVEL = { staff: 'HR', admin: 'HR Admin', owner: 'Super Admin' };
const TIMES = [['inTime', 'Start'], ['lunchOut', 'Lunch out'], ['lunchIn', 'Lunch in'], ['teaOut', 'Tea out'], ['teaIn', 'Tea in'], ['outTime', 'End']];
const daysBack = (day, n) => { const d = new Date(`${day}T00:00:00`); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const at = (iso) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });

// A day as one short line: "Present · 10:05 to 7:00 pm · lunch 2:00 to 2:40 pm".
const statusText = (s) => (s ? `${s.leaveName ? `${s.leaveName}${s.half ? ' (half day)' : ''}` : codeName(s.code) || 'Marked'}` : 'Not marked');
const timesText = (s) => {
  if (!s?.inTime && !s?.outTime) return '';
  const parts = [`${formatClock(s.inTime) || '?'} to ${s.outTime ? formatClock(s.outTime) : 'no end'}`];
  if (s.lunchOut) parts.push(`lunch ${formatClock(s.lunchOut)} to ${s.lunchIn ? formatClock(s.lunchIn) : '?'}`);
  if (s.teaOut) parts.push(`tea ${formatClock(s.teaOut)} to ${s.teaIn ? formatClock(s.teaIn) : '?'}`);
  return parts.join(' · ');
};
// What exactly moved, for the "What changed" column.
const changesOf = (before, after) => {
  const out = [];
  if (statusText(before) !== statusText(after)) out.push(`Status: ${statusText(before)} → ${statusText(after)}`);
  TIMES.forEach(([key, label]) => { if ((before?.[key] || '') !== (after?.[key] || '')) out.push(`${label}: ${before?.[key] ? formatClock(before[key]) : '—'} → ${after?.[key] ? formatClock(after[key]) : '—'}`); });
  return out;
};

export default function AttendanceChanges() {
  const today = todayDay();
  const [from, setFrom] = useState(daysBack(today, 30));
  const [to, setTo] = useState(today);
  const [by, setBy] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    return api.get('/hr/attendance/changes', { params: { from, to, by: by || undefined }, skipCache: true })
      .then(({ data: body }) => setData(body))
      .catch((err) => setError(errorText(err, 'The changes could not be loaded. Check the connection and reload.')));
  }, [from, to, by]);
  useEffect(() => { setData(null); load(); }, [load]);
  const rows = data?.rows || [];
  const exportCsv = () => downloadCsv(`attendance-changes-${from}-to-${to}.csv`, [
    ['Changed at', 'By', 'Login type', 'Person', 'Employee code', 'Day', 'Action', 'Before', 'After', 'What changed', 'Reason', 'Note'],
    ...rows.map((r) => [at(r.at), r.byName, LEVEL[r.byLevel] || r.byLevel, r.personName, r.personCode, r.date, ACTION[r.action]?.[0] || r.action,
      [statusText(r.before), timesText(r.before)].filter(Boolean).join(' · '), [statusText(r.after), timesText(r.after)].filter(Boolean).join(' · '), changesOf(r.before, r.after).join('; '), r.reason, r.note]),
  ]);
  return (
    <div className="space-y-4">
      <Notice>Every attendance mark set or changed by hand in the register by HR or the HR Admin: what the day was, what it became, who did it and when. Only you see this tab. Your own changes, staff pressing their own Start day / End day and the system's day close at 7:30 pm are not listed here.</Notice>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <label className="block"><span className="mb-1 block text-[12.5px] font-semibold text-charcoal">Changed from</span>
          <input className={`${inputClass} lg:w-44`} type="date" max={to} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="block"><span className="mb-1 block text-[12.5px] font-semibold text-charcoal">To</span>
          <input className={`${inputClass} lg:w-44`} type="date" min={from} max={today} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <label className="block"><span className="mb-1 block text-[12.5px] font-semibold text-charcoal">Changed by</span>
          <select className={`${inputClass} lg:w-64`} value={by} onChange={(e) => setBy(e.target.value)}>
            <option value="">Everyone</option>
            {(data?.by || []).filter((p) => p.id).map((p) => <option key={p.id} value={p.id}>{p.name} ({LEVEL[p.level] || p.level || 'HR'}) · {p.count}</option>)}
          </select></label>
        <div className="flex flex-wrap gap-2 lg:ml-auto">
          <Button variant="outline" onClick={load}><RefreshCw size={15} />Refresh</Button>
          <Button variant="outline" onClick={exportCsv} disabled={!rows.length}><Download size={15} />Export</Button>
        </div>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading>Loading the changes...</Loading>}
      {data && (rows.length === 0 ? <Empty>No attendance was set or changed by hand in these days.</Empty> : (
        <>
          <p className="text-xs text-charcoal/55">{rows.length} change{rows.length === 1 ? '' : 's'}{rows.length >= 1000 ? ' (the latest 1000; choose fewer days to see the rest)' : ''}</p>
          <div className="overflow-x-auto rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
            <table className="w-full min-w-[980px] text-left text-[13px]">
              <thead className="bg-[#FBF7EE] text-[11px] font-bold uppercase tracking-wide text-charcoal/55">
                <tr><th scope="col" className="px-3 py-2.5">Changed at</th><th scope="col" className="px-3">By</th><th scope="col" className="px-3">Person and day</th><th scope="col" className="px-3">What changed</th><th scope="col" className="px-3">Reason / note</th></tr>
              </thead>
              <tbody className="divide-y divide-[#F0E8D8] align-top">
                {rows.map((r) => {
                  const [label, tone] = ACTION[r.action] || [r.action, 'default'];
                  const moved = changesOf(r.before, r.after);
                  return (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-charcoal/75">{at(r.at)}</td>
                      <td className="px-3 py-2.5"><p className="font-semibold text-charcoal">{r.byName || 'Unknown'}</p><p className="text-xs text-charcoal/55">{LEVEL[r.byLevel] || r.byLevel || ''}</p></td>
                      <td className="px-3 py-2.5"><p className="font-semibold text-charcoal">{r.personName || 'Unknown'}{r.personCode ? <span className="ml-1.5 text-xs font-normal text-charcoal/50">{r.personCode}</span> : null}</p>
                        <p className="text-xs text-charcoal/60">{formatDay(r.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}{r.date === today ? ' (today)' : ''}</p></td>
                      <td className="px-3 py-2.5"><Badge tone={tone}>{label}</Badge>
                        <ul className="mt-1 space-y-0.5 text-xs text-charcoal/75">{(moved.length ? moved : ['Saved again, nothing different']).map((line) => <li key={line}>{line}</li>)}</ul></td>
                      <td className="px-3 py-2.5 text-xs text-charcoal/70">{r.reason && <p><b className="text-charcoal">Reason:</b> {r.reason}</p>}{r.note && <p><b className="text-charcoal">Note:</b> {r.note}</p>}{!r.reason && !r.note && <span className="text-charcoal/35">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ))}
    </div>
  );
}
