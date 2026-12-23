// The count sheet: every kind of work with how much there was to do today, how much is done, what is left and the
// percent ("Follow-ups 5 / 10"), and the same for work left over from earlier days.
//   CountSheet  one person's sheet (inside a day or a report)      CountLines  the same in a few short lines
//   ReportCards the reports of a day as cards: the ones the system sends by itself, the end-of-day one, the day now
//   TeamSheet   the tab of Daily reports: every team as a table like a spreadsheet, to download or print
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Clock, Download, FileSpreadsheet, Printer, Radio, Send } from 'lucide-react';
import api from '../api/axios.js';
import useLiveEvent from '../api/useLiveEvent.js';
import useStaleState from '../hooks/useStaleState.js';
import Button from '../components/ui/Button.jsx';
import { Section } from '../components/ui/Layout.jsx';
import { PAGES } from '../components/PendingWork.jsx';
import { DayPicker, StatePill, alertBox, clockLabel, dayLabel, messageOf, noteBox, printPart, timeOf } from './shared.jsx';

export const rowLabel = (row) => row.label || PAGES[row.page]?.[0] || 'Other open work';
const dash = <span className="text-charcoal/30">–</span>;
const num = (value) => (value === null || value === undefined ? dash : value);
// "5 / 10" where the CRM knows how many there were; the plain count where it only knows what was done.
// Nothing for today but something from an earlier day reads "1 old" (or the longer words), never "0/0".
export const countText = (row, long = false) => {
  if (!row) return '';
  if (row.todo === null || row.todo === undefined) return String(row.done);
  if (row.todo > 0) return `${row.done}/${row.todo}`;
  if (row.oldLeft) return long ? `${row.oldLeft} left from before` : `${row.oldLeft} old`;
  return row.oldDone ? (long ? `${row.oldDone} from before, done` : `${row.oldDone} old done`) : '0';
};
const onlyOld = (row) => Boolean(row) && row.todo === 0 && row.oldLeft > 0;
const percentText = (pct) => (pct === null || pct === undefined ? '' : `${pct}%`);

function Percent({ pct }) {
  if (pct === null || pct === undefined) return dash;
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <span aria-hidden="true" className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-[#EFE8D8] sm:block print:hidden"><span className="block h-full rounded-full bg-[#657B6C]" style={{ width: `${Math.min(100, pct)}%` }} /></span>
      <span className="font-bold">{pct}%</span>
    </span>
  );
}

// The day in one line, for a heading: today's work done of how many.
export const headlineOf = (total) => (!total ? '' : total.todo > 0 ? `Today’s work: ${total.done} of ${total.todo} done · ${total.pct}%` : total.done + total.other > 0 ? `${total.done + total.other} done` : '');

const cell = 'border border-[#E8DFCB] px-2.5 py-1.5 text-right tabular-nums';
const head = 'border border-[#E8DFCB] bg-[#FBF7ED] px-2.5 py-1.5 text-[11.5px] font-bold text-charcoal';

