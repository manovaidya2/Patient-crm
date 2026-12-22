// Performance (KRA & KPI): the pieces every page uses: the month and day pickers and the scorecard itself.
import { useEffect, useMemo, useState } from 'react';
import { BarChart3, ChevronLeft, ChevronRight } from 'lucide-react';
import api from '../api/axios.js';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import { Section, StatRow, StatTile } from '../components/ui/Layout.jsx';
import { Chip, addDays, field, fieldLabel, messageOf, noteBox, whenOf } from '../daily/shared.jsx';
import { DayBars, ScoreBars } from './charts.jsx';

const IST = 'Asia/Kolkata';
export const monthLabel = (month) => (month ? new Date(`${month}-15T12:00:00+05:30`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: IST }) : '');
export const addMonths = (month, n) => { const [y, m] = month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const dayText = (day) => (day ? new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: IST }) : '');
export const dayLong = (day) => (day ? new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: IST }) : '');
export const numberText = (n) => (n === null || n === undefined ? '' : Number.isInteger(n) ? n.toLocaleString('en-IN') : String(Math.round(n * 100) / 100));
const given = (v) => v !== null && v !== undefined;

const arrow = 'flex h-9 w-9 items-center justify-center rounded-lg border border-cardline bg-white text-charcoal transition hover:bg-[#FBF7ED] disabled:cursor-not-allowed disabled:opacity-40';
// `min`: the first month that can be opened (the month the counting started).
export function MonthPicker({ month, thisMonth, min = '', onChange }) {
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" aria-label="Month before" disabled={Boolean(min) && month <= min} onClick={() => onChange(addMonths(month, -1))} className={arrow}><ChevronLeft size={16} /></button>
      <span className="min-w-[132px] text-center text-[13px] font-bold text-charcoal">{monthLabel(month)}</span>
      <button type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => onChange(addMonths(month, 1))} className={arrow}><ChevronRight size={16} /></button>
    </div>
  );
}

export const dayRange = (from, to) => `${dayText(from)} to ${new Date(`${to}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: IST })}`;
// What the people who run the cards are told once, where the counting has not started yet.
export const NotStarted = ({ startDay }) => (
  <p className={noteBox}>KRA &amp; KPI counting starts on {new Date(`${startDay}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: IST })}. Work done before that day is not counted, and work that was already pending then is not held against anyone. From that day a scorecard is made for every month.</p>
);

// "Whole month", "One day" of it, or (for the people who run the cards) any period "From – to".
//   view     { day, from, to }: day '' and from '' = the whole month
//   min/max  the first and the last day of the month that can be opened
//   period   { min, max }: the days a period may run between (the start of the counting to today); without it there is no "From – to"
export function ViewPicker({ view, min, max, period = null, onChange }) {
  const { day = '', from = '', to = '' } = view || {};
  const [range, setRange] = useState(Boolean(from));
  const [draft, setDraft] = useState({ from: from || '', to: to || '' });
  useEffect(() => { setRange(Boolean(from)); if (from) setDraft({ from, to }); }, [from, to, day]);
  if (!min || !max) return null;
  const pick = (next) => next && next >= min && next <= max && onChange({ day: next, from: '', to: '' });
  const month = () => { setRange(false); onChange({ day: '', from: '', to: '' }); };
  const startRange = () => { if (range) return; setRange(true); setDraft({ from: from || min, to: to || max }); };
  const ready = period && draft.from && draft.to && draft.from <= draft.to && draft.from >= period.min && draft.to <= period.max;
  const dateBox = 'h-9 rounded-lg border border-cardline bg-white px-2.5 text-[13px] font-semibold text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Chip on={!day && !range} onClick={month}>Whole month</Chip>
      <Chip on={Boolean(day) && !range} onClick={() => { setRange(false); if (!day || from) onChange({ day: day || max, from: '', to: '' }); }}>One day</Chip>
      {period && <Chip on={range} onClick={startRange}>From – to</Chip>}
      {range && period && (
        <form className="flex flex-wrap items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); if (ready) onChange({ day: '', from: draft.from, to: draft.to }); }}>
          <input type="date" aria-label="From" required value={draft.from} min={period.min} max={period.max} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} className={dateBox} />
          <span className="text-[12.5px] text-charcoal/60">to</span>
          <input type="date" aria-label="To" required value={draft.to} min={draft.from || period.min} max={period.max} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} className={dateBox} />
          <Button type="submit" size="sm" disabled={!ready}>Show</Button>
        </form>
      )}
      {day && !range && (
        <div className="flex items-center gap-1.5">
          <button type="button" aria-label="Day before" className={arrow} disabled={day <= min} onClick={() => pick(addDays(day, -1))}><ChevronLeft size={16} /></button>
          <input type="date" aria-label="Day" value={day} min={min} max={max} onChange={(e) => pick(e.target.value)} className="h-9 rounded-lg border border-cardline bg-white px-2.5 text-[13px] font-semibold text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20" />
          <button type="button" aria-label="Next day" className={arrow} disabled={day >= max} onClick={() => pick(addDays(day, 1))}><ChevronRight size={16} /></button>
        </div>
      )}
    </div>
  );
}

