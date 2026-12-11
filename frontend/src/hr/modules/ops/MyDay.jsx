import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckSquare, ClipboardCheck, FileText, ListPlus, Paperclip, Plus, Settings2, Square } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, todayDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { Empty, Field, Loading, Notice, PageHeader, Panel, TodayTile, inputClass } from '../../components/HrUi.jsx';
import { useLoad } from './opsUi.jsx';
import TaskLibrary from './TaskLibrary.jsx';

const TAG_TONE = { 'Checked by system': 'teal', 'Proof saved': 'green', Verified: 'green', 'Spot check pending': 'amber', 'Failed check': 'danger' };
const pctOf = (c) => (c && c.total ? Math.round((c.done / c.total) * 100) : 0);

function TaskRow({ task, canTick, onOpen, onUntick }) {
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
          <span>{task.group}</span>
          {task.tag && <Badge tone={TAG_TONE[task.tag] || 'default'}>{task.tag}</Badge>}
          {task.auto && !task.connected && <span className="text-[#7C5B2E]">System check not connected yet: tick with a note</span>}
          {task.tick?.proof && task.tick.proofType !== 'system' && <span className="max-w-full truncate">Proof: {task.tick.proof}</span>}
          {task.tick?.hasFile && <a href="#" onClick={(event) => { event.preventDefault(); event.stopPropagation(); openFile(task.tick.id); }} className="inline-flex items-center gap-1 font-semibold text-sage hover:text-charcoal"><Paperclip size={11} />{task.tick.fileName || 'File'}</a>}
          {failed && task.tick.verifyNote && <span className="text-[#9F1D1D]">Check failed: {task.tick.verifyNote}</span>}
        </span>
      </span>
    </li>
  );
}
const openFile = async (id) => {
  try {
    const { data } = await api.get(`/hr/ops/my-day/ticks/${id}/file`, { responseType: 'blob', skipCache: true });
    window.open(URL.createObjectURL(data), '_blank', 'noopener');
  } catch { /* the page shows nothing more */ }
};

function Checklist({ title, tasks, counts, canTick, onOpen, onUntick }) {
  if (!tasks.length) return null;
  const groups = [...new Set(tasks.map((t) => t.group))];
  return (
    <Panel title={title} hint={`${counts.done} of ${counts.total} done`}
      action={<span className="block h-2 w-24 overflow-hidden rounded-full bg-[#EFE8D8]"><span className="block h-full rounded-full bg-[#2F7D55]" style={{ width: `${pctOf(counts)}%` }} /></span>}>
      <div className="space-y-4">
        {groups.map((group) => (
          <div key={group}>
            {groups.length > 1 && <p className="mb-1 px-2 text-[11px] font-bold uppercase tracking-[0.1em] text-sage">{group}</p>}
            <ul className="-mx-2 space-y-0.5">{tasks.filter((t) => t.group === group).map((task) => <TaskRow key={task.id} task={task} canTick={canTick} onOpen={onOpen} onUntick={onUntick} />)}</ul>
          </div>
        ))}
      </div>
    </Panel>
  );
}

