import { useState } from 'react';
import { CheckCircle2, CircleDashed, History, ListPlus, Loader, Plus } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Empty, Field, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import { when } from './opsUi.jsx';
import { refreshHrNavCounts } from '../../useHrLive.js';

const STATE = {
  not_started: { label: 'Not started', tone: 'default', icon: CircleDashed, bar: 'bg-[#C9BFAD]' },
  in_progress: { label: 'In progress', tone: 'amber', icon: Loader, bar: 'bg-[#D9A441]' },
  done: { label: 'Done', tone: 'green', icon: CheckCircle2, bar: 'bg-[#2F7D55]' },
};
const STEPS = [0, 25, 50, 75, 100];
const stateOf = (percent) => (percent >= 100 ? 'done' : percent > 0 ? 'in_progress' : 'not_started');
const day = (value) => formatDay(value, { day: 'numeric', month: 'short' });

function Bar({ percent, state }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-2 min-w-[80px] flex-1 overflow-hidden rounded-full bg-[#EFE8D8]" role="img" aria-label={`${percent}% done`}>
        <span className={`block h-full rounded-full ${STATE[state].bar}`} style={{ width: `${percent}%` }} />
      </span>
      <span className="w-10 shrink-0 text-right text-[13px] font-bold tabular-nums text-charcoal">{percent}%</span>
    </span>
  );
}

