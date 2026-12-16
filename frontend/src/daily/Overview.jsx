// Overview (Admin, Doctor): how the clinic is running, what is late, whether the reports are checked, who did what and
// where the mistakes were - for a day or a period.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Printer } from 'lucide-react';
import api from '../api/axios.js';
import useStaleState from '../hooks/useStaleState.js';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import { Section, StatRow, StatTile } from '../components/ui/Layout.jsx';
import { Chip, More, Steps, DAY_TONE, DAY_WORD, Subject, addDays, alertBox, dateOf, dayLabel, duration, field, messageOf, printPart, shortDay, todayIst, whenOf } from './shared.jsx';

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const PERIODS = [
  ['today', 'Today', (t) => [t, t]],
  ['yesterday', 'Yesterday', (t) => [addDays(t, -1), addDays(t, -1)]],
  ['week', 'Last 7 days', (t) => [addDays(t, -6), t]],
  ['month', 'Last 30 days', (t) => [addDays(t, -29), t]],
];

function Change({ row }) {
  if (row.count === null || row.before === null) return null;
  const diff = row.count - row.before;
  if (!diff) return <span className="text-[12px] text-charcoal/50">same</span>;
  const good = row.lessIsBetter ? diff < 0 : diff > 0;
  const Icon = diff > 0 ? ArrowUp : ArrowDown;
  return <span className={`inline-flex items-center gap-0.5 text-[12px] font-semibold ${good ? 'text-[#1F6B41]' : 'text-[#9F1D1D]'}`}><Icon size={12} />{Math.abs(diff)} {diff > 0 ? 'more' : 'less'}</span>;
}

function LateRow({ row, role }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" disabled={!row.items.length} aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 px-1 py-2.5 text-left disabled:cursor-default">
        <span className={`w-9 shrink-0 text-right font-display text-[18px] font-extrabold tabular-nums ${row.count ? 'text-[#9F1D1D]' : 'text-charcoal/35'}`}>{row.count ?? '–'}</span>
        <span className="min-w-0 flex-1 text-[13px] font-semibold text-charcoal">{row.label}{row.count === null && <span className="block text-[12px] font-medium text-[#C2410C]">Could not be read just now</span>}</span>
        {row.items.length > 0 && <ChevronDown size={15} className={`shrink-0 text-charcoal/50 transition-transform ${open ? 'rotate-180' : ''}`} />}
      </button>
      {open && (
        <ul className="mb-2 ml-12 space-y-1.5 text-[12.5px]">
          {row.items.map((i, index) => <li key={`${i.title}-${index}`}><Subject href={i.href} role={role}>{i.title}</Subject> <span className="text-charcoal/65">{[i.detail, i.who, i.since ? `since ${dateOf(i.since)}` : ''].filter(Boolean).join(' · ')}</span></li>)}
          {row.count > row.items.length && <li className="text-charcoal/55">and {row.count - row.items.length} more</li>}
        </ul>
      )}
    </li>
  );
}

function Checking({ c }) {
  const left = c.sent - c.checked;
  const headline = c.sent === 0 ? 'No end-of-day report was sent in this period.' : left === 0 ? `All ${c.sent} reports were checked.` : `${c.checked} of ${c.sent} reports were checked, ${left} ${left === 1 ? 'is' : 'are'} not.`;
  return (
    <Section title="Are the reports being checked?">
      <p className="text-[14px] font-semibold text-charcoal">{headline}</p>
      {c.usualMinutes !== null && <p className="mt-1 text-[12.5px] text-charcoal/65">Usually checked {duration(c.usualMinutes * 60) || 'within a minute'} after it is sent; the slowest took {duration(c.slowestMinutes * 60) || 'under a minute'}.</p>}
      {c.tasksWaiting > 0 && <p className="mt-1 text-[12.5px] font-semibold text-[#C2410C]">{c.tasksWaiting} finished {c.tasksWaiting === 1 ? 'task is' : 'tasks are'} waiting for a check, the oldest since {whenOf(c.tasksOldest)}.</p>}
      {c.checkers.length > 0 && (
        <table className="mt-3 w-full text-left text-[12.5px]">
          <thead><tr className="text-[11.5px] text-charcoal/55"><th className="py-1 font-semibold">Checked by</th><th className="font-semibold">Verified</th><th className="font-semibold">Sent back</th><th className="font-semibold">Marked wrong</th><th className="font-semibold">Tasks</th></tr></thead>
          <tbody>{c.checkers.map((x) => <tr key={x.name} className="border-t border-[#F1E9D8] tabular-nums"><td className="py-1.5 font-semibold text-charcoal">{x.name}</td><td>{x.verified}</td><td>{x.sentBack}</td><td>{x.marks}</td><td>{x.tasks}</td></tr>)}</tbody>
        </table>
      )}
      {c.waitingList.length > 0 && (
        <div className="mt-3">
          <p className="text-[12px] font-semibold text-charcoal/60">Waiting for a check, oldest first</p>
          <ul className="mt-1 space-y-0.5 text-[12.5px] text-charcoal">{c.waitingList.slice(0, 8).map((w) => <li key={`${w.person}-${w.day}`}>{w.name}, report of {shortDay(w.day)} <span className="text-charcoal/55">(sent {whenOf(w.sentAt)})</span></li>)}</ul>
          {c.waiting > 8 && <p className="text-[12px] text-charcoal/55">and {c.waiting - 8} more</p>}
        </div>
      )}
    </Section>
  );
}

