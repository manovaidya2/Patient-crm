import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, CheckSquare, Circle, ClipboardCheck, Cpu, FileText, ListChecks, ListTodo, Settings2, Square } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, todayDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { Field, Loading, Notice, PageHeader, Panel, TodayTile, inputClass } from '../../components/HrUi.jsx';
import { useLoad, when } from './opsUi.jsx';
import { refreshHrNavCounts, useHrLive } from '../../useHrLive.js';
import AssignedTasks from './AssignedTasks.jsx';
import DayReport from './DayReport.jsx';
import TaskLibrary from './TaskLibrary.jsx';

const pctOf = (c) => (c && c.total ? Math.round((c.done / c.total) * 100) : 0);
const countOf = (list) => ({ done: list.filter((t) => t.done).length, total: list.length });
const clock = (at) => (at ? new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
const FREQ = { d: 'Every day', w: 'Every week', m: 'Every month' };
// Where the work behind a system check is done.
const CHECK_PAGE = { attendance: [HR_PAGES.attendance, 'Open Attendance & Leave'], rounds: [HR_PAGES.rounds, 'Open Floor Rounds'], candidates: [HR_PAGES.candidates, 'Open Candidates'] };

function TaskRow({ task, canTick, onOpen, onUntick, extra }) {
  const failed = task.tick?.verdict === 'fail';
  const system = task.proof === 'system';
  const clickable = canTick && !system;
  const Icon = task.done ? CheckSquare : Square;
  return (
    <li className={`flex items-start gap-3 rounded-lg px-2 py-2.5 ${clickable ? 'cursor-pointer hover:bg-offwhite-100' : ''}`}
      onClick={clickable ? () => (task.done ? onUntick(task) : onOpen(task)) : undefined}
      onKeyDown={clickable ? (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); (task.done ? onUntick(task) : onOpen(task)); } } : undefined}
      role={clickable ? 'checkbox' : undefined} aria-checked={clickable ? task.done : undefined} tabIndex={clickable ? 0 : undefined}>
      <Icon size={18} aria-hidden="true" className={`mt-0.5 shrink-0 ${task.done ? 'text-[#2F7D55]' : 'text-charcoal/35'}`} />
      <span className="min-w-0 flex-1">
        <span className={`block text-[13.5px] leading-snug ${task.done ? 'text-charcoal/60' : 'text-charcoal'}`}>{task.text}</span>
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-charcoal/55">
          {extra}
          {task.done && <Badge tone="green">Done{task.tick?.at ? ` ${clock(task.tick.at)}` : ''}</Badge>}
          {failed && <Badge tone="danger">Failed check</Badge>}
          {task.auto && !task.connected && <span className="text-[#7C5B2E]">The system cannot read this yet: tick it yourself</span>}
          {task.tick?.proof && task.tick.proofType !== 'system' && <span className="max-w-full truncate">Note: {task.tick.proof}</span>}
          {failed && task.tick.verifyNote && <span className="text-[#9F1D1D]">Check failed: {task.tick.verifyNote}</span>}
        </span>
      </span>
    </li>
  );
}