// What a KPI reads, in words: the value, and for a share the two numbers behind it.
export const actualOf = (k) => {
  if (k.state === 'unavailable') return { text: 'Not available', sub: 'The CRM could not read this.', dim: true };
  if (k.state === 'not_entered') return { text: 'Not entered yet', sub: 'Entered by hand each month.', dim: true };
  if (k.state === 'monthly') return { text: 'Monthly', sub: 'Entered by hand for the whole month.', dim: true };
  if (k.state === 'no_work') return { text: 'N/A', sub: 'Nothing was due, so there is no percent.', dim: true };
  if (k.unit === 'percent') return { text: `${numberText(k.value)}%`, sub: given(k.den) ? `${numberText(k.num)} of ${numberText(k.den)}` : '' };
  return { text: numberText(k.value), sub: '' };
};
// The target of a KPI. On a single day a count is held against its monthly target ÷ the open days of the month.
export const targetOf = (k) => {
  const unit = k.unit === 'percent' ? '%' : '';
  const words = (n) => `${k.better === 'low' ? 'At most ' : ''}${numberText(n)}${unit}`;
  if (k.judged && given(k.targetMonth)) return { text: words(k.targetMonth), sub: 'for the whole month' };
  if (!given(k.target)) return { text: 'Not set', sub: '', dim: true };
  if (given(k.targetMonth) && k.unit === 'number') return { text: words(k.target), sub: `for ${k.span === 'range' ? 'this period' : 'a day'} (${numberText(k.targetMonth)} a month)` };
  return { text: words(k.target), sub: given(k.targetSoFar) ? `${numberText(k.targetSoFar)} for the days counted` : '' };
};
// The result of a KPI: (actual ÷ target) × 100, or why it has none.
export const resultOf = (k) => {
  if (k.judged === 'month') return { tone: 'default', text: k.span === 'range' ? 'Judged by month' : 'Judged over the month' };
  if (k.judged === 'closed') return { tone: 'default', text: 'Closed day' };
  if (!k.scored) return { tone: 'default', text: 'Only shown' };
  if (!given(k.target)) return { tone: 'default', text: 'Target not set' };
  const percent = given(k.percent) ? k.percent : k.score;
  if (!given(percent)) return { tone: 'default', text: 'No score' };
  return { tone: percent >= 100 ? 'green' : 'orange', text: `${percent}%` };
};
const scoreBadge = (score) => <Badge tone={!given(score) ? 'default' : score >= 100 ? 'green' : 'orange'}>{!given(score) ? 'Not scored' : `Score ${score}%`}</Badge>;