// Every query: who raised it, to whom, whether it was answered and closed.
function Queries({ q, role }) {
  const [pick, setPick] = useState('open');
  const tests = { open: (r) => !r.closedAt, closed: (r) => Boolean(r.closedAt), all: () => true };
  const rows = q.list.filter(tests[pick]);
  const tone = (r) => (r.closedAt ? 'green' : r.answeredAt ? 'orange' : 'danger');
  return (
    <Section title={`Queries · ${q.open} open`}>
      <p className="-mt-2 mb-2.5 text-[12.5px] text-charcoal/65">{q.raised} raised and {q.closed} closed in this period. {q.open ? `${q.open} still open, ${q.unanswered} of them without an answer.` : 'None is open.'}</p>
      <div className="mb-2 flex flex-wrap gap-1.5 print:hidden">{[['open', 'Open'], ['closed', 'Closed'], ['all', 'All']].map(([key, name]) => <Chip key={key} on={pick === key} onClick={() => setPick(key)}>{name} {q.list.filter(tests[key]).length}</Chip>)}</div>
      {rows.length === 0 ? <p className="rounded-lg bg-[#FBF7ED] px-3 py-4 text-center text-[13px] text-charcoal/60">No query here.</p> : (
        <More key={pick} items={rows} first={8}>{(shown) => (
          <ul className="divide-y divide-[#F1E9D8] border-t border-[#F1E9D8]">
            {shown.map((r) => (
              <li key={r.id} className="py-2.5 text-[12.5px]">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><Badge tone={tone(r)}>{r.state}</Badge>{r.urgent && !r.closedAt && <Badge tone="action">Emergency</Badge>}<Subject href={r.href} role={role}>{r.title}</Subject><span className="text-charcoal/60">{r.kind} · open for {duration((new Date(r.closedAt || Date.now()) - new Date(r.raisedAt)) / 1000) || 'under a minute'}</span></span>
                <span className="mt-0.5 block break-words text-charcoal/80">{r.text}</span>
                <Steps steps={r.steps} />
              </li>
            ))}
          </ul>
        )}</More>
      )}
      {q.total > q.list.length && <p className="mt-2 text-[12px] text-charcoal/55">{q.list.length} of {q.total} are listed.</p>}
    </Section>
  );
}