function Checklist({ title, hint, tasks, canTick, onOpen, onUntick }) {
  if (!tasks.length) return null;
  const counts = countOf(tasks);
  const groups = [...new Set(tasks.map((t) => t.group))];
  return (
    <Panel title={title} hint={`${counts.done} of ${counts.total} done (${pctOf(counts)}%)${hint ? ` · ${hint}` : ''}`}
      action={<span className="block h-2 w-24 overflow-hidden rounded-full bg-[#EFE8D8]"><span className="block h-full rounded-full bg-[#2F7D55]" style={{ width: `${pctOf(counts)}%` }} /></span>}>
      <div className="space-y-4">
        {groups.map((group) => {
          const own = tasks.filter((t) => t.group === group);
          return (
            <div key={group}>
              <p className="mb-1 flex items-center justify-between gap-2 px-2 text-[11px] font-bold uppercase tracking-[0.1em] text-sage"><span>{group}</span><span className="tabular-nums text-charcoal/45">{own.filter((t) => t.done).length}/{own.length}</span></p>
              <ul className="-mx-2 space-y-0.5">{own.map((task) => <TaskRow key={task.id} task={task} canTick={canTick} onOpen={onOpen} onUntick={onUntick} />)}</ul>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

// The work the CRM checks by itself: what it reads, where it stands now, and the duties it ticks.
function SystemChecks({ checks, own, onReport }) {
  if (!checks.length) return null;
  const done = checks.filter((c) => c.done).length;
  return (
    <Panel title="Checked by the system" hint={`${done} of ${checks.length} done · the CRM ticks these itself from the work you enter on other pages. They cannot be ticked by hand.`}>
      <ul className="grid gap-3 md:grid-cols-2">
        {checks.map((c) => {
          const link = CHECK_PAGE[c.page];
          const share = c.target ? Math.min(100, Math.round((c.value / c.target) * 100)) : null;
          return (
            <li key={c.key} className={`rounded-xl border px-3.5 py-3 ${c.done ? 'border-[#D5E6DA] bg-[#F4F9F5]' : 'border-[#EDE5D3] bg-white'}`}>
              <p className="flex items-center gap-2">
                {c.done ? <CheckCircle2 size={18} className="shrink-0 text-[#2F7D55]" aria-hidden="true" /> : <Circle size={18} className="shrink-0 text-charcoal/35" aria-hidden="true" />}
                <span className="min-w-0 flex-1 font-display text-[14.5px] font-bold text-charcoal">{c.name}</span>
                <Badge tone={c.done ? 'green' : 'amber'}>{c.done ? `Done${c.at ? ` ${clock(c.at)}` : ''}` : 'Not yet'}</Badge>
              </p>
              {c.now && <p className="mt-2 text-[13px] font-semibold text-charcoal">Now: {c.now}</p>}
              {share !== null && <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[#EFE8D8]"><span className={`block h-full rounded-full ${c.done ? 'bg-[#2F7D55]' : 'bg-[#D9A441]'}`} style={{ width: `${share}%` }} /></span>}
              <p className="mt-2 text-[12.5px] leading-relaxed text-charcoal/65">{c.reads}</p>
              <p className="mt-2 text-[11px] font-bold uppercase tracking-[0.1em] text-charcoal/45">{c.tasks.length === 1 ? 'The duty it ticks' : 'The duties it ticks'}</p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-[12.5px] leading-snug text-charcoal/75">{c.tasks.map((t) => <li key={t.id}>{t.text} <span className="text-charcoal/45">({t.group})</span></li>)}</ul>
              {link && <Link to={link[0]} className="mt-2.5 inline-flex items-center gap-1 text-[12.5px] font-bold text-sage hover:text-charcoal">{link[1]}<ArrowRight size={13} aria-hidden="true" /></Link>}
              {c.page === 'report' && own && <button type="button" onClick={onReport} className="mt-2.5 inline-flex items-center gap-1 text-[12.5px] font-bold text-sage hover:text-charcoal">{c.done ? 'Open the report' : 'Write the report'}<ArrowRight size={13} aria-hidden="true" /></button>}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

const PARTS = [
  [ListTodo, 'Assigned tasks', 'Work given specially to you by the HR Admin (or added by you). Move its progress in percent as you go, with a note.'],
  [Cpu, 'Checked by the system', 'The CRM reads the work you enter on other pages (attendance, floor rounds, calls, the report) and ticks these itself.'],
  [ListChecks, 'Duty list', 'Your fixed HR duties, the same every day. Tick each one when it is done, with a note if you want. Daily ones start fresh every morning, weekly on Monday, monthly on the 1st.'],
];
const HowItWorks = () => (
  <section className="rounded-[14px] border border-[#E8DFCB] bg-white px-4 py-3.5 shadow-card" aria-label="What is on this page">
    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-sage">What is on this page</p>
    <ol className="mt-2 grid gap-3 md:grid-cols-3">
      {PARTS.map(([Icon, title, text], index) => (
        <li key={title} className="flex gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EFF4F0] text-sage"><Icon size={16} aria-hidden="true" /></span>
          <span className="min-w-0"><span className="block text-[13.5px] font-bold text-charcoal">{index + 1}. {title}</span><span className="block text-[12.5px] leading-relaxed text-charcoal/65">{text}</span></span>
        </li>
      ))}
    </ol>
  </section>
);

// The headline numbers of a saved day report, in one line.
const summaryLine = (s) => [
  `Checklist ${s.checklist.done}/${s.checklist.total} (${s.checklist.percent}%)`,
  s.attendance ? `Attendance ${s.attendance.marked}/${s.attendance.expected}` : '',
  `Rounds ${s.rounds.done}/${s.rounds.total}`, `Calls ${s.calls.done}/${s.calls.target}`,
  `Assigned ${s.assigned.open} open, ${s.assigned.doneToday} done`, `${s.activity.total} actions`,
].filter(Boolean);

// My Day: the HR role's day. Three separate things: assigned tasks (with progress), the work the system checks by
// itself, and the duty list ticked by hand; then the end-of-day report, sent with the system's own count of the day.
// The HR Admin and the Super Admin can open anyone's day.
export default function MyDay() {
  const [person, setPerson] = useState('');
  const { data, error, reload } = useLoad('/hr/ops/my-day', person ? { user: person } : undefined);
  const [proof, setProof] = useState(null); // { task, value }
  const [eod, setEod] = useState(null);
  const [preview, setPreview] = useState({ report: null, error: '' });
  const [library, setLibrary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  // Live: a task the HR Admin assigns (or anything else changed by someone else) shows without a page refresh.
  useHrLive(() => { reload(); });

  // The system's count of the day, read fresh each time the report form opens.
  const eodOpen = Boolean(eod);
  useEffect(() => {
    if (!eodOpen) return undefined;
    let live = true;
    setPreview({ report: null, error: '' });
    api.get('/hr/ops/my-day/report', { skipCache: true }).then(({ data: body }) => { if (live) setPreview({ report: body.report, error: '' }); }).catch((err) => { if (live) setPreview({ report: null, error: errorText(err, 'The numbers could not be counted right now. You can still send the report.') }); });
    return () => { live = false; };
  }, [eodOpen]);

  const run = async (request, message) => {
    setBusy(true); setFormError('');
    try { await request(); setNotice(message); await reload(); refreshHrNavCounts(); return true; } catch (err) { setFormError(errorText(err)); return false; } finally { setBusy(false); }
  };
  const tick = async (event) => {
    event.preventDefault();
    const body = new FormData();
    body.append('task', proof.task.id);
    body.append('note', proof.value || '');
    if (await run(() => api.post('/hr/ops/my-day/ticks', body), 'Done.')) setProof(null);
  };
  const quickTick = (task) => { setFormError(''); setProof({ task, value: '' }); };
  const untick = (task) => {
    if (!window.confirm(`Untick "${task.text.slice(0, 80)}"? Its note is removed.`)) return;
    run(() => api.delete(`/hr/ops/my-day/ticks/${task.id}`), 'Unticked.');
  };

  const today = todayDay();
  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading your day...</Loading>;
  const { tasks, counts, can, member, own, team, logins } = data;
  const canTick = can.tick;
  const openReport = () => { setFormError(''); setEod({ done: data.todayEod?.done || '', blockers: data.todayEod?.blockers || '', tomorrow: data.todayEod?.tomorrow || '' }); };
  // Three kinds of work, kept apart: checked by the system, given by the HR Admin (repeating), and the duty list.
  const bySystem = (t) => t.auto && t.connected;
  const duty = (list) => list.filter((t) => !t.assigned && !bySystem(t));
  const repeating = [...tasks.d, ...tasks.w, ...tasks.m].filter((t) => t.assigned);
  const checks = (data.checks || []).filter((c) => c.connected);
  const myTodos = data.todos.filter((t) => t.status === 'open' && (!member || t.assignee === member.id));

  return (
    <div className="space-y-5">
      <PageHeader title="My Day" icon={ClipboardCheck}
        actions={<>
          {can.manageTasks && <Button variant="outline" onClick={() => setLibrary(true)}><Settings2 size={15} />Duty list setup</Button>}
          {own && <Button onClick={openReport}><FileText size={15} />{data.todayEod ? 'Edit end-of-day report' : 'Submit end-of-day report'}</Button>}
        </>}>
        {member ? `${own ? 'Your' : `${member.name}'s`} work for ${formatDay(today, { weekday: 'long', day: 'numeric', month: 'long' })}.` : 'The HR team\'s day.'} At the end of the day the report goes to the HR Admin with the numbers the system counted.
      </PageHeader>

      {notice && <Notice tone="good">{notice}</Notice>}
      {formError && !proof && !eod && <Notice tone="error">{formError}</Notice>}
      {!data.weekday && <Notice>Today is the office's day off or a holiday. Nothing here is counted as missed today.</Notice>}

      {can.manageTasks && logins.length > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label htmlFor="myday-person" className="text-sm font-semibold text-charcoal">Show the day of</label>
          <select id="myday-person" className={`${inputClass} sm:w-72`} value={person} onChange={(event) => { setNotice(''); setPerson(event.target.value); }}>
            <option value="">{data.member && own ? 'Me' : 'Choose someone'}</option>
            {logins.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.level === 'admin' ? 'HR Admin' : 'HR'})</option>)}
          </select>
        </div>
      )}

      {member && <HowItWorks />}

      {counts && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <TodayTile label="Today, in all" value={`${pctOf(counts.d)}%`} sub={`${counts.d.done} of ${counts.d.total} done`} tone={pctOf(counts.d) >= 90 ? 'good' : pctOf(counts.d) >= 50 ? 'warn' : 'bad'} />
          <TodayTile label="Assigned tasks open" value={myTodos.length} sub={`${myTodos.filter((t) => t.state === 'in_progress').length} in progress · ${myTodos.filter((t) => t.overdue).length} overdue`} tone={myTodos.some((t) => t.overdue) ? 'bad' : ''} />
          <TodayTile label="Checked by system" value={`${checks.filter((c) => c.done).length}/${checks.length}`} sub="Ticked by the CRM" />
          <TodayTile label="Duty list today" value={`${countOf(duty(tasks.d)).done}/${countOf(duty(tasks.d)).total}`} sub="Ticked by hand" />
          <TodayTile label="This week" value={`${counts.w.done}/${counts.w.total}`} sub="Weekly duties" />
          <TodayTile label="This month" value={`${counts.m.done}/${counts.m.total}`} sub="Monthly duties" />
        </div>
      )}

      <AssignedTasks todos={data.todos} logins={logins} meId={own ? member.id : ''} canAssignAnyone={can.assignAnyone} defaultAssignee={member?.id || ''} showAssignee={!member} onChanged={reload}
        title={member ? '1. Assigned tasks' : 'Assigned tasks of the HR team'}>
        {repeating.length > 0 && (
          <div className="mt-4">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.1em] text-sage">Repeating tasks added by the HR Admin</p>
            <ul className="-mx-2 space-y-0.5">{repeating.map((task) => <TaskRow key={task.id} task={task} canTick={canTick} onOpen={quickTick} onUntick={untick} extra={<span>{FREQ[task.freq]}{task.givenBy ? ` · given by ${task.givenBy}` : ''}</span>} />)}</ul>
          </div>
        )}
      </AssignedTasks>

      {member && <SystemChecks checks={checks} own={own} onReport={openReport} />}
      {member && checks.length > 0 && <p className="-mt-3 px-1 text-xs text-charcoal/50">2. These are counted from the CRM. Do the work on its page and it shows here by itself.</p>}

      {member && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Checklist title="3. Duty list of today" hint="tick each one when it is done" tasks={duty(tasks.d)} canTick={canTick} onOpen={quickTick} onUntick={untick} />
          <div className="space-y-5">
            <Checklist title="Duties of this week" tasks={duty(tasks.w)} canTick={canTick} onOpen={quickTick} onUntick={untick} />
            <Checklist title="Duties of this month" tasks={duty(tasks.m)} canTick={canTick} onOpen={quickTick} onUntick={untick} />
            {!canTick && <Notice>You are looking at {member.name}'s day. Only they can tick their tasks.</Notice>}
          </div>
        </div>
      )}
      {!member && <Notice>The HR Admin and the Super Admin have no checklist. Choose someone above to see their day, or look at the team below.</Notice>}

      {team.length > 0 && (
        <Panel title="Team completion today" hint="Daily tasks of each person in the HR team.">
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {team.map((m) => {
              const p = m.total ? Math.round((m.done / m.total) * 100) : 0;
              return (
                <li key={m.id}>
                  <button type="button" onClick={() => setPerson(m.id)} className="flex w-full items-center gap-3 rounded-xl border border-[#F0E8D8] px-3 py-2.5 text-left hover:border-sage/60">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-charcoal">{m.name}</span>
                      <span className="block text-xs text-charcoal/55">{m.done} of {m.total} daily tasks · {m.eod ? 'report sent' : 'no report yet'}</span>
                    </span>
                    <span className={`font-display text-lg font-extrabold tabular-nums ${p >= 80 ? 'text-[#2F7D55]' : p >= 50 ? 'text-[#B7791F]' : 'text-[#C2410C]'}`}>{p}%</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <Panel title="End-of-day reports" hint={can.assignAnyone ? 'Latest reports, each with the numbers the system counted when it was sent.' : 'Your latest reports, each with the numbers the system counted when it was sent.'}
        action={own ? <Button size="sm" variant="outline" onClick={openReport}><FileText size={14} />{data.todayEod ? 'Edit today\'s report' : 'Submit today\'s report'}</Button> : null}>
        {!data.eods.length && <p className="rounded-xl border border-dashed border-cardline px-4 py-8 text-center text-sm text-charcoal/55">No report yet.</p>}
        <ul className="space-y-3">
          {data.eods.map((r) => (
            <li key={r.id} className="rounded-xl border border-[#F0E8D8] p-3.5 text-[13px]">
              <p className="text-xs font-bold text-charcoal/60">{r.userName} · {formatDay(r.day, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}{r.at ? ` · sent ${when(r.at)}` : ''}</p>
              {r.summary && <p className="mt-2 flex flex-wrap gap-1.5">{summaryLine(r.summary).map((text) => <span key={text} className="rounded-md bg-[#EFF4F0] px-2 py-0.5 text-[11.5px] font-semibold tabular-nums text-charcoal/80">{text}</span>)}</p>}
              <p className="mt-2 whitespace-pre-line text-charcoal"><span className="font-semibold">Done: </span>{r.done}</p>
              <p className="mt-1 whitespace-pre-line text-charcoal/75"><span className="font-semibold">Stuck on: </span>{r.blockers || 'Nothing'}</p>
              {r.tomorrow && <p className="mt-1 whitespace-pre-line text-charcoal/75"><span className="font-semibold">Tomorrow: </span>{r.tomorrow}</p>}
              {r.summary && (
                <details className="mt-2.5">
                  <summary className="cursor-pointer text-[12.5px] font-bold text-sage hover:text-charcoal">Full day report (counted by the system)</summary>
                  <div className="mt-3 rounded-lg bg-offwhite-100/70 p-3"><DayReport report={r.summary} /></div>
                </details>
              )}
            </li>
          ))}
        </ul>
      </Panel>

      <p className="text-xs text-charcoal/50">The HR Admin reads each person's day, assigned tasks and report in HR Team Work.</p>

      <Modal open={Boolean(proof)} onClose={() => !busy && setProof(null)} title="Mark as done">
        {proof && (
          <form onSubmit={tick} className="space-y-4">
            <p className="text-sm text-charcoal">{proof.task.text}</p>
            <Field label="Note (optional)" hint="Anything worth knowing about it. You can leave it empty."><textarea className={`${inputClass} min-h-[80px]`} maxLength={300} value={proof.value} onChange={(event) => setProof({ ...proof, value: event.target.value })} autoFocus /></Field>
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setProof(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Mark done'}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={eodOpen} onClose={() => !busy && setEod(null)} title={`End-of-day report · ${formatDay(today, { weekday: 'long', day: 'numeric', month: 'long' })}`} className="max-w-3xl">
        {eod && (
          <form className="space-y-4" onSubmit={async (event) => { event.preventDefault(); if (await run(() => api.post('/hr/ops/my-day/eod', eod), 'Report submitted to the HR Admin, with the numbers of the day.')) setEod(null); }}>
            <section className="rounded-xl border border-[#E8DFCB] bg-white p-3.5">
              <p className="font-display text-[14.5px] font-bold text-charcoal">Your day, counted by the system</p>
              <p className="mb-3 text-[12.5px] text-charcoal/60">Read from the CRM right now and sent with your report. If a number looks wrong, finish that work on its page first, then open this again.</p>
              {!preview.report && !preview.error && <Loading>Counting your day...</Loading>}
              {preview.error && <Notice tone="warn">{preview.error}</Notice>}
              {preview.report && <DayReport report={preview.report} />}
            </section>
            <Field label="In your words: what did you finish today?" required><textarea className={`${inputClass} min-h-[96px]`} required minLength={10} maxLength={2000} value={eod.done} onChange={(event) => setEod({ ...eod, done: event.target.value })} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Anything blocking you?"><textarea className={`${inputClass} min-h-[64px]`} maxLength={1000} value={eod.blockers} onChange={(event) => setEod({ ...eod, blockers: event.target.value })} /></Field>
              <Field label="Plan for tomorrow"><textarea className={`${inputClass} min-h-[64px]`} maxLength={1000} value={eod.tomorrow} onChange={(event) => setEod({ ...eod, tomorrow: event.target.value })} /></Field>
            </div>
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setEod(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Sending...' : 'Submit report'}</Button>
            </div>
          </form>
        )}
      </Modal>

      {library && <TaskLibrary onClose={() => { setLibrary(false); reload(); }} />}
    </div>
  );
}