// The small form to enter a by-hand KPI of a person for a month.
function EnterValue({ person, month, kpi, onSaved, showToast }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(kpi.value ?? '');
  const [note, setNote] = useState(kpi.note || '');
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { const { data } = await api.put('/performance/manual', { user: person, month, kpi: kpi.id, value, note }); showToast(data.message); setOpen(false); onSaved(data); }
    catch (err) { showToast(messageOf(err, 'Could not save the value. Try again.'), 'error'); }
    setBusy(false);
  };
  if (!open) return <Button variant="outline" size="sm" onClick={() => { setValue(kpi.value ?? ''); setNote(kpi.note || ''); setOpen(true); }}>{kpi.state === 'not_entered' ? 'Enter' : 'Change'}</Button>;
  return (
    <form onSubmit={save} className="mt-2 flex w-full flex-wrap items-end gap-2 rounded-lg bg-[#FBF7ED] p-2.5">
      <div><label className={fieldLabel} htmlFor={`value-${kpi.id}`}>{kpi.unit === 'percent' ? 'Percent (0 to 100)' : 'Number'}</label><input id={`value-${kpi.id}`} type="number" required min={0} max={kpi.unit === 'percent' ? 100 : 1000000} step="any" value={value} onChange={(e) => setValue(e.target.value)} className={`${field} w-32`} /></div>
      <div className="min-w-[180px] flex-1"><label className={fieldLabel} htmlFor={`note-${kpi.id}`}>Where the number is from (optional)</label><input id={`note-${kpi.id}`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} w-full`} /></div>
      <Button type="submit" size="sm" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
      <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
    </form>
  );
}

const graphButton = 'inline-flex items-center gap-1 rounded-md text-[11.5px] font-bold text-sage transition hover:text-charcoal focus:outline-none focus-visible:ring-2 focus-visible:ring-sage/40';
const GraphToggle = ({ open, onClick, name }) => (
  <button type="button" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} the day-by-day graph of ${name}`} onClick={onClick} className={graphButton}><BarChart3 size={13} />{open ? 'Hide graph' : 'Graph'}</button>
);

const COLS = 'sm:grid sm:grid-cols-[minmax(0,1fr)_120px_140px_130px] sm:items-start sm:gap-x-3';
function KpiRow({ kpi, card, series, daily, pickedDay, onDay, month, onSaved, showToast }) {
  const [graph, setGraph] = useState(false);
  const actual = actualOf(kpi); const target = targetOf(kpi); const result = resultOf(kpi);
  const canGraph = Boolean(series) && series.values.some(given);
  const unit = kpi.unit === 'percent' ? '%' : '';
  const cell = (label, v) => (
    <div className="mt-1 flex items-baseline gap-2 sm:mt-0 sm:block">
      <span className="w-16 shrink-0 text-[11px] font-semibold text-charcoal/50 sm:hidden">{label}</span>
      <span><span className={`text-[13.5px] font-bold ${v.dim ? 'text-charcoal/50' : 'text-charcoal'}`}>{v.text}</span>{v.sub && <span className="block text-[11.5px] text-charcoal/55">{v.sub}</span>}</span>
    </div>
  );
  return (
    <li className="border-t border-[#F1E9D8] py-2.5">
      <div className={COLS}>
        <div className="min-w-0">
          <p className="text-[13.5px] font-semibold text-charcoal">{kpi.name}{kpi.source === 'manual' && <Badge tone="purple" className="ml-2">By hand</Badge>}</p>
          {kpi.how && <p className="text-[11.5px] text-charcoal/55">{kpi.how}</p>}
          {kpi.timed && kpi.allowText && <p className="text-[11.5px] font-semibold text-charcoal/65">Time allowed: {kpi.allowText.charAt(0).toLowerCase()}{kpi.allowText.slice(1)}.</p>}
          {kpi.source === 'manual' && kpi.enteredBy && <p className="text-[11.5px] text-charcoal/55">Entered by {kpi.enteredBy}{kpi.enteredAt ? `, ${whenOf(kpi.enteredAt)}` : ''}{kpi.note ? ` · ${kpi.note}` : ''}</p>}
          {canGraph && <p className="mt-1"><GraphToggle open={graph} onClick={() => setGraph((v) => !v)} name={kpi.name} /></p>}
        </div>
        {cell('Actual', actual)}
        {cell('Target', target)}
        <div className="mt-1.5 flex flex-wrap items-center gap-2 sm:mt-0"><Badge tone={result.tone}>{result.text}</Badge>{month && kpi.source === 'manual' && card.canEnter && <EnterValue person={card.person.id} month={card.month} kpi={kpi} onSaved={onSaved} showToast={showToast} />}</div>
      </div>
      {graph && canGraph && (
        <div className="mt-2.5 rounded-lg border border-[#F1E9D8] p-2.5">
          <p className="mb-1 text-[11.5px] font-semibold text-charcoal/60">{kpi.name}, day by day{unit ? ' (percent)' : ''}</p>
          <DayBars days={daily.days} open={daily.open} values={series.values} unit={unit} target={series.target} targetLabel={unit ? 'Target' : 'Target for a day'} picked={pickedDay} onPick={onDay}
            tip={(i) => (given(series.percent[i]) ? ` · ${series.percent[i]}% of the target` : '')} label={`${kpi.name}: one bar for each day of ${monthLabel(card.month)}`} />
        </div>
      )}
    </li>
  );
}

