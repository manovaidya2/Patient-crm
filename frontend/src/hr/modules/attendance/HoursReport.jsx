import { Fragment, useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { codeLetter, formatClock, formatDay, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Empty, Loading, Notice, TodayTile, inputClass } from '../../components/HrUi.jsx';
import { CODE_STYLE, FLAG_TEXT, codeName, downloadCsv, hoursText } from './shared.js';

const num = (value, bad = false) => <span className={`tabular-nums ${value ? (bad ? 'font-bold text-[#9F1D1D]' : 'font-semibold text-charcoal') : 'text-charcoal/30'}`}>{value || 0}</span>;
const time = (clock) => (clock ? formatClock(clock) : '—');

// The hours report of a month: for every person, the days worked, the hours (lunch taken out), when they usually
// start and end, short leaves, half days, long lunches and days left without an End. A row opens to every day's
// start, lunch out, lunch in, end and hours, as the day clock recorded them.
export default function HoursReport({ personId = '' }) {
  const today = todayDay();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(personId);

  const load = useCallback(() => api.get('/hr/attendance/hours', { params: { month }, skipCache: true })
    .then(({ data: body }) => { setData(body); setError(''); })
    .catch((err) => setError(errorText(err, 'The report could not be loaded. Check the connection and reload.'))), [month]);
  useEffect(() => { setData(null); load(); }, [load]);

  const rows = (data?.rows || []).filter((r) => !personId || r.id === personId || r.profileId === personId);
  const total = (key) => rows.reduce((sum, r) => sum + (r[key] || 0), 0);
  const exportSummary = () => downloadCsv(`hours-${month}.csv`, [
    ['Name', 'Employee code', 'Department', 'Days worked', 'Total hours', 'Average a day', 'Usual start', 'Usual end', 'Average lunch (min)', 'Short leaves', 'Half days', 'Absent', 'Leave days', 'Long lunches', 'Short-hour days', 'Days without End'],
    ...rows.map((r) => [r.name, r.code, r.department, r.daysWorked, hoursText(r.totalMinutes), hoursText(r.avgMinutes), r.avgIn, r.avgOut, r.avgLunch ?? '', r.shortLeaves, r.halfDays, r.absents, r.leaveDays, r.longLunch, r.shortHours, r.endMissing]),
  ]);
  const exportDays = () => downloadCsv(`day-by-day-${month}.csv`, [
    ['Name', 'Employee code', 'Date', 'Status', 'Leave', 'Start', 'Lunch out', 'Lunch in', 'End', 'Worked', 'Lunch (min)', 'Flags', 'Reason'],
    ...rows.flatMap((r) => r.days.map((d) => [r.name, r.code, d.day, `${codeName(d.code)}${d.half ? ' (half day)' : ''}`, d.leaveName, d.inTime, d.lunchOut, d.lunchIn, d.outTime, hoursText(d.workMinutes), d.lunchMinutes ?? '', d.flags.map((f) => FLAG_TEXT[f] || f).join('; '), d.note])),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1 block text-[12.5px] font-semibold text-charcoal">Month</span>
          <input className={`${inputClass} w-44`} type="month" max={today.slice(0, 7)} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </label>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportSummary} disabled={!rows.length}><Download size={15} />Export summary</Button>
          <Button variant="outline" onClick={exportDays} disabled={!rows.length}><Download size={15} />Export day by day</Button>
        </div>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading>Loading the hours...</Loading>}
      {data && !rows.length && <Empty>No one was working in {data.label}.</Empty>}
      {data && rows.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <TodayTile label="Hours worked" value={Math.round(total('totalMinutes') / 60)} sub={`${data.label}, lunch taken out`} />
            <TodayTile label="Short leaves" value={total('shortLeaves')} sub={`${data.rules.shortLeavesFree} a month free each`} tone={total('shortLeaves') ? 'warn' : ''} />
            <TodayTile label="Half days" value={total('halfDays')} sub={`${data.rules.halfDaysFree} a month free each`} tone={total('halfDays') ? 'warn' : ''} />
            <TodayTile label="Absent days" value={total('absents')} tone={total('absents') ? 'bad' : ''} />
            <TodayTile label="Long lunches" value={total('longLunch')} sub={`Over ${data.rules.lunchMinutes} minutes`} tone={total('longLunch') ? 'warn' : ''} />
            <TodayTile label="Days without End" value={total('endMissing')} sub="Ask the person, then fill the End time" tone={total('endMissing') ? 'bad' : 'good'} />
          </div>
          <div className="overflow-x-auto rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
            <table className="w-full min-w-[60rem] text-left text-[13px]">
              <thead className="bg-offwhite-100/80 text-[11px] font-bold uppercase tracking-wide text-charcoal/55">
                <tr>
                  <th scope="col" className="px-3 py-2.5">Person</th>
                  <th scope="col" className="px-2 py-2.5 text-right">Days worked</th>
                  <th scope="col" className="px-2 py-2.5 text-right">Total hours</th>
                  <th scope="col" className="px-2 py-2.5 text-right">Average a day</th>
                  <th scope="col" className="px-2 py-2.5">Usual start to end</th>
                  <th scope="col" className="px-2 py-2.5 text-right">Short leave</th>
                  <th scope="col" className="px-2 py-2.5 text-right">Half day</th>
                  <th scope="col" className="px-2 py-2.5 text-right">Absent</th>
                  <th scope="col" className="px-2 py-2.5 text-right">Leave</th>
                  <th scope="col" className="px-2 py-2.5 text-right">Long lunch</th>
                  <th scope="col" className="px-2 py-2.5 text-right">No End</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0E8D8]">
                {rows.map((r) => {
                  const isOpen = open === r.id;
                  return (
                    <Fragment key={r.id}>
                      <tr className={isOpen ? 'bg-offwhite-100/50' : 'hover:bg-offwhite-100/40'}>
                        <th scope="row" className="px-3 py-2 font-semibold text-charcoal">
                          <button type="button" onClick={() => setOpen(isOpen ? '' : r.id)} aria-expanded={isOpen} className="flex items-center gap-1.5 text-left hover:text-sage">
                            {isOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                            <span>{r.name}<span className="block text-[11.5px] font-normal text-charcoal/55">{r.designation || r.department}</span></span>
                          </button>
                        </th>
                        <td className="px-2 text-right">{num(r.daysWorked)}</td>
                        <td className="px-2 text-right font-semibold tabular-nums text-charcoal">{hoursText(r.totalMinutes) || '—'}</td>
                        <td className={`px-2 text-right tabular-nums ${r.avgMinutes !== null && r.avgMinutes < data.rules.fullDayHours * 60 ? 'font-bold text-[#9F1D1D]' : 'text-charcoal/80'}`}>{hoursText(r.avgMinutes) || '—'}</td>
                        <td className="px-2 tabular-nums text-charcoal/80">{r.avgIn ? `${time(r.avgIn)} to ${time(r.avgOut)}` : '—'}</td>
                        <td className="px-2 text-right">{num(r.shortLeaves, r.shortLeaves > data.rules.shortLeavesFree)}</td>
                        <td className="px-2 text-right">{num(r.halfDays, true)}</td>
                        <td className="px-2 text-right">{num(r.absents, true)}</td>
                        <td className="px-2 text-right">{num(r.leaveDays)}</td>
                        <td className="px-2 text-right">{num(r.longLunch, true)}</td>
                        <td className="px-2 text-right">{num(r.endMissing, true)}</td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={11} className="bg-offwhite-100/40 px-3 pb-3 pt-1">
                            {!r.days.length ? <p className="py-2 text-sm text-charcoal/55">Nothing marked in {data.label}.</p> : (
                              <table className="w-full text-[12.5px]">
                                <thead className="text-[10.5px] font-bold uppercase tracking-wide text-charcoal/45">
                                  <tr><th scope="col" className="py-1.5 pr-2 text-left">Day</th><th scope="col" className="px-2 text-left">Status</th><th scope="col" className="px-2 text-left">Start</th><th scope="col" className="px-2 text-left">Lunch out</th><th scope="col" className="px-2 text-left">Lunch in</th><th scope="col" className="px-2 text-left">End</th><th scope="col" className="px-2 text-right">Worked</th><th scope="col" className="px-2 text-right">Lunch</th><th scope="col" className="pl-2 text-left">Why</th></tr>
                                </thead>
                                <tbody className="divide-y divide-[#F0E8D8]">
                                  {r.days.map((d) => (
                                    <tr key={d.day}>
                                      <th scope="row" className="whitespace-nowrap py-1.5 pr-2 text-left font-semibold text-charcoal">{formatDay(d.day, { weekday: 'short', day: '2-digit', month: 'short' })}</th>
                                      <td className="px-2"><span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${CODE_STYLE[d.code] || ''}`}>{codeLetter(d.code)} {d.leaveName || codeName(d.code)}{d.half ? ' ½' : ''}</span></td>
                                      <td className="px-2 tabular-nums">{time(d.inTime)}</td>
                                      <td className="px-2 tabular-nums">{time(d.lunchOut)}</td>
                                      <td className="px-2 tabular-nums">{time(d.lunchIn)}</td>
                                      <td className="px-2 tabular-nums">{d.inTime && !d.outTime && d.day < data.today ? <span className="font-bold text-[#9F1D1D]">Missing</span> : time(d.outTime)}</td>
                                      <td className="px-2 text-right font-semibold tabular-nums">{hoursText(d.workMinutes) || '—'}</td>
                                      <td className="px-2 text-right tabular-nums">{d.lunchMinutes == null ? '—' : `${d.lunchMinutes} min`}</td>
                                      <td className="pl-2 text-charcoal/65">{d.flags.map((flag) => <Badge key={flag} tone="amber" className="mr-1">{FLAG_TEXT[flag] || flag}</Badge>)}{d.note}{d.source === 'self' && !d.note ? <span className="text-charcoal/40">Marked by self</span> : null}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs leading-relaxed text-charcoal/55">Hours are from Start day to End day with the lunch taken out. A day without an End has no hours: fill its End time in the Daily register. Click a person to see every day.</p>
        </>
      )}
    </div>
  );
}
