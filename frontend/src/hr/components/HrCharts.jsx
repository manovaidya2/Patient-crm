import { useMemo, useState } from 'react';
import { formatDay, todayDay } from '../constants.js';
import { Field, inputClass } from './HrUi.jsx';

// Charts and the period chooser shared by the hiring pages (Channel performance, Hiring Control). Plain HTML and CSS:
// bars are sized in percent, numbers and labels stay in the text colour, and every chart has its numbers beside it.

export const shiftDay = (day, by) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + by); return d.toISOString().slice(0, 10); };
export const RANGES = [
  { key: '30', label: 'Last 30 days', from: (t) => shiftDay(t, -29) },
  { key: '90', label: 'Last 90 days', from: (t) => shiftDay(t, -89) },
  { key: 'month', label: 'This month', from: (t) => `${t.slice(0, 7)}-01` },
  { key: 'year', label: 'This year', from: (t) => `${t.slice(0, 4)}-01-01` },
  { key: 'all', label: 'All time', from: () => '' },
  { key: 'custom', label: 'Choose dates', from: () => '' },
];
export const GROUPS = [{ key: 'day', label: 'Daily' }, { key: 'week', label: 'Weekly' }, { key: 'month', label: 'Monthly' }];
export const GROUP_WORD = { day: 'day', week: 'week', month: 'month' };
// One colour per series, always the same: money, then the three people counts (light to dark, so they also differ
// without colour). Numbers and labels stay in the text colour.
export const COLOR = { spend: '#20766E', came: '#4EB3A8', selected: '#C98A1B', joined: '#0F4642' };
// The steps of hiring, one hue from light to dark.
export const STEP_COLOR = ['#A9D6D0', '#7CC2B9', '#4EB3A8', '#20766E', '#0F4642'];

export function Tile({ label, value, sub }) {
  return (
    <div className="rounded-xl border border-[#E8DFCB] bg-white px-3.5 py-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-charcoal/45">{label}</p>
      <p className="mt-1 font-display text-[20px] font-bold tabular-nums text-charcoal">{value}</p>
      {sub && <p className="text-xs text-charcoal/55">{sub}</p>}
    </div>
  );
}
export const Legend = ({ items }) => (
  <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-charcoal/70">
    {items.map((item) => <li key={item.label} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: item.color }} aria-hidden="true" />{item.label}</li>)}
  </ul>
);