function KraBlock({ kra, card, daily, kpiSeries, kraSeries, pickedDay, onDay, month, onSaved, showToast }) {
  const [graph, setGraph] = useState(false);
  const canGraph = Boolean(kraSeries) && kraSeries.score.some(given);
  return (
    <Section title={kra.name} action={<span className="flex flex-wrap items-center gap-2.5">{canGraph && <GraphToggle open={graph} onClick={() => setGraph((v) => !v)} name={kra.name} />}{kra.weight !== 1 && <span className="text-[11.5px] text-charcoal/55">Weight {numberText(kra.weight)}</span>}{scoreBadge(kra.score)}</span>}>
      {graph && canGraph && (
        <div className="mb-3 rounded-lg border border-[#F1E9D8] p-2.5">
          <p className="mb-1 text-[11.5px] font-semibold text-charcoal/60">Score of “{kra.name}”, day by day</p>
          <DayBars days={daily.days} open={daily.open} values={kraSeries.score} unit="%" picked={pickedDay} onPick={onDay} label={`Score of ${kra.name}: one bar for each day of ${monthLabel(card.month)}`} />
        </div>
      )}
      <div className={`hidden pb-1.5 text-[11.5px] font-semibold text-charcoal/55 ${COLS}`}><span>KPI</span><span>Actual</span><span>Target</span><span>Result</span></div>
      <ul>{kra.kpis.map((kpi) => <KpiRow key={kpi.id} kpi={kpi} card={card} daily={daily} series={kpiSeries.get(kpi.id)} pickedDay={pickedDay} onDay={onDay} month={month} onSaved={onSaved} showToast={showToast} />)}</ul>
    </Section>
  );
}