const red = 'block text-[11.5px] text-[#9F1D1D]';
const grey = 'block text-[11.5px] text-charcoal/55';
function PersonRow({ p, days, onOpen }) {
  const reportNotes = [p.reports.notSent ? `${p.reports.notSent} not sent` : '', p.reports.late ? `${p.reports.late} late` : ''].filter(Boolean).join(', ');
  const taskNotes = [p.tasks.overdue ? `${p.tasks.overdue} past the deadline` : '', p.tasks.late ? `${p.tasks.late} done late` : ''].filter(Boolean).join(', ');
  return (
    <tr className="border-t border-[#F1E9D8] align-top">
      <td className="px-2 py-2"><button type="button" onClick={onOpen} className="text-left font-bold text-charcoal underline decoration-cardline underline-offset-2 hover:decoration-sage">{p.name}</button><span className={grey}>{p.roleLabel}</span></td>
      <td className="px-2 py-2 tabular-nums"><span className="text-[15px] font-extrabold text-charcoal">{p.work.known ? p.work.done : '–'}</span>{p.work.own > 0 && <span className={grey}>and {p.work.own} extra</span>}{p.work.known > 0 && !p.work.done && !p.work.own && <span className={red}>no work recorded</span>}</td>
      <td className="px-2 py-2 tabular-nums">{!p.pending ? <span className="text-charcoal/50">not kept</span> : p.pending.before === null ? p.pending.total : <><span className={p.pending.today ? 'font-bold text-[#C2410C]' : ''}>{p.pending.today ?? 0} of {days === 1 ? 'the day' : 'the last day'}</span><span className={p.pending.before ? red : grey}>{p.pending.before} from before</span></>}</td>
      <td className="px-2 py-2 tabular-nums">{p.work.calls}</td>
      <td className="px-2 py-2">{duration(p.work.tookSec) || '–'}</td>
      <td className="px-2 py-2">
        {days <= 14
          ? <span className="flex flex-wrap gap-1">{p.days.map((d) => <span key={d.day} title={`${dayLabel(d.day)}: ${DAY_WORD[d.state]}${d.late ? ', late' : ''}`} className={`flex h-6 min-w-6 items-center justify-center rounded border border-[#E8DFCB] px-1 text-[10.5px] font-bold tabular-nums ${DAY_TONE[d.state]}`}>{Number(d.day.slice(8))}</span>)}</span>
          : `${p.reports.sent} sent`}
        {days === 1 && <span className={grey}>{DAY_WORD[p.days[0].state]}</span>}
        {reportNotes && days > 1 && <span className={red}>{reportNotes}</span>}
      </td>
      <td className="px-2 py-2">{p.tasks.done} done{taskNotes && <span className={red}>{taskNotes}</span>}</td>
      <td className="px-2 py-2">{p.mistakes ? <Badge tone="danger">{p.mistakes}</Badge> : <span className="text-charcoal/40">0</span>}</td>
      <td className="whitespace-nowrap px-2 py-2">{p.flags ? <><span className={p.flags.green ? 'font-bold text-[#1F6B41]' : 'text-charcoal/40'}>{p.flags.green} green</span> · <span className={p.flags.red ? 'font-bold text-[#B42318]' : 'text-charcoal/40'}>{p.flags.red} red</span>{p.flags.checking ? <span className="block text-[11.5px] text-[#C2410C]">{p.flags.checking} being checked</span> : null}</> : '–'}</td>
    </tr>
  );
}

