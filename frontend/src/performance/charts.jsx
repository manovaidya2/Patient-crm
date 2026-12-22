// Performance (KRA & KPI): the two graphs every page uses.
//   ScoreBars  one bar per row (a KRA, a person): how far it is toward 100%.
//   DayBars    one bar per day of the month: a score, or a KPI's number, with its target as a dashed line.
// One colour for the bars (the app's teal), ink for every word and number; the picked day is the darker teal.
// Every number a graph shows is also in the table under it.
import { useEffect, useRef, useState } from 'react';

const MARK = '#20766E'; const MARK_ON = '#0A3733'; const TRACK = '#EFE8D8'; const GRID = '#EDE4D0'; const CLOSED = '#F6F0E3'; const INK = '#273238';
const IST = 'Asia/Kolkata';
const dayWords = (day) => new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: IST });
const show = (n) => (Number.isInteger(n) ? n.toLocaleString('en-IN') : String(Math.round(n * 100) / 100));

// rows: [{ id, name, value (percent, or null: not scored), note }]. With `onPick` every row is a button.
export function ScoreBars({ rows, onPick, label, none = 'Not scored' }) {
  const body = (row) => (
    <span className="grid w-full grid-cols-[minmax(0,1fr)_56px] items-center gap-x-3 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)_56px]">
      <span className="min-w-0 truncate text-[12.5px] font-semibold text-charcoal" title={row.name}>{row.name}{row.note && <span className="ml-1.5 font-medium text-charcoal/55">{row.note}</span>}</span>
      <span className="order-3 col-span-2 mt-1 block h-2.5 rounded-r sm:order-none sm:col-span-1 sm:mt-0" style={{ background: TRACK }}>
        {row.value !== null && row.value !== undefined && <span className="block h-2.5 rounded-r" style={{ width: `${Math.max(0, Math.min(100, row.value))}%`, minWidth: row.value > 0 ? 3 : 0, background: MARK }} />}
      </span>
      <span className={`text-right text-[12.5px] font-bold tabular-nums ${row.value === null || row.value === undefined ? 'text-charcoal/50' : 'text-charcoal'}`}>{row.value === null || row.value === undefined ? none : `${row.value}%`}</span>
    </span>
  );
  return (
    <ul aria-label={label} className="space-y-1">
      {rows.map((row) => (
        <li key={row.id}>
          {onPick
            ? <button type="button" onClick={() => onPick(row.id)} className="block w-full rounded-lg px-1.5 py-1.5 text-left transition hover:bg-[#FBF7ED] focus:outline-none focus-visible:ring-2 focus-visible:ring-sage/40">{body(row)}</button>
            : <div className="px-1.5 py-1.5">{body(row)}</div>}
        </li>
      ))}
    </ul>
  );
}

const useWidth = () => {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setWidth(Math.floor(el.getBoundingClientRect().width));
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(read); watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width];
};
// A round number at or above n, so the top grid line reads well.
const niceTop = (n) => {
  if (!(n > 0)) return 1;
  const pow = 10 ** Math.floor(Math.log10(n)); const lead = n / pow;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 2.5 ? 2.5 : lead <= 5 ? 5 : 10) * pow;
};
// A bar standing on the baseline with only its top corners rounded.
const barPath = (x, y, w, h, r) => { const c = Math.min(r, w / 2, h); return `M${x},${y + h}V${y + c}Q${x},${y} ${x + c},${y}H${x + w - c}Q${x + w},${y} ${x + w},${y + c}V${y + h}Z`; };