// My Day: the HR team's recurring checklist (daily, weekly, monthly) with proof of work, delegated tasks and the
// end-of-day report. The HR Admin and the Super Admin also see the whole team and can open anyone's day.
export default function MyDay() {
  const [person, setPerson] = useState('');
  const { data, error, reload } = useLoad('/hr/ops/my-day', person ? { user: person } : undefined);
  const [proof, setProof] = useState(null); // { task, value, file }
  const [eod, setEod] = useState(null);
  const [todo, setTodo] = useState(null);
  const [library, setLibrary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  const run = async (request, message) => {
    setBusy(true); setFormError('');
    try { const result = await request(); setNotice(typeof message === 'function' ? message(result) : message); await reload(); return true; } catch (err) { setFormError(errorText(err)); return false; } finally { setBusy(false); }
  };
  const tick = async (event) => {
    event.preventDefault();
    const body = new FormData();
    body.append('task', proof.task.id);
    body.append('value', proof.value || '');
    if (proof.file) body.append('file', proof.file);
    if (await run(() => api.post('/hr/ops/my-day/ticks', body), ({ data: r }) => (r.spotCheck ? `Ticked. It goes for a spot check (${r.spotCheck.toLowerCase()}).` : 'Ticked.'))) setProof(null);
  };
  const quickTick = (task) => {
    if (task.proof === 'none') run(() => { const body = new FormData(); body.append('task', task.id); return api.post('/hr/ops/my-day/ticks', body); }, 'Ticked.');
    else { setFormError(''); setProof({ task, value: '', file: null }); }
  };
  const untick = (task) => {
    if (!window.confirm(`Untick "${task.text.slice(0, 80)}"? Its proof is removed.`)) return;
    run(() => api.delete(`/hr/ops/my-day/ticks/${task.id}`), 'Unticked.');
  };

  const today = todayDay();
  const openTodos = useMemo(() => (data?.todos || []).filter((t) => t.status === 'open'), [data]);
  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading your day...</Loading>;
  const { tasks, counts, can, member, own, team, logins } = data;
  const canTick = can.tick;

  return (
    <div className="space-y-5">
      <PageHeader title="My Day" icon={ClipboardCheck}
        actions={<>
          {can.manageTasks && <Button variant="outline" onClick={() => setLibrary(true)}><Settings2 size={15} />Recurring tasks</Button>}
          {own && <Button onClick={() => { setFormError(''); setEod({ done: data.todayEod?.done || '', blockers: data.todayEod?.blockers || '', tomorrow: data.todayEod?.tomorrow || '' }); }}><FileText size={15} />{data.todayEod ? 'Edit end-of-day report' : 'Submit end-of-day report'}</Button>}
        </>}>
        {member ? `${own ? 'Your' : `${member.name}'s`} checklist for ${formatDay(today, { weekday: 'long', day: 'numeric', month: 'long' })}.` : 'The HR team\'s checklists.'} Daily tasks reset every morning, weekly tasks every Monday, monthly tasks on the 1st. Some tasks tick themselves when the system sees the work done.
      </PageHeader>

      {notice && <Notice tone="good">{notice}</Notice>}
      {formError && !proof && !eod && !todo && <Notice tone="error">{formError}</Notice>}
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

      {counts && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <TodayTile label="Today" value={`${counts.d.done}/${counts.d.total}`} sub={`${pctOf(counts.d)}% done`} tone={pctOf(counts.d) >= 90 ? 'good' : pctOf(counts.d) >= 50 ? 'warn' : 'bad'} />
          <TodayTile label="This week" value={`${counts.w.done}/${counts.w.total}`} sub="Weekly tasks" />
          <TodayTile label="This month" value={`${counts.m.done}/${counts.m.total}`} sub="Monthly tasks" />
          <TodayTile label="Open tasks given to me" value={openTodos.filter((t) => t.assignee === member?.id).length} sub={`${openTodos.filter((t) => t.assignee === member?.id && t.overdue).length} overdue`} />
        </div>
      )}

      {member && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Checklist title="Today" tasks={tasks.d} counts={counts.d} canTick={canTick} onOpen={quickTick} onUntick={untick} />
          <div className="space-y-5">
            <Checklist title="This week" tasks={tasks.w} counts={counts.w} canTick={canTick} onOpen={quickTick} onUntick={untick} />
            <Checklist title="This month" tasks={tasks.m} counts={counts.m} canTick={canTick} onOpen={quickTick} onUntick={untick} />
            {!canTick && <Notice>You are looking at {member.name}'s day. Only they can tick their tasks.</Notice>}
          </div>
        </div>
      )}
      {!member && <Notice>The Super Admin has no checklist. Choose someone above to see their day, or look at the team below.</Notice>}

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

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Delegated tasks" hint="One-off tasks with a due date." action={<Button size="sm" variant="outline" onClick={() => { setFormError(''); setTodo({ text: '', assignee: member?.id || '', due: today, priority: 'Normal' }); }}><ListPlus size={14} />Add task</Button>}>
          {!data.todos.length && <Empty>No delegated tasks.</Empty>}
          <ul className="-mx-2 space-y-0.5">
            {data.todos.map((t) => (
              <li key={t.id} className="flex items-start gap-3 rounded-lg px-2 py-2">
                <button type="button" aria-label={t.status === 'done' ? 'Mark as not done' : 'Mark as done'} disabled={busy} onClick={() => run(() => api.patch(`/hr/ops/todos/${t.id}`, { status: t.status === 'done' ? 'open' : 'done' }), t.status === 'done' ? 'Task reopened.' : 'Task done.')} className="mt-0.5 shrink-0">
                  {t.status === 'done' ? <CheckSquare size={18} className="text-[#2F7D55]" /> : <Square size={18} className="text-charcoal/35" />}
                </button>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[13.5px] ${t.status === 'done' ? 'text-charcoal/50 line-through' : 'text-charcoal'}`}>{t.text}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-charcoal/55">
                    {t.assigneeName}{t.due && ` · due ${formatDay(t.due, { day: 'numeric', month: 'short' })}`}
                    {t.overdue && <Badge tone="danger">Overdue</Badge>}{t.priority === 'High' && <Badge tone="amber">High</Badge>}
                  </span>
                </span>
                {t.status === 'open' && <button type="button" className="shrink-0 text-xs font-semibold text-charcoal/45 hover:text-[#8C3B2E]" disabled={busy} onClick={() => run(() => api.patch(`/hr/ops/todos/${t.id}`, { status: 'cancelled' }), 'Task cancelled.')}>Cancel</button>}
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="End-of-day reports" hint={can.assignAnyone ? 'Latest reports.' : 'Your latest reports.'}>
          {!data.eods.length && <Empty>No report yet.</Empty>}
          <ul className="space-y-3">
            {data.eods.map((r) => (
              <li key={r.id} className="rounded-xl border border-[#F0E8D8] p-3 text-[13px]">
                <p className="text-xs font-bold text-charcoal/60">{r.userName} · {formatDay(r.day)}</p>
                <p className="mt-1.5 whitespace-pre-line text-charcoal"><span className="font-semibold">Done: </span>{r.done}</p>
                <p className="mt-1 whitespace-pre-line text-charcoal/75"><span className="font-semibold">Blockers: </span>{r.blockers || 'None'}</p>
                {r.tomorrow && <p className="mt-1 whitespace-pre-line text-charcoal/75"><span className="font-semibold">Tomorrow: </span>{r.tomorrow}</p>}
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <p className="text-xs text-charcoal/50">Floor rounds and surprise checks are on <Link to={HR_PAGES.rounds} className="font-semibold text-sage hover:text-charcoal">Floor Rounds &amp; Checks</Link>. A share of ticks, and every burst of quick ticks, go to the HR Admin for a spot check.</p>

      <Modal open={Boolean(proof)} onClose={() => !busy && setProof(null)} title="Proof of work">
        {proof && (
          <form onSubmit={tick} className="space-y-4">
            <p className="text-sm text-charcoal">{proof.task.text}</p>
            {proof.task.proof === 'file' ? (
              <>
                <Field label={proof.task.prompt} required><input className={inputClass} type="file" accept="image/*,application/pdf,.doc,.docx" required onChange={(event) => setProof({ ...proof, file: event.target.files?.[0] || null })} /></Field>
                <Field label="Note (optional)"><input className={inputClass} maxLength={300} value={proof.value} onChange={(event) => setProof({ ...proof, value: event.target.value })} /></Field>
              </>
            ) : (
              <Field label={proof.task.prompt} required>
                {proof.task.proof === 'number'
                  ? <input className={inputClass} type="number" min={1} required value={proof.value} onChange={(event) => setProof({ ...proof, value: event.target.value })} autoFocus />
                  : proof.task.proof === 'link'
                    ? <input className={inputClass} type="url" required placeholder="https://" value={proof.value} onChange={(event) => setProof({ ...proof, value: event.target.value })} autoFocus />
                    : <textarea className={`${inputClass} min-h-[96px]`} required value={proof.value} onChange={(event) => setProof({ ...proof, value: event.target.value })} autoFocus />}
              </Field>
            )}
            <p className="flex items-start gap-2 text-[12px] text-charcoal/60"><AlertTriangle size={13} className="mt-0.5 shrink-0" />Empty or vague proof is refused. Some ticks are checked against the real work.</p>
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setProof(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Tick with this proof'}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(eod)} onClose={() => !busy && setEod(null)} title="End-of-day report">
        {eod && (
          <form className="space-y-4" onSubmit={async (event) => { event.preventDefault(); if (await run(() => api.post('/hr/ops/my-day/eod', eod), 'Report submitted.')) setEod(null); }}>
            <Field label="What did you finish today?" required><textarea className={`${inputClass} min-h-[96px]`} required minLength={10} maxLength={2000} value={eod.done} onChange={(event) => setEod({ ...eod, done: event.target.value })} autoFocus /></Field>
            <Field label="Anything blocking you?"><textarea className={`${inputClass} min-h-[64px]`} maxLength={1000} value={eod.blockers} onChange={(event) => setEod({ ...eod, blockers: event.target.value })} /></Field>
            <Field label="Plan for tomorrow"><textarea className={`${inputClass} min-h-[64px]`} maxLength={1000} value={eod.tomorrow} onChange={(event) => setEod({ ...eod, tomorrow: event.target.value })} /></Field>
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setEod(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Submit report'}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(todo)} onClose={() => !busy && setTodo(null)} title="Add a task">
        {todo && (
          <form className="space-y-4" onSubmit={async (event) => { event.preventDefault(); if (await run(() => api.post('/hr/ops/todos', todo), 'Task added.')) setTodo(null); }}>
            <Field label="What needs to be done" required><textarea className={`${inputClass} min-h-[72px]`} required minLength={3} maxLength={500} value={todo.text} onChange={(event) => setTodo({ ...todo, text: event.target.value })} autoFocus /></Field>
            {can.assignAnyone && (
              <Field label="Who does it" required>
                <select className={inputClass} required value={todo.assignee} onChange={(event) => setTodo({ ...todo, assignee: event.target.value })}>
                  <option value="">Choose someone</option>
                  {logins.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Due date"><input className={inputClass} type="date" value={todo.due} onChange={(event) => setTodo({ ...todo, due: event.target.value })} /></Field>
              <Field label="Priority"><select className={inputClass} value={todo.priority} onChange={(event) => setTodo({ ...todo, priority: event.target.value })}><option>Normal</option><option>High</option></select></Field>
            </div>
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setTodo(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}><Plus size={14} />{busy ? 'Saving...' : 'Add task'}</Button>
            </div>
          </form>
        )}
      </Modal>

      {library && <TaskLibrary onClose={() => { setLibrary(false); reload(); }} />}
    </div>
  );
}
