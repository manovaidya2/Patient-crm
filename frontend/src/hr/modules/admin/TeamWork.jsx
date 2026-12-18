import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BadgeCheck, CheckSquare, ChevronLeft, ChevronRight, Footprints, Gauge, NotebookPen, UsersRound } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import { formatDay, formatStamp, todayDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { Avatar, Empty, Loading, Notice, PageHeader, Panel, StatTile, inputClass } from '../../components/HrUi.jsx';
import AssignedTasks from '../ops/AssignedTasks.jsx';
import DayReport from '../ops/DayReport.jsx';
import { useHrLive } from '../../useHrLive.js';

const shift = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const clock = (at) => (at ? new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
const pctTone = (p) => (p >= 80 ? 'bg-[#2F7D55]' : p >= 40 ? 'bg-[#D9A441]' : 'bg-[#C2410C]');

// One HR person's day: their numbers, every task they ticked (when, and the note), their end-of-day report and the
// day report the system counted when it was sent.
function PersonDay({ p }) {
  return (
    <section className="rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
      <header className="flex flex-col gap-3 border-b border-[#F0E8D8] px-4 py-3.5 sm:flex-row sm:items-center">
        <span className="flex min-w-0 flex-1 items-center gap-3">
          <Avatar name={p.name} />
          <span className="min-w-0"><span className="block font-display text-[15px] font-bold text-charcoal">{p.name}</span><span className="block text-xs text-charcoal/55">{p.role === 'hr_admin' ? 'HR Admin' : 'HR'}{p.lastActionAt ? ` · last action ${clock(p.lastActionAt)} · ${p.actionsToday} that day` : ' · no action that day'}</span></span>
        </span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-charcoal/70">
          <span className="flex items-center gap-2">Checklist <b className="tabular-nums text-charcoal">{p.checklistDone}/{p.checklistTotal}</b><span className="h-1.5 w-16 overflow-hidden rounded-full bg-[#F1EBDD]"><span className={`block h-full rounded-full ${pctTone(p.checklistPercent || 0)}`} style={{ width: `${Math.max(p.checklistPercent || 0, 3)}%` }} /></span></span>
          <span>Calls <b className={`tabular-nums ${p.callsToday >= p.callTarget ? 'text-[#1F6B41]' : 'text-charcoal'}`}>{p.callsToday}/{p.callTarget}</b></span>
          <span>Rounds <b className="tabular-nums text-charcoal">{p.roundsDone}</b></span>
          <span>Assigned open <b className="tabular-nums text-charcoal">{p.assignedOpen ?? 0}</b></span>
          <Badge tone={p.eodSubmitted ? 'green' : 'amber'}>{p.eodSubmitted ? 'Report submitted' : 'No report'}</Badge>
        </span>
      </header>
      <div className="grid gap-0 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="px-4 py-3.5">
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-sage"><CheckSquare size={13} aria-hidden="true" />Ticked ({p.ticks.length})</p>
          {p.ticks.length === 0 ? <p className="text-[13px] text-charcoal/50">Nothing ticked this day.</p> : (
            <ol className="space-y-2">
              {p.ticks.map((t, index) => (
                <li key={`${t.at}-${index}`} className="flex gap-3 text-[13px]">
                  <span className="w-16 shrink-0 pt-px text-xs tabular-nums text-charcoal/50">{clock(t.at)}</span>
                  <span className="min-w-0">
                    <span className="block text-charcoal">{t.task}{t.bySystem && <span className="ml-1.5 text-[11px] font-semibold text-teal-700">(by system)</span>}</span>
                    {t.note && <span className="mt-0.5 block whitespace-pre-line rounded-md bg-offwhite-100 px-2 py-1 text-[12.5px] text-charcoal/75">{t.note}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="border-t border-[#F0E8D8] px-4 py-3.5 lg:border-l lg:border-t-0">
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-sage"><NotebookPen size={13} aria-hidden="true" />End-of-day report</p>
          {!p.eod ? <p className="text-[13px] text-charcoal/50">Not submitted.</p> : (
            <dl className="space-y-2 text-[13px]">
              <div><dt className="text-xs font-semibold text-charcoal/55">Done</dt><dd className="whitespace-pre-line text-charcoal">{p.eod.done}</dd></div>
              {p.eod.blockers && <div><dt className="text-xs font-semibold text-charcoal/55">Stuck on</dt><dd className="whitespace-pre-line text-charcoal">{p.eod.blockers}</dd></div>}
              {p.eod.tomorrow && <div><dt className="text-xs font-semibold text-charcoal/55">Tomorrow</dt><dd className="whitespace-pre-line text-charcoal">{p.eod.tomorrow}</dd></div>}
              {p.eod.at && <p className="text-xs text-charcoal/45">Sent {formatStamp(p.eod.at)}</p>}
            </dl>
          )}
        </div>
      </div>
      {p.eod?.summary && (
        <details className="border-t border-[#F0E8D8] px-4 py-3">
          <summary className="cursor-pointer text-[12.5px] font-bold text-sage hover:text-charcoal">Day report counted by the system: checklist {p.eod.summary.checklist.percent}%{p.eod.summary.attendance ? `, attendance ${p.eod.summary.attendance.marked}/${p.eod.summary.attendance.expected}` : ''}, rounds {p.eod.summary.rounds.done}/{p.eod.summary.rounds.total}, calls {p.eod.summary.calls.done}/{p.eod.summary.calls.target}, {p.eod.summary.activity.total} actions</summary>
          <div className="mt-3"><DayReport report={p.eod.summary} /></div>
        </details>
      )}
    </section>
  );
}

// HR Team Work (Admin panel): what each HR person did on any day (today by default) - the tasks they ticked with
// their notes, calls, floor rounds and the end-of-day report.
export default function TeamWork() {
  const [params, setParams] = useSearchParams();
  const today = todayDay();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') && params.get('date') <= today ? params.get('date') : today;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [again, setAgain] = useState(0); // counted up to read the page again after a task changes
  useEffect(() => {
    let live = true;
    if (!again) setData(null);
    setError('');
    api.get('/hr/admin/team-work', { params: { date: day }, skipCache: true }).then(({ data: body }) => { if (live) setData(body); }).catch((err) => { if (live) setError(errorText(err, 'Team work could not be loaded.')); });
    return () => { live = false; };
  }, [day, again]); // eslint-disable-line react-hooks/exhaustive-deps
  // Live: a tick, a progress update or a report sent by HR shows here without a page refresh.
  useHrLive(() => setAgain((n) => n + 1));
  const go = (next) => { setAgain(0); setParams(next === today ? {} : { date: next }, { replace: true }); };

  const picker = (
    <div className="flex items-center gap-1.5">
      <Button size="sm" variant="outline" onClick={() => go(shift(day, -1))} aria-label="Day before"><ChevronLeft size={14} /></Button>
      <input type="date" aria-label="Day" className={`${inputClass} w-auto`} max={today} value={day} onChange={(e) => e.target.value && go(e.target.value)} />
      <Button size="sm" variant="outline" disabled={day >= today} onClick={() => go(shift(day, 1))} aria-label="Next day"><ChevronRight size={14} /></Button>
      {day !== today && <Button size="sm" variant="ghost" onClick={() => go(today)}>Today</Button>}
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader title="HR Team Work" icon={UsersRound} eyebrow="Admin panel" actions={picker}>
        What each HR person did on {day === today ? 'today' : formatDay(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}: every task they ticked with the time and their note, calls, floor rounds, and the end-of-day report with the numbers the system counted. Assigned tasks are given and followed here.
      </PageHeader>
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading>Loading the HR team's day...</Loading>}
      {data && <>
        {!data.working && <Notice>This was the office's day off: no checklist was due.</Notice>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile icon={UsersRound} label="HR team" value={data.people.length} hint="Active HR logins" to={HR_PAGES.access} />
          <StatTile icon={BadgeCheck} label="Checklist done" value={`${data.people.reduce((s, p) => s + p.checklistDone, 0)}/${data.people.reduce((s, p) => s + p.checklistTotal, 0)}`} hint="Whole team, that day" />
          <StatTile icon={Footprints} label="Floor rounds" value={data.roundsPercent == null ? '—' : `${data.roundsPercent}%`} hint={data.rounds ? `${data.rounds.done} done · ${data.rounds.missed} missed` : 'No rounds'} to={HR_PAGES.rounds} alert={data.roundsPercent != null && data.roundsPercent < 60} />
          <StatTile icon={Gauge} label="End-of-day reports" value={`${data.people.filter((p) => p.eodSubmitted).length}/${data.people.length}`} hint="Submitted that day" to={HR_PAGES.scorecard} />
        </div>
        <AssignedTasks todos={data.todos || []} logins={data.logins || []} canAssignAnyone showAssignee onChanged={() => setAgain((n) => n + 1)}
          title="Assigned tasks" hint={`Extra work you give to the HR team, apart from their daily duty list. They move the progress in percent with a note; you see it here. ${(data.todos || []).filter((x) => x.status === 'open').length} open as of now.`} />
        {data.people.length === 0 ? <Panel title="People"><Empty>No HR login yet. Add one in Roles &amp; Access.</Empty></Panel> : data.people.map((p) => <PersonDay key={p.id} p={p} />)}
        <p className="text-xs text-charcoal/50">Every change each person made is in the <Link to={HR_PAGES.activity} className="font-semibold text-sage">Activity Log</Link>.</p>
      </>}
    </div>
  );
}