// One person's sheet, as a table like a spreadsheet.
export function CountSheet({ sheet, title = 'Count sheet' }) {
  if (!sheet) return null;
  const { rows = [], total } = sheet;
  return (
    <Section title={title} icon={FileSpreadsheet} action={<span className="text-[12.5px] font-bold text-charcoal">{headlineOf(total)}</span>}>
      {rows.length === 0 ? <p className="rounded-lg bg-[#FBF7ED] px-3 py-4 text-center text-[13px] text-charcoal/60">Nothing is counted yet.</p> : (
        <>
          {sheet.lateAt && <p className="mb-2 rounded-lg bg-[#FBF7ED] px-3 py-2 text-[12.5px] text-charcoal/75">This report was taken late, at {timeOf(sheet.lateAt)}. “To do” is counted as it stood then; “Done” is what was done by the report time.</p>}
          {!sheet.pendingKnown && <p className="mb-2 rounded-lg bg-[#FBF7ED] px-3 py-2 text-[12.5px] text-charcoal/75">What was still open at that time was not kept with this report, so it shows what was done, without “of how many”.</p>}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-[12.5px] text-charcoal">
              <thead>
                <tr>
                  <th rowSpan={2} scope="col" className={`${head} text-left`}>Work</th>
                  <th colSpan={4} scope="colgroup" className={`${head} text-center`}>Today’s work</th>
                  <th colSpan={2} scope="colgroup" className={`${head} text-center`}>Left over from before</th>
                </tr>
                <tr>{['To do', 'Done', 'Left', 'Done %', 'Done today', 'Still left'].map((name) => <th key={name} scope="col" className={`${head} text-right`}>{name}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row" className="border border-[#E8DFCB] px-2.5 py-1.5 text-left font-semibold">{rowLabel(row)}</th>
                    <td className={cell}>{num(row.todo)}</td>
                    <td className={`${cell} font-bold`}>{row.done}</td>
                    <td className={`${cell} ${row.left ? 'font-semibold text-[#C2410C]' : ''}`}>{num(row.left)}</td>
                    <td className={cell}><Percent pct={row.pct} /></td>
                    <td className={cell}>{row.tracked ? row.oldDone : dash}</td>
                    <td className={`${cell} ${row.oldLeft ? 'font-semibold text-[#9F1D1D]' : ''}`}>{num(row.oldLeft)}</td>
                  </tr>
                ))}
              </tbody>
              {(total.todo > 0 || total.oldLeft > 0 || total.oldDone > 0) && (
                <tfoot>
                  <tr className="bg-[#F6F1E4] font-bold">
                    <th scope="row" className="border border-[#E8DFCB] px-2.5 py-1.5 text-left">Total of the work with a “to do”</th>
                    <td className={cell}>{total.todo}</td><td className={cell}>{total.done}</td><td className={cell}>{total.left}</td><td className={cell}><Percent pct={total.pct} /></td><td className={cell}>{total.oldDone}</td><td className={cell}>{total.oldLeft}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <p className="mt-2 text-[11.5px] text-charcoal/55">To do = done + left. A dash means the CRM only counts this work when it is done (calls, bookings), so there is no “of how many”.</p>
          {sheet.unavailable?.length > 0 && <p className="mt-1 text-[11.5px] font-semibold text-[#C2410C]">Could not be read, so not counted: {sheet.unavailable.join(', ')}.</p>}
        </>
      )}
    </Section>
  );
}

// The same sheet in short lines: "Follow-ups 5/10".
export function CountLines({ sheet, max = 8 }) {
  const rows = sheet?.rows || [];
  if (!rows.length) return null;
  const shown = rows.slice(0, max);
  return (
    <ul className="divide-y divide-[#F1E9D8] rounded-lg border border-[#E8DFCB] bg-white text-[12.5px]">
      {shown.map((row) => <li key={row.key} className="flex items-center justify-between gap-3 px-2.5 py-1.5"><span className="min-w-0 truncate text-charcoal/80">{rowLabel(row)}</span><span className={`shrink-0 font-bold tabular-nums ${onlyOld(row) ? 'text-[#9F1D1D]' : 'text-charcoal'}`}>{countText(row, true)}</span></li>)}
      {rows.length > max && <li className="px-2.5 py-1.5 text-[11.5px] text-charcoal/55">and {rows.length - max} more kinds of work</li>}
      {sheet.total.todo > 0 && <li className="flex items-center justify-between gap-3 bg-[#F6F1E4] px-2.5 py-1.5 font-bold text-charcoal"><span>Today’s work</span><span className="tabular-nums">{sheet.total.done}/{sheet.total.todo} · {sheet.total.pct}%</span></li>}
      {sheet.total.oldLeft > 0 && <li className="flex items-center justify-between gap-3 bg-[#F6F1E4] px-2.5 py-1.5 font-bold text-charcoal"><span>Left over from before</span><span className="tabular-nums text-[#9F1D1D]">{sheet.total.oldLeft}</span></li>}
    </ul>
  );
}

// ---- The reports of a day, as cards ----
const cardLine = (card, { isToday, people }) => {
  if (card.kind === 'auto') return card.count ? [`Sent by the system${card.at ? `, ${timeOf(card.at)}` : ''}`, `${card.count} ${card.count === 1 ? 'person' : 'people'}`] : card.passed ? [isToday ? 'Being sent…' : 'Was not taken', ''] : [`Goes by itself at ${clockLabel(card.time)}`, 'Nobody has to send it'];
  if (card.kind === 'eod') return [`Each person sends it, by ${clockLabel(card.time)}`, `${card.count} of ${people} sent`];
  if (card.kind === 'now') return ['Counted as it stands this minute', `${people} ${people === 1 ? 'person' : 'people'}`];
  return [card.count ? 'Kept by the system after midnight' : 'Not kept for this day', card.count ? `${card.count} ${card.count === 1 ? 'person' : 'people'}` : ''];
};
const CARD_ICON = { auto: Clock, eod: Send, now: Radio, close: FileSpreadsheet };
export function ReportCards({ cards, value, onPick, isToday, people }) {
  return (
    <div role="tablist" aria-label="Reports of the day" className="grid gap-2.5 print:hidden" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
      {cards.map((card) => {
        const [first, second] = cardLine(card, { isToday, people }); const on = value === card.key; const sent = card.kind === 'auto' && card.count > 0;
        const Icon = sent ? CheckCircle2 : CARD_ICON[card.kind];
        return (
          <button key={card.key} type="button" role="tab" aria-selected={on} onClick={() => onPick(card.key)} className={`rounded-xl border px-3.5 py-3 text-left transition hover:shadow-sm ${on ? 'border-charcoal bg-white ring-2 ring-charcoal/70' : 'border-[#E8DFCB] bg-white'}`}>
            <span className="flex items-center justify-between gap-2">
              <span className="text-[13.5px] font-bold text-charcoal">{card.label}</span>
              <Icon size={16} className={sent ? 'text-[#1F6B41]' : 'text-charcoal/45'} aria-hidden="true" />
            </span>
            {card.time && <span className="block font-display text-[18px] font-extrabold leading-tight text-charcoal">{clockLabel(card.time)}</span>}
            <span className={`mt-0.5 block text-[12px] font-semibold ${sent ? 'text-[#1F6B41]' : 'text-charcoal/65'}`}>{first}</span>
            {second && <span className="block text-[12px] text-charcoal/60">{second}</span>}
          </button>
        );
      })}
    </div>
  );
}

// ---- Every team on one day ----
const columnsOf = (people) => {
  const columns = new Map();
  people.forEach((p) => (p.sheet?.rows || []).forEach((r) => { if (!columns.has(r.key)) columns.set(r.key, { key: r.key, label: rowLabel(r), order: r.order }); }));
  return [...columns.values()].sort((a, b) => a.order - b.order);
};
const sumColumn = (people, key) => {
  const rows = people.map((p) => p.sheet?.rows.find((r) => r.key === key)).filter(Boolean);
  if (!rows.length) return null;
  const known = rows.filter((r) => r.todo !== null);
  const add = (field) => rows.reduce((n, r) => n + (r[field] || 0), 0);
  return { done: add('done'), todo: known.length === rows.length ? add('todo') : null, oldDone: add('oldDone'), oldLeft: add('oldLeft') };
};
const cellTitle = (row, label) => (!row ? '' : [`${label}: ${row.todo !== null ? `${row.done} of ${row.todo} done, ${row.left} left` : `${row.done} done`}`, row.oldDone || row.oldLeft ? `from before: ${row.oldDone} done, ${row.oldLeft ?? 0} left` : ''].filter(Boolean).join('; '));
const WHY_EMPTY = { auto: 'No report', eod: 'Not sent', now: 'Could not be counted', close: 'Not kept' };

function TeamTable({ group, kind, onPerson }) {
  const columns = useMemo(() => columnsOf(group.people), [group.people]);
  const th = `${head} align-bottom`;
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-bold text-sage">{group.label}</h3>
        <span className="text-[12px] font-semibold text-charcoal/70">{headlineOf(group.total)}{group.total.oldLeft ? ` · ${group.total.oldLeft} left over from before` : ''}</span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-[#E8DFCB]">
        <table className="w-full border-collapse text-[12.5px] text-charcoal">
          <thead>
            <tr>
              <th scope="col" className={`${th} sticky left-0 z-10 min-w-[130px] text-left`}>Name</th>
              <th scope="col" className={`${th} min-w-[76px] bg-[#F6F1E4] text-right leading-tight`}>Today’s work</th>
              <th scope="col" className={`${th} bg-[#F6F1E4] text-right`}>Done %</th>
              <th scope="col" className={`${th} min-w-[76px] bg-[#F6F1E4] text-right leading-tight`}>Left from before</th>
              {columns.map((c) => <th key={c.key} scope="col" className={`${th} min-w-[72px] max-w-[110px] whitespace-normal text-right leading-tight`}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {group.people.map((p) => {
              const rows = new Map((p.sheet?.rows || []).map((r) => [r.key, r])); const t = p.sheet?.total;
              return (
                <tr key={p.id}>
                  <th scope="row" className="sticky left-0 z-10 border border-[#E8DFCB] bg-white px-2.5 py-1.5 text-left">
                    <button type="button" onClick={() => onPerson(p.id)} className="text-left font-bold text-charcoal underline decoration-cardline underline-offset-2 hover:decoration-sage print:no-underline">{p.name}</button>
                    {(kind === 'eod' || !p.sheet) && <span className="mt-0.5 block font-normal">{p.sheet || kind === 'eod' || p.state === 'leave' ? <StatePill state={p.state} /> : <span className="text-[11.5px] text-charcoal/55">{WHY_EMPTY[kind]}</span>}</span>}
                  </th>
                  <td className={`${cell} bg-[#FBF7ED] font-bold`}>{t?.todo ? `${t.done}/${t.todo}` : dash}</td>
                  <td className={`${cell} bg-[#FBF7ED]`}><Percent pct={t?.pct} /></td>
                  <td className={`${cell} bg-[#FBF7ED] ${t?.oldLeft ? 'font-bold text-[#9F1D1D]' : ''}`}>{t && p.sheet.pendingKnown ? t.oldLeft : dash}</td>
                  {columns.map((c) => { const r = rows.get(c.key); return <td key={c.key} title={cellTitle(r, c.label)} className={`${cell} ${onlyOld(r) ? 'text-[#9F1D1D]' : r?.todo ? (r.left ? '' : 'text-[#1F6B41]') : ''} font-semibold`}>{r ? countText(r) : dash}</td>; })}
                </tr>
              );
            })}
          </tbody>
          {group.people.length > 1 && (
            <tfoot>
              <tr className="bg-[#F6F1E4] font-bold">
                <th scope="row" className="sticky left-0 z-10 border border-[#E8DFCB] bg-[#F6F1E4] px-2.5 py-1.5 text-left">Team total</th>
                <td className={cell}>{group.total.todo ? `${group.total.done}/${group.total.todo}` : dash}</td>
                <td className={cell}><Percent pct={group.total.pct} /></td>
                <td className={cell}>{group.total.oldLeft}</td>
                {columns.map((c) => { const s = sumColumn(group.people, c.key); return <td key={c.key} className={cell}>{s ? countText(s) : dash}</td>; })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

// The sheet as a file a spreadsheet program opens: one line for each person's kind of work, every number in its own column.
const csvCell = (value) => { const text = value === null || value === undefined ? '' : String(value); return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
const download = (data, card) => {
  const lines = [['Day', 'Report', 'Team', 'Name', 'Work', 'To do today', 'Done', 'Left', 'Done %', 'From before: done today', 'From before: still left']];
  const put = (team, name, work, r) => lines.push([data.day, card.label, team, name, work, r.todo, r.done, r.left, r.pct, r.oldDone, r.oldLeft]);
  data.roles.forEach((group) => group.people.forEach((p) => {
    if (!p.sheet) { lines.push([data.day, card.label, group.label, p.name, WHY_EMPTY[card.kind], '', '', '', '', '', '']); return; }
    p.sheet.rows.forEach((r) => put(group.label, p.name, rowLabel(r), r));
    put(group.label, p.name, 'TOTAL (work with a to do)', p.sheet.total);
  }));
  const blob = new Blob([`﻿${lines.map((line) => line.map(csvCell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `daily-count-sheet-${data.day}-${card.key}.csv`;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
};

const ABOUT = { auto: (card) => `Work up to ${clockLabel(card.time)}, sent by the system by itself.`, eod: () => 'The reports the people sent themselves at the end of the day.', now: () => 'Counted as it stands this minute. Not a kept report.', close: () => 'The whole day, kept by the system after midnight.' };

export default function TeamSheet({ onPerson, showToast }) {
  const [day, setDay] = useState('');
  const [report, setReport] = useState('');
  const [data, setData] = useStaleState(`daily-sheet|${day}|${report}`, null);
  const [error, setError] = useState('');
  const page = useRef(null);
  const load = useCallback(async () => {
    try { const { data: d } = await api.get('/daily/sheet', { params: { ...(day ? { day } : {}), ...(report ? { report } : {}) }, skipCache: true }); setData(d); setError(''); }
    catch (err) { setError(messageOf(err, 'Could not load the count sheet.')); }
  }, [day, report, setData]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  useLiveEvent('daily:changed', () => load());

  if (!data) return error ? <p role="alert" className={alertBox}>{error}</p> : <p className="text-[13px] text-charcoal/55">{report === 'now' ? 'Counting everyone’s work as it stands now. This takes a moment…' : 'Loading the count sheet…'}</p>;
  const isToday = data.day === data.today;
  const card = data.cards.find((c) => c.key === data.report) || data.cards[0];
  const title = `${card.label}${card.time ? `, ${clockLabel(card.time)}` : ''} · ${dayLabel(data.day)}`;
  const t = data.total;
  // Sheets that do not hold what was open then: a report the system took later than its time (the server was off).
  const blind = data.roles.flatMap((g) => g.people).filter((p) => p.sheet && !p.sheet.pendingKnown).length;
  // Sheets of a report taken late that still hold the work to do, read as it stood when the report was taken.
  const lateAt = data.roles.flatMap((g) => g.people).map((p) => p.sheet?.lateAt).find(Boolean) || '';
  const tiles = t.todo > 0
    ? [['Today’s work, to do', t.todo, ''], ['Done', t.done, percentText(t.pct) && `${percentText(t.pct)} of today’s work`], ['Left today', t.left, ''], ['Left over from before', t.oldLeft, t.oldDone ? `${t.oldDone} of it done today` : '']]
    : [['Work done', t.done + t.other + t.oldDone, t.oldDone ? `${t.oldDone} of it from before` : ''], ...(blind < data.counted ? [['Left over from before', t.oldLeft, '']] : [])];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-charcoal">Reports of {isToday ? 'today' : dayLabel(data.day)}</p>
        <DayPicker day={data.day} today={data.today} onChange={(d) => { setDay(d === data.today ? '' : d); setReport(''); }} />
      </div>
      {error && <p role="alert" className={alertBox}>{error}</p>}
      {data.off && <p className={noteBox}>The clinic is closed on this day, so the system sends no reports{data.working > 0 ? `, except for the ${data.working} ${data.working === 1 ? 'person' : 'people'} whose weekly off is another day` : ''}. Whoever worked can still send an end-of-day report.</p>}
      <ReportCards cards={data.cards} value={data.report} onPick={setReport} isToday={isToday} people={data.people} />

      <Section title={title} icon={FileSpreadsheet} action={(
        <span className="flex flex-wrap gap-2 print:hidden">
          <Button variant="outline" size="sm" disabled={!data.counted} onClick={() => download(data, card)}><Download size={14} />Download for Excel</Button>
          <Button variant="outline" size="sm" disabled={!data.counted} onClick={() => { if (!printPart(page.current, `Count sheet · ${title}`)) showToast('The browser blocked the print window. Allow pop-ups for this site.', 'error'); }}><Printer size={14} />Print or save PDF</Button>
        </span>
      )}>
        <div ref={page} className="space-y-5">
          <div>
            <p className="text-[12.5px] text-charcoal/70">{ABOUT[card.kind](card)} {data.counted} of {data.people} {data.people === 1 ? 'person' : 'people'} in it.</p>
            {blind > 0 && <p className="mt-2 rounded-lg bg-[#FBF7ED] px-3 py-2 text-[12.5px] text-charcoal/75">{blind === data.counted ? 'This report does' : `For ${blind} of ${data.counted} people this report does`} not hold what was still open at that time (it was taken later than its time), so it shows what was done, without “of how many”.{isToday ? ' “Right now” has every count.' : ''}</p>}
            {lateAt && <p className="mt-2 rounded-lg bg-[#FBF7ED] px-3 py-2 text-[12.5px] text-charcoal/75">This report was taken late, at {timeOf(lateAt)}. “To do” is counted as it stood then; “done” is what was done by the report time.</p>}
            {data.counted > 0 && (
              <dl className="mt-2.5 flex flex-wrap gap-px overflow-hidden rounded-xl border border-[#E8DFCB] bg-[#E8DFCB]">
                {tiles.map(([label, value, hint]) => (
                  <div key={label} className="min-w-[150px] flex-1 bg-white px-3.5 py-2.5"><dt className="text-[11.5px] font-semibold text-charcoal/60">{label}</dt><dd className="font-display text-[20px] font-extrabold tabular-nums leading-tight text-charcoal">{value}</dd>{hint && <dd className="text-[11.5px] text-charcoal/55">{hint}</dd>}</div>
                ))}
              </dl>
            )}
          </div>
          {data.counted === 0 && <p className="rounded-lg bg-[#FBF7ED] px-3 py-5 text-center text-[13px] text-charcoal/65">{card.kind === 'auto' && !card.passed ? `This report goes by itself at ${clockLabel(card.time)}. Nothing has to be done for it.` : card.kind === 'eod' ? 'Nobody has sent the end-of-day report yet.' : 'There is no report here for this day.'}</p>}
          {data.counted > 0 && data.roles.map((group) => <TeamTable key={group.role} group={group} kind={card.kind} onPerson={(id) => onPerson(id, data.day)} />)}
          {data.counted > 0 && <p className="text-[11.5px] text-charcoal/55">A cell reads done / to do today (5/10 = 5 of 10 done). A single number is work the CRM only counts when it is done. “1 old” is work left over from an earlier day, with nothing new today. Open a name for the full report with every entry.</p>}
        </div>
      </Section>
    </div>
  );
}