export default function Overview({ role, onPerson, showToast }) {
  const [period, setPeriod] = useState('today');
  const [[from, to], setRange] = useState(() => [todayIst(), todayIst()]);
  const [data, setData] = useStaleState(`daily-overview|${from}|${to}`, null);
  const [error, setError] = useState('');
  const page = useRef(null);
  const load = useCallback(async () => {
    try { const { data: d } = await api.get('/daily/overview', { params: { from, to }, skipCache: true }); setData(d); setError(''); }
    catch (err) { setError(messageOf(err, 'Could not load the overview.')); }
  }, [from, to, setData]);
  useEffect(() => { load(); }, [load]);
  const choose = (key) => { setPeriod(key); const hit = PERIODS.find(([k]) => k === key); if (hit) setRange(hit[2](todayIst())); };
  const title = from === to ? dayLabel(from) : `${shortDay(from)} to ${shortDay(to)}`;
  const sum = (pick) => (data?.people || []).reduce((n, p) => n + pick(p), 0);
  const notSent = sum((p) => p.reports.notSent); const late = sum((p) => p.reports.late);
  const lateCount = (data?.late || []).reduce((n, l) => n + (l.count || 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {PERIODS.map(([key, name]) => <Chip key={key} on={period === key} onClick={() => choose(key)}>{name}</Chip>)}
        <Chip on={period === 'own'} onClick={() => setPeriod('own')}>Choose dates</Chip>
        {period === 'own' && (
          <span className="flex items-center gap-1.5 text-[12.5px] text-charcoal/65">
            <input type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && setRange([e.target.value, to])} className={field} />to
            <input type="date" aria-label="To" value={to} min={from} max={todayIst()} onChange={(e) => e.target.value && setRange([from, e.target.value])} className={field} />
          </span>
        )}
        <Button variant="outline" size="sm" className="ml-auto" disabled={!data} onClick={() => { if (!printPart(page.current, `Clinic overview, ${title}`)) showToast('The browser blocked the print window. Allow pop-ups for this site.', 'error'); }}><Printer size={14} />Print or save PDF</Button>
      </div>
      {error && <p role="alert" className={alertBox}>{error}</p>}
      {!data && !error && <p className="text-[13px] text-charcoal/55">Reading the clinic&apos;s records…</p>}
      {data && (
        <div ref={page} className="space-y-4">
          <StatRow min={150}>
            <StatTile label="Reports not checked" value={data.checking.waiting} tone={data.checking.waiting ? 'orange' : 'plain'} hint={data.checking.oldestWaiting ? `oldest sent ${whenOf(data.checking.oldestWaiting)}` : 'nothing is waiting'} />
            <StatTile label="Reports not sent" value={notSent} tone={notSent ? 'red' : 'plain'} hint={`${late} sent late`} />
            <StatTile label="Work late right now" value={lateCount} tone={lateCount ? 'red' : 'plain'} hint="listed below" />
            <StatTile label="Mistakes found" value={data.mistakes.total} tone={data.mistakes.total ? 'orange' : 'plain'} hint={title} />
          </StatRow>

          <Section title={`The clinic, ${title}`}>
            <p className="-mt-2 mb-2 text-[12px] text-charcoal/55">Compared with the {data.days === 1 ? 'day' : `${data.days} days`} before.</p>
            <ul className="grid gap-x-8 sm:grid-cols-2">
              {data.business.map((row) => (
                <li key={row.key} className="flex items-baseline gap-3 border-t border-[#F1E9D8] py-2">
                  <span className="min-w-0 flex-1 text-[13px] text-charcoal">{row.label}{row.amount !== undefined && <span className="block text-[12.5px] font-bold text-charcoal">{rupees(row.amount)}</span>}</span>
                  <Change row={row} />
                  <span className="min-w-12 text-right font-display text-[18px] font-extrabold tabular-nums text-charcoal">{row.count ?? <span className="text-[12px] font-semibold text-[#C2410C]">not read</span>}</span>
                </li>
              ))}
            </ul>
          </Section>

          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Checking c={data.checking} />
            <Section title="Late right now"><ul className="divide-y divide-[#F1E9D8]">{data.late.map((row) => <LateRow key={row.key} row={row} role={role} />)}</ul></Section>
          </div>

          {data.queries ? <Queries q={data.queries} role={role} /> : data.queries === null && <p className="text-[12.5px] font-semibold text-[#C2410C]">The queries could not be read just now.</p>}

          <Section title="Who did what">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-[12.5px]">
                <thead><tr className="text-[11.5px] text-charcoal/55">{['Person', 'Work done', 'Still pending', 'Calls', 'Time recorded', 'Reports', 'Tasks', 'Mistakes', 'Flags'].map((h) => <th key={h} className="px-2 py-1.5 font-semibold">{h}</th>)}</tr></thead>
                <tbody>{data.people.map((p) => <PersonRow key={p.id} p={p} days={data.days} onOpen={() => onPerson(p.id, to)} />)}</tbody>
              </table>
            </div>
            <p className="mt-2 text-[11.5px] text-charcoal/55">Time recorded is only what the CRM can measure (calls, sessions, OPD steps) and what people wrote themselves, not their working hours. The teams do different work, so compare a person with their own earlier days.</p>
          </Section>

          <Section title={`Mistakes found · ${data.mistakes.total}`}>
            <p className="-mt-2 mb-2 text-[12px] text-charcoal/55">Only work that someone sent back, cancelled or marked wrong, and confirmed Red Flags, with their reason.{data.mistakes.incomplete ? ' Some records could not be read just now, so the list may be incomplete.' : ''}</p>
            {data.mistakes.list.length === 0 ? <p className="rounded-lg bg-[#FBF7ED] px-3 py-4 text-center text-[13px] text-charcoal/60">Nothing was sent back or marked wrong.</p> : (
              <ul className="divide-y divide-[#F1E9D8]">
                {data.mistakes.list.map((m, index) => (
                  <li key={`${m.at}-${index}`} className="grid gap-x-3 gap-y-0.5 py-2 text-[12.5px] sm:grid-cols-[120px_minmax(0,1fr)_minmax(0,3fr)]">
                    <span className="text-charcoal/60">{whenOf(m.at)}</span>
                    <span className="font-bold text-charcoal">{m.who || 'Not known'}</span>
                    <span className="min-w-0 break-words text-charcoal/75"><span className="font-semibold text-charcoal">{m.what}</span>, <Subject href={m.href} role={role}>{/^\d{4}-\d\d-\d\d$/.test(m.title) ? shortDay(m.title) : m.title}</Subject>{m.reason ? `: ${m.reason}` : ''} <span className="text-charcoal/55">(found by {m.foundBy || 'not known'})</span></span>
                  </li>
                ))}
              </ul>
            )}
            {data.mistakes.total > data.mistakes.list.length && <p className="mt-2 text-[12px] text-charcoal/55">The newest {data.mistakes.list.length} are listed.</p>}
          </Section>
        </div>
      )}
    </div>
  );
}