// days: ['2026-12-01', …]; open: [bool]; values: [number | null]; `unit` '%' or ''; `target` the dashed line (or null);
// `tip(i)` an extra line for the hover box; `picked` the chosen day; `onPick(day)` makes the days clickable.
export function DayBars({ days = [], open = [], values = [], unit = '', target = null, targetLabel = 'Target', picked = '', onPick, tip, label, empty = 'Nothing to draw yet.', height = 150 }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(-1);
  const has = values.some((v) => v !== null && v !== undefined);
  const pad = { left: 34, right: 6, top: 10, bottom: 20 };
  const innerW = Math.max(0, width - pad.left - pad.right); const innerH = height - pad.top - pad.bottom;
  const top = niceTop(Math.max(unit === '%' ? 100 : 0, target || 0, ...values.map((v) => v || 0)));
  const band = days.length ? innerW / days.length : 0;
  const barW = Math.max(2, Math.min(18, band - 3));
  const y = (v) => pad.top + innerH - (Math.min(v, top) / top) * innerH;
  const every = band >= 17 ? 1 : band >= 9 ? 2 : 5;
  const at = hover >= 0 ? hover : -1;
  const tipLeft = at >= 0 ? Math.max(70, Math.min(width - 70, pad.left + band * (at + 0.5))) : 0;
  return (
    <div ref={ref} className="relative w-full">
      {!has && <p className="rounded-lg bg-[#FBF7ED] px-3 py-4 text-center text-[12.5px] text-charcoal/60">{empty}</p>}
      {has && width > 0 && (
        <>
          <svg width={width} height={height} role="img" aria-label={label} onMouseLeave={() => setHover(-1)} className="block">
            {days.map((day, i) => open[i] === false && <rect key={`c-${day}`} x={pad.left + band * i} y={pad.top} width={band} height={innerH} fill={CLOSED} />)}
            {[0, top / 2, top].map((v) => (
              <g key={v}>
                <line x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} stroke={GRID} strokeWidth="1" />
                <text x={pad.left - 6} y={y(v) + 3.5} textAnchor="end" fontSize="10.5" fill={INK} fillOpacity="0.6">{show(v)}{unit}</text>
              </g>
            ))}
            {days.map((day, i) => {
              const v = values[i];
              const x = pad.left + band * i + (band - barW) / 2;
              return (
                <g key={day}>
                  {v !== null && v !== undefined && v > 0 && <path d={barPath(x, y(v), barW, pad.top + innerH - y(v), 4)} fill={day === picked ? MARK_ON : MARK} fillOpacity={at >= 0 && at !== i && day !== picked ? 0.55 : 1} />}
                  {(i % every === 0 || day === picked) && <text x={pad.left + band * (i + 0.5)} y={height - 6} textAnchor="middle" fontSize="10.5" fontWeight={day === picked ? 700 : 400} fill={INK} fillOpacity={day === picked ? 1 : 0.6}>{Number(day.slice(8))}</text>}
                </g>
              );
            })}
            {target !== null && target !== undefined && target <= top && <line x1={pad.left} x2={width - pad.right} y1={y(target)} y2={y(target)} stroke={INK} strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="5 4" />}
            {at >= 0 && <line x1={pad.left + band * (at + 0.5)} x2={pad.left + band * (at + 0.5)} y1={pad.top} y2={pad.top + innerH} stroke={INK} strokeOpacity="0.25" strokeWidth="1" />}
            {days.map((day, i) => (
              <rect key={`h-${day}`} x={pad.left + band * i} y={0} width={band} height={height} fill="transparent" style={{ cursor: onPick ? 'pointer' : 'default' }}
                onMouseEnter={() => setHover(i)} onClick={() => onPick && onPick(day)} />
            ))}
          </svg>
          {at >= 0 && (
            <div className="pointer-events-none absolute top-0 z-10 w-max max-w-[220px] -translate-x-1/2 rounded-lg border border-cardline bg-white px-2.5 py-1.5 text-[11.5px] shadow-md" style={{ left: tipLeft }}>
              <p className="font-bold text-charcoal">{dayWords(days[at])}{open[at] === false ? ' · closed day' : ''}</p>
              <p className="text-charcoal/75">{values[at] === null || values[at] === undefined ? 'No number this day' : `${show(values[at])}${unit}`}{tip ? tip(at) : ''}</p>
              {onPick && <p className="text-charcoal/55">Click to open this day</p>}
            </div>
          )}
          <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[11px] text-charcoal/60">
            {target !== null && target !== undefined && <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="inline-block w-5 border-t-[1.5px] border-dashed border-charcoal/60" />{targetLabel} {show(target)}{unit}</span>}
            {open.some((o) => o === false) && <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm border border-cardline" style={{ background: CLOSED }} />Closed day</span>}
          </p>
        </>
      )}
    </div>
  );
}