// One person's scorecard: of the month, of one day of it (`card.day`), or of a period of days (`card.range`). `card` is
// what the server sends; `onView({ day, from, to })` opens a day or a period (all '' = the whole month); `onSaved` gets
// the new card after a by-hand entry.
export function Scorecard({ card, onView = () => {}, onSaved = () => {}, showToast = () => {} }) {
  const running = !card.final;
  const span = card.range || null; // the period that is open
  const one = span ? null : card.day || null; // the one day that is open
  const view = span || one || card;
  const daily = span ? null : card.daily || null; // the graphs by day are of a month
  const onDay = (day) => onView({ day, from: '', to: '' });
  const kpiSeries = useMemo(() => new Map((daily?.kpis || []).map((k) => [k.id, k])), [daily]);
  const kraSeries = useMemo(() => new Map((daily?.kras || []).map((k) => [k.id, k])), [daily]);
  const none = view.kras.length === 0;
  const withTarget = card.kras.flatMap((k) => k.kpis).filter((k) => k.scored && given(k.target)).length;
  const scoreText = (score) => (given(score) ? `${score}%` : 'Not scored');
  return (
    <div className="space-y-4">
      <ViewPicker view={{ day: one ? one.day : span ? '' : card.dayAsked || '', from: span?.from || '', to: span?.to || '' }} min={card.period?.from} max={card.period?.to} period={card.canRange && card.startDay && card.today ? { min: card.startDay, max: card.today } : null} onChange={onView} />
      {card.dayAsked && !one && <p className={noteBox}>The numbers of {dayLong(card.dayAsked)} are not counted yet. They come by themselves within half an hour; the whole month is shown below.</p>}
      <StatRow min={150}>
        {span ? (
          <>
            <StatTile label="Score of the period" value={scoreText(span.score)} hint={!given(span.score) ? (withTarget ? 'Nothing with a target was due in these days' : 'Targets are not set yet') : '(actual ÷ target) × 100, averaged'} tone={given(span.score) ? 'plain' : 'soft'} />
            <StatTile label="KPIs scored" value={`${span.scoredKpis} of ${span.totalKpis}`} hint="By-hand KPIs are judged by month" />
            <StatTile label="Period" value={dayRange(span.from, span.to)} hint={`${span.openDays} open ${span.openDays === 1 ? 'day' : 'days'}, added up from ${span.months} ${span.months === 1 ? 'month' : 'months'}`} />
          </>
        ) : one ? (
          <>
            <StatTile label="Score of the day" value={scoreText(one.score)} hint={!given(one.score) ? (withTarget ? 'Nothing with a target was due this day' : 'Targets are not set yet') : '(actual ÷ target) × 100, averaged'} tone={given(one.score) ? 'plain' : 'soft'} />
            <StatTile label="KPIs scored" value={`${one.scoredKpis} of ${one.totalKpis}`} hint="Of the KPIs that are asked of a single day" />
            <StatTile label="Day" value={dayText(one.day)} hint={one.open ? dayLong(one.day).split(',')[0] : 'Closed day (weekly off)'} />
          </>
        ) : (
          <>
            <StatTile label="Score" value={scoreText(card.score)} hint={!given(card.score) ? (withTarget ? 'No KPI with a target has a value yet' : 'Targets are not set yet') : '(actual ÷ target) × 100, averaged'} tone={given(card.score) ? 'plain' : 'soft'} />
            <StatTile label="KPIs scored" value={`${card.scoredKpis} of ${card.totalKpis}`} hint="A KPI is scored once it has a target" />
            <StatTile label={running ? 'Counted so far' : 'Counted'} value={card.period ? `${dayText(card.period.from)} to ${dayText(card.period.to)}` : monthLabel(card.month)} hint={running && card.period ? `${card.period.openDaysPassed} of ${card.period.openDays} open days` : 'The month is over'} />
          </>
        )}
      </StatRow>
      {card.counting && <p className={noteBox}>Counting again from the CRM records. This page updates by itself.</p>}
      {none && <p className={noteBox}>No KPIs are set for this role yet. The Admin, the Manager or HR can add them under “KRA &amp; KPI setup”.</p>}
      {!none && (
        <Section title="Graphs" icon={BarChart3}>
          <div className={`grid gap-5 ${daily ? 'lg:grid-cols-2' : ''}`}>
            <div>
              <p className="mb-1.5 text-[12px] font-bold text-charcoal">Score by KRA <span className="font-medium text-charcoal/55">· {span ? dayRange(span.from, span.to) : one ? dayText(one.day) : monthLabel(card.month)}</span></p>
              <ScoreBars rows={view.kras.map((kra) => ({ id: kra.id, name: kra.name, value: given(kra.score) ? kra.score : null }))} label="Score of each KRA" />
            </div>
            {daily && (
              <div>
                <p className="mb-1.5 text-[12px] font-bold text-charcoal">Score day by day <span className="font-medium text-charcoal/55">· {monthLabel(card.month)}</span></p>
                <DayBars days={daily.days} open={daily.open} values={daily.score} unit="%" picked={one?.day || ''} onPick={onDay} label={`Score of each day of ${monthLabel(card.month)}`}
                  empty={withTarget ? 'No day has a score yet.' : 'A day gets a score once its KPIs have targets. Each KPI below has its own graph of the daily numbers.'} />
              </div>
            )}
          </div>
        </Section>
      )}
      {view.kras.map((kra) => <KraBlock key={kra.id} kra={kra} card={card} daily={daily} kpiSeries={kpiSeries} kraSeries={kraSeries.get(kra.id)} pickedDay={one?.day || ''} onDay={onDay} month={!one && !span} onSaved={onSaved} showToast={showToast} />)}
      {(span ? span.unavailable : card.unavailable)?.length > 0 && <p className={noteBox}>Could not be read from the CRM this time: {(span ? span.unavailable : card.unavailable).join(', ')}. These are shown as “Not available”, not as 0.</p>}
      <p className="text-[11.5px] text-charcoal/55">
        The percent of a KPI is (actual ÷ target) × 100; above 100% it counts as 100 in the score of the KRA.{' '}
        {span
          ? 'A period: the numbers of its days are added up. A percent KPI keeps its target, and a count is held against each month’s target for the open days of the period in that month. KPIs entered by hand are judged by month.'
          : one
          ? 'A single day: a percent KPI keeps its target, and a count is held against its monthly target divided over the open days of the month. KPIs entered by hand and “at most” limits are judged over the whole month.'
          : running ? 'This month is still running: the numbers are up to today, and a monthly count is held against the part of its target for the days counted.' : 'This month is over: the scorecard is kept as it was, with the targets of that time.'}
        {!span && card.period?.from > `${card.month}-01` ? ` Counting started on ${dayLong(card.period.from)}: this month is counted from that day, and work that was already pending before it is not held against anyone.` : ''}
        {card.countedAt ? ` Counted ${whenOf(card.countedAt)}.` : ''} Red and Green Flags and attendance are shown as counts; they do not change the score by themselves.
      </p>
    </div>
  );
}