function TaskCard({ task, showAssignee, canUpdate, canCancel, busy, onUpdate, onCancel }) {
  const [open, setOpen] = useState(false);
  const s = STATE[task.state];
  const Icon = s.icon;
  return (
    <li className={`rounded-xl border px-3.5 py-3 ${task.state === 'done' ? 'border-[#E3EDE5] bg-[#F7FAF7]' : task.overdue ? 'border-[#F0CFC9] bg-white' : 'border-[#EDE5D3] bg-white'}`}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <Icon size={18} aria-hidden="true" className={`mt-0.5 shrink-0 ${task.state === 'done' ? 'text-[#2F7D55]' : task.state === 'in_progress' ? 'text-[#B7791F]' : 'text-charcoal/35'}`} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className={`whitespace-pre-line text-[13.5px] leading-snug ${task.state === 'done' ? 'text-charcoal/65' : 'text-charcoal'}`}>{task.text}</p>
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-charcoal/55">
            <Badge tone={s.tone}>{s.label}{task.state === 'in_progress' ? ` ${task.progress}%` : ''}</Badge>
            {task.overdue && <Badge tone="danger">Overdue</Badge>}
            {task.priority === 'High' && <Badge tone="orange">High priority</Badge>}
            {showAssignee && <span className="font-semibold text-charcoal/75">For {task.assigneeName}</span>}
            <span>{task.own ? 'Added by themselves' : `Given by ${task.createdByName || 'HR Admin'}`}{task.createdAt ? ` on ${when(task.createdAt)}` : ''}</span>
            {task.due && <span>· due {day(task.due)}</span>}
          </p>
          <Bar percent={task.progress} state={task.state} />
          <p className="text-[12px] text-charcoal/65">
            {task.state === 'done' && <>Done {when(task.doneAt) || ''}</>}
            {task.state === 'in_progress' && <>{task.startedAt ? `Started ${when(task.startedAt)}` : 'Started'}{task.updatedAt ? ` · last update ${when(task.updatedAt)}` : ''}</>}
            {task.state === 'not_started' && 'No work marked on it yet.'}
            {task.note && <span className="mt-1 block whitespace-pre-line rounded-md bg-offwhite-100 px-2 py-1 text-charcoal/80">{task.note}</span>}
          </p>
          {open && (
            <ol className="space-y-1 border-l-2 border-[#EDE5D3] pl-3 text-[12px] text-charcoal/70">
              {task.updates.length === 0 && <li>No update yet.</li>}
              {task.updates.map((u, index) => (
                <li key={`${u.at}-${index}`}><b className="tabular-nums text-charcoal">{u.progress}%</b> · {when(u.at)}{u.byName ? ` · ${u.byName}` : ''}{u.note && <span className="block whitespace-pre-line text-charcoal/60">{u.note}</span>}</li>
              ))}
            </ol>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:flex-col sm:items-end">
          {canUpdate && <Button size="sm" variant={task.state === 'done' ? 'outline' : 'primary'} disabled={busy} onClick={() => onUpdate(task)}>{task.state === 'done' ? 'Reopen' : 'Update progress'}</Button>}
          <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-charcoal/55 hover:text-charcoal" onClick={() => setOpen((v) => !v)} aria-expanded={open}><History size={12} aria-hidden="true" />{open ? 'Hide history' : `History (${task.updates.length})`}</button>
          {canCancel && task.status === 'open' && <button type="button" className="text-xs font-semibold text-charcoal/45 hover:text-[#8C3B2E]" disabled={busy} onClick={() => onCancel(task)}>Cancel task</button>}
        </div>
      </div>
    </li>
  );
}

// Assigned tasks: one-off work given to an HR person (by the HR Admin, or added by themselves). Kept apart from the
// daily duty list. The person moves the progress (0 to 100%) with a note; every move is kept with its time.
// `children`: extra rows shown under the list (the repeating tasks the HR Admin added, on My Day).
export default function AssignedTasks({ todos, logins = [], meId = '', canAssignAnyone = false, defaultAssignee = '', showAssignee = false, onChanged, title = 'Assigned tasks', hint, children }) {
  const [add, setAdd] = useState(null);
  const [move, setMove] = useState(null); // { task, progress, note }
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = todos.filter((t) => t.status === 'open');
  const done = todos.filter((t) => t.status === 'done');
  const inProgress = open.filter((t) => t.state === 'in_progress').length;

  const run = async (request, close) => {
    setBusy(true); setError('');
    try { await request(); close?.(); refreshHrNavCounts(); await onChanged?.(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const cancel = (task) => { if (window.confirm(`Cancel this task?\n\n${task.text.slice(0, 120)}`)) run(() => api.patch(`/hr/ops/todos/${task.id}`, { status: 'cancelled' })); };
  const card = (task) => (
    <TaskCard key={task.id} task={task} showAssignee={showAssignee} busy={busy}
      canUpdate={task.assignee === meId || canAssignAnyone} canCancel={canAssignAnyone || task.own}
      onUpdate={(t) => { setError(''); setMove({ task: t, progress: t.state === 'done' ? 75 : t.progress, note: '' }); }} onCancel={cancel} />
  );

  return (
    <Panel title={title}
      hint={hint || `${open.length} open (${inProgress} in progress, ${open.filter((t) => t.overdue).length} overdue) · ${done.length} finished in the last 30 days`}
      action={<Button size="sm" variant="outline" onClick={() => { setError(''); setAdd({ text: '', assignee: defaultAssignee || (canAssignAnyone ? '' : meId), due: todayDay(), priority: 'Normal' }); }}><ListPlus size={14} />{canAssignAnyone ? 'Assign a task' : 'Add a task for myself'}</Button>}>
      {error && !add && !move && <div className="mb-3"><Notice tone="error">{error}</Notice></div>}
      {open.length === 0 && <Empty>{canAssignAnyone ? 'No open task. Use "Assign a task" to give one to someone in the HR team.' : 'No task is assigned to you right now.'}</Empty>}
      <ul className="space-y-2.5">{open.map(card)}</ul>
      {children}
      {done.length > 0 && (
        <div className="mt-4">
          <button type="button" className="text-xs font-bold uppercase tracking-[0.1em] text-sage hover:text-charcoal" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>{showDone ? 'Hide' : 'Show'} finished tasks ({done.length})</button>
          {showDone && <ul className="mt-2 space-y-2.5">{done.map(card)}</ul>}
        </div>
      )}

      <Modal open={Boolean(move)} onClose={() => !busy && setMove(null)} title="Update progress">
        {move && (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); run(() => api.patch(`/hr/ops/todos/${move.task.id}`, { progress: Number(move.progress), note: move.note }), () => setMove(null)); }}>
            <p className="whitespace-pre-line text-sm text-charcoal">{move.task.text}</p>
            <div>
              <p className="mb-1.5 text-[13px] font-semibold text-charcoal">How much of it is done? <span className="ml-1 font-display text-lg font-extrabold tabular-nums">{move.progress}%</span> <Badge tone={STATE[stateOf(move.progress)].tone}>{STATE[stateOf(move.progress)].label}</Badge></p>
              <div className="flex flex-wrap gap-1.5">
                {STEPS.map((step) => (
                  <button key={step} type="button" onClick={() => setMove({ ...move, progress: step })} aria-pressed={Number(move.progress) === step}
                    className={`rounded-lg border px-3 py-1.5 text-[13px] font-bold tabular-nums transition ${Number(move.progress) === step ? 'border-sage bg-sage text-white' : 'border-cardline bg-white text-charcoal hover:border-sage/60'}`}>{step === 0 ? 'Not started' : step === 100 ? '100% Done' : `${step}%`}</button>
                ))}
              </div>
              <input type="range" min={0} max={100} step={5} value={move.progress} onChange={(event) => setMove({ ...move, progress: Number(event.target.value) })} className="mt-3 w-full accent-[#6B8272]" aria-label="Progress in percent" />
            </div>
            <Field label="Note (optional)" hint="What is done so far, and what is left. The HR Admin reads this."><textarea className={`${inputClass} min-h-[80px]`} maxLength={300} value={move.note} onChange={(event) => setMove({ ...move, note: event.target.value })} /></Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setMove(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Saving...' : Number(move.progress) >= 100 ? 'Mark as done' : `Save ${move.progress}%`}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(add)} onClose={() => !busy && setAdd(null)} title={canAssignAnyone ? 'Assign a task' : 'Add a task for myself'}>
        {add && (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); run(() => api.post('/hr/ops/todos', add), () => setAdd(null)); }}>
            <Field label="What needs to be done" required><textarea className={`${inputClass} min-h-[72px]`} required minLength={3} maxLength={500} value={add.text} onChange={(event) => setAdd({ ...add, text: event.target.value })} autoFocus /></Field>
            {canAssignAnyone && (
              <Field label="Who does it" required>
                <select className={inputClass} required value={add.assignee} onChange={(event) => setAdd({ ...add, assignee: event.target.value })}>
                  <option value="">Choose someone</option>
                  {logins.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Due date"><input className={inputClass} type="date" value={add.due} onChange={(event) => setAdd({ ...add, due: event.target.value })} /></Field>
              <Field label="Priority"><select className={inputClass} value={add.priority} onChange={(event) => setAdd({ ...add, priority: event.target.value })}><option>Normal</option><option>High</option></select></Field>
            </div>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setAdd(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}><Plus size={14} />{busy ? 'Saving...' : canAssignAnyone ? 'Assign task' : 'Add task'}</Button>
            </div>
          </form>
        )}
      </Modal>
    </Panel>
  );
}