// Horizontal bars, one per row, the value written beside each bar.
export function RankBars({ rows, color }) {
  const most = Math.max(...rows.map((r) => r.value || 0), 1);
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li key={row.label} className="grid grid-cols-[minmax(92px,30%)_1fr] items-center gap-3 text-[13px]" title={`${row.label}: ${row.text}`}>
          <span className="truncate font-semibold text-charcoal">{row.label}</span>
          <span className="flex min-w-0 items-center gap-2">
            <span className="h-3.5 rounded-r-[4px]" style={{ width: `${row.value ? Math.max(((row.value) / (row.max || most)) * 62, 1.5) : 0}%`, background: row.color || color }} aria-hidden="true" />
            <span className={`whitespace-nowrap tabular-nums ${row.value == null ? 'text-charcoal/40' : 'text-charcoal/80'}`}>{row.text}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

// Bars over time: one group of bars per day, week or month. Hover or focus a group to read its numbers.
export function TimeBars({ buckets, series, format = (v) => String(v), label }) {
  const most = Math.max(...buckets.flatMap((b) => series.map((s) => b[s.key] || 0)), 1);
  const every = Math.ceil(buckets.length / 10);
  const direct = buckets.length <= 12 && series.length === 1;
  return (
    <div role="group" aria-label={label}>
      <div className="flex items-center justify-between text-[11px] text-charcoal/45"><span>Highest: {format(most)}</span></div>
      <div className="mt-1 flex h-44 items-stretch gap-[2px] border-b border-[#D8CFBC] bg-[linear-gradient(to_top,transparent_49.5%,#F0E8D8_49.5%,#F0E8D8_50%,transparent_50%)]">
        {buckets.map((bucket, index) => (
          <div key={bucket.key} tabIndex={0} className="group relative flex min-w-0 flex-1 items-end justify-center gap-[2px] rounded-t outline-none hover:bg-[#F6F0E3] focus-visible:bg-[#F6F0E3] focus-visible:ring-2 focus-visible:ring-sage/50">
            {series.map((s) => (
              <span key={s.key} className="relative w-full max-w-[22px] rounded-t-[4px]" style={{ height: `${((bucket[s.key] || 0) / most) * 100}%`, minHeight: bucket[s.key] ? 3 : 0, background: s.color }}>
                {direct && bucket[s.key] > 0 && <span className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10.5px] font-semibold tabular-nums text-charcoal/70">{format(bucket[s.key])}</span>}
              </span>
            ))}
            <div className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden min-w-[150px] rounded-lg border border-[#E8DFCB] bg-white px-2.5 py-2 text-left text-xs shadow-lg group-hover:block group-focus-visible:block ${index < buckets.length / 3 ? 'left-0' : index > (buckets.length * 2) / 3 ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}>
              <p className="font-bold text-charcoal">{bucket.label}</p>
              {series.map((s) => <p key={s.key} className="mt-0.5 flex items-center justify-between gap-3 text-charcoal/75"><span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: s.color }} aria-hidden="true" />{s.label}</span><b className="tabular-nums text-charcoal">{format(bucket[s.key] || 0)}</b></p>)}
              {series.length === 1 && bucket.posts > 0 && <p className="mt-0.5 text-charcoal/55">{bucket.posts} post{bucket.posts === 1 ? '' : 's'}</p>}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px] text-[10.5px] text-charcoal/55">
        {buckets.map((bucket, index) => <span key={bucket.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">{index % every === 0 ? bucket.label.replace('Week of ', '') : ''}</span>)}
      </div>
    </div>
  );
}


// The period of a report and how its timeline is grouped. Returns the query for the API and the props of <PeriodBar>.
export function usePeriod(start = '90') {
  const today = todayDay();
  const [range, setRange] = useState(start);
  const [custom, setCustom] = useState({ from: shiftDay(today, -29), to: today });
  const [group, setGroup] = useState('week');
  const query = useMemo(() => {
    const from = range === 'custom' ? custom.from : RANGES.find((r) => r.key === range).from(today);
    const params = new URLSearchParams({ group });
    if (from) params.set('from', from);
    if (range === 'custom' && custom.to) params.set('to', custom.to);
    return params.toString();
  }, [range, custom, group, today]);
  return { query, bar: { range, setRange, custom, setCustom, group, setGroup, today } };
}
// period: what the API answered ({ from, to, days }), shown on the right.
export function PeriodBar({ range, setRange, custom, setCustom, group, setGroup, today, period }) {
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card">
      <Field label="Period"><select className={inputClass} value={range} onChange={(e) => setRange(e.target.value)}>{RANGES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></Field>
      {range === 'custom' && <>
        <Field label="From"><input type="date" className={inputClass} max={custom.to || today} value={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} /></Field>
        <Field label="To"><input type="date" className={inputClass} min={custom.from} max={today} value={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} /></Field>
      </>}
      <div>
        <p className="mb-1 text-[12.5px] font-semibold text-charcoal/75">Show money and people</p>
        <div className="inline-flex overflow-hidden rounded-lg border border-cardline" role="group" aria-label="Show by day, week or month">
          {GROUPS.map((g) => <button key={g.key} type="button" aria-pressed={group === g.key} onClick={() => setGroup(g.key)} className={`px-3 py-2 text-[13px] font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-sage/50 ${group === g.key ? 'bg-teal-800 text-white' : 'bg-white text-charcoal/75 hover:bg-offwhite-100'}`}>{g.label}</button>)}
        </div>
      </div>
      {period && <p className="ml-auto text-xs text-charcoal/55">{formatDay(period.from)} to {formatDay(period.to)} · {period.days} days</p>}
    </div>
  );
}
