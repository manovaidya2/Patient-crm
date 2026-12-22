// Given tasks: the side list on "My work today" (where a person can also write down a task they were given by word of
// mouth), and the page where the Admin, Manager or Doctor gives and checks them.
import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import api from '../api/axios.js';
import useLiveEvent from '../api/useLiveEvent.js';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import { Section } from '../components/ui/Layout.jsx';
import ProofPicker from '../components/ui/ProofPicker.jsx';
import { PROOF_HELP, Chip, Proof, hasProof, alertBox, clockOf, duration, field, fieldLabel, messageOf, whenOf } from './shared.jsx';

const isOpen = (t) => ['open', 'started'].includes(t.status);
const timeLeft = (t) => { const s = (new Date(t.dueAt) - new Date()) / 1000; return s > 0 ? `${duration(s)} left` : `${duration(-s) || 'just'} over`; };
function TaskState({ task }) {
  if (task.status === 'cancelled') return <Badge tone="inactive">Cancelled</Badge>;
  if (task.status === 'verified') return <Badge tone="green">Verified</Badge>;
  if (task.status === 'done') return <Badge tone="orange">Waiting for check</Badge>;
  if (task.sentBack) return <Badge tone="danger">Sent back</Badge>;
  if (task.overdue) return <Badge tone="danger">Past the deadline</Badge>;
  return <Badge tone={task.status === 'started' ? 'teal' : 'default'}>{task.status === 'started' ? 'Started' : 'Not started'}</Badge>;
}

// One task with everything that happened to it, and the buttons this person may use.
function TaskCard({ task, onStep, showPerson }) {
  const [form, setForm] = useState('');
  const [note, setNote] = useState('');
  const [due, setDue] = useState('');
  const [more, setMore] = useState(false);
  const [files, setFiles] = useState([]);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (step, body = {}) => { setBusy(true); const ok = await onStep(task, step, body); setBusy(false); if (ok) { setForm(''); setNote(''); setDue(''); setFiles([]); } };
  const submit = (e) => {
    e.preventDefault();
    if (form !== 'done') { run(form, { note, ...(due ? { dueAt: new Date(`${due}:00+05:30`).toISOString() } : {}) }); return; }
    // Finishing a task needs its proof.
    if (!hasProof({ files: files.length, note, what: task.title })) { setProblem(PROOF_HELP); return; }
    if (files.length > 3) { setProblem('At most 3 files can be added.'); return; }
    const body = new FormData(); body.append('note', note); files.forEach((f) => body.append('proof', f));
    run('done', body);
  };
  const lastReturn = task.returns[task.returns.length - 1];
  const FORMS = {
    done: ['Details: what did you do?', 'Send as done', 'primary', false],
    verify: ['Note (optional)', 'Verify task', 'primary', false],
    return: ['What has to be corrected?', 'Send back', 'danger', true],
    due: ['', 'Save new deadline', 'primary', false],
    cancel: task.canCheck ? ['Why is it cancelled? (optional)', 'Cancel this task', 'danger', false] : ['Why are you removing this task?', 'Remove this task', 'danger', true],
  };
  return (
    <li className={`rounded-xl border bg-white px-3.5 py-3 ${isOpen(task) && (task.overdue || task.sentBack) ? 'border-[#FCA5A5]' : 'border-[#E8DFCB]'}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <TaskState task={task} />
        {task.urgent && isOpen(task) && <Badge tone="action">Urgent</Badge>}
        {task.late && !isOpen(task) && <Badge tone="amber">Done late</Badge>}
        {task.selfAdded && <Badge tone="default">{showPerson ? 'Added by the person' : 'Added by you'}</Badge>}
      </div>
      <p className="mt-1.5 break-words text-[13.5px] font-bold text-charcoal">{task.title}</p>
      {task.who && <p className="text-[12.5px] text-charcoal/70">For: {task.who}</p>}
      {task.details && <p className="mt-0.5 whitespace-pre-wrap break-words text-[12.5px] text-charcoal/70">{task.details}</p>}
      <p className="mt-1 text-[12px] text-charcoal/60">
        {task.selfAdded
          ? <>Added {whenOf(task.createdAt)} by {showPerson ? <><span className="font-semibold text-charcoal">{task.assigneeName}</span> ({task.assigneeRole})</> : 'you'} · given by <span className="font-semibold text-charcoal">{task.givenByName}</span> ({task.givenByRole})</>
          : <>Given {whenOf(task.createdAt)} by {task.givenByName}{showPerson ? ' to ' : ''}{showPerson && <><span className="font-semibold text-charcoal">{task.assigneeName}</span> ({task.assigneeRole})</>}</>} · to be done by {whenOf(task.dueAt)}{isOpen(task) && <span className={task.overdue ? 'font-bold text-[#9F1D1D]' : ''}> · {timeLeft(task)}</span>}
      </p>
      {task.sentBack && lastReturn && <p className="mt-2 rounded-lg bg-[#FEF2F2] px-2.5 py-1.5 text-[12.5px] font-medium text-[#9F1D1D]">{lastReturn.byName}: {lastReturn.note}</p>}
      {['done', 'verified'].includes(task.status) && (
        <div className="mt-2 space-y-1.5 rounded-lg bg-[#FBF7ED] px-2.5 py-2 text-[12.5px] text-charcoal">
          <p>Done {whenOf(task.doneAt)}, {duration((new Date(task.doneAt) - new Date(task.createdAt)) / 1000) || 'under a minute'} after it was {task.selfAdded ? 'added' : 'given'}{task.doneNote ? `: ${task.doneNote}` : ''}</p>
          <Proof files={task.proof} written={task.proofText} />
        </div>
      )}
      {task.status === 'verified' && <p className="mt-2 text-[12.5px] text-charcoal/70">Verified by {task.verifiedByName} {whenOf(task.verifiedAt)}{task.verifyNote ? `: ${task.verifyNote}` : ''}</p>}

      {form ? (
        <form className="mt-2.5 space-y-2" onSubmit={submit}>
          {form === 'done' && <><p className="text-[12px] text-charcoal/65">Proof: add a photo or PDF, <b>or</b> write the details of what you did below. Any one is enough.</p><ProofPicker files={files} setFiles={(next) => { setProblem(''); setFiles(next); }} /></>}
          {FORMS[form][0] && <div><label className={fieldLabel} htmlFor={`task-note-${task.id}`}>{FORMS[form][0]}</label><textarea id={`task-note-${task.id}`} rows={2} autoFocus maxLength={2000} value={note} onChange={(e) => { setProblem(''); setNote(e.target.value); }} className={`${field} w-full`} /></div>}
          {form === 'done' && problem && <p role="alert" className="text-[12.5px] font-semibold text-[#9F1D1D]">{problem}</p>}
          {['return', 'due'].includes(form) && <div><label className={fieldLabel} htmlFor={`task-due-${task.id}`}>New deadline{form === 'return' ? ' (optional)' : ''}</label><input id={`task-due-${task.id}`} type="datetime-local" required={form === 'due'} value={due} onChange={(e) => setDue(e.target.value)} className={field} /></div>}
          <div className="flex gap-2"><Button type="submit" size="sm" variant={FORMS[form][2]} disabled={busy || (FORMS[form][3] && note.trim().length < 3)}>{FORMS[form][1]}</Button><Button variant="ghost" size="sm" onClick={() => setForm('')}>Back</Button></div>
        </form>
      ) : (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {task.mine && task.status === 'open' && <Button variant="outline" size="sm" disabled={busy} onClick={() => run('start')}>Start</Button>}
          {task.mine && isOpen(task) && <Button size="sm" onClick={() => setForm('done')}>Mark done</Button>}
          {task.canCheck && task.status === 'done' && <><Button size="sm" onClick={() => setForm('verify')}>Verify</Button><Button variant="danger" size="sm" onClick={() => setForm('return')}>Send back</Button></>}
          {task.canCheck && isOpen(task) && <><Button variant="outline" size="sm" onClick={() => setForm('due')}>Change deadline</Button><Button variant="ghost" size="sm" onClick={() => setForm('cancel')}>Cancel task</Button></>}
          {!task.canCheck && task.canRemove && <Button variant="ghost" size="sm" onClick={() => setForm('cancel')}>Remove</Button>}
          <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="ml-auto inline-flex items-center gap-1 text-[12px] font-semibold text-charcoal/60 hover:text-charcoal">History<ChevronDown size={13} className={more ? 'rotate-180' : ''} /></button>
        </div>
      )}
      {more && <ol className="mt-2 space-y-1 border-l-2 border-[#EFE3CF] pl-3 text-[12px] text-charcoal/75">{task.log.map((l, i) => <li key={`${l.at}-${i}`}><span className="text-charcoal/50">{whenOf(l.at)}</span> {l.byName}: {l.text}</li>)}</ol>}
    </li>
  );
}

const useSteps = (load, showToast) => async (task, step, body) => {
  try { const { data } = await api.post(`/daily/tasks/${task.id}/${step}`, body); showToast(data.message); await load(); return true; }
  catch (err) { showToast(messageOf(err, 'Could not save. Try again.'), 'error'); return false; }
};

const tomorrowAtSix = () => { const d = new Date(Date.now() + 330 * 60000 + 86400000); return `${d.toISOString().slice(0, 10)}T18:00`; };
const todayAt = (hhmm) => `${new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)}T${hhmm}`;
const firstDue = () => (clockOf() < '17:00' ? todayAt('18:00') : tomorrowAtSix());

// A task given by word of mouth: the person writes it down and names who gave it. It goes to that person and the Manager.
function AddOwnTask({ givers, onAdded, onClose, showToast }) {
  const [form, setForm] = useState({ title: '', givenBy: givers.length === 1 ? givers[0].id : '', who: '', details: '', due: firstDue() });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const ORDER = ['admin', 'manager', 'doctor'];
  const roles = [...new Set([...givers].sort((a, b) => ORDER.indexOf(a.role) - ORDER.indexOf(b.role)).map((g) => g.roleLabel))];
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const { due, ...rest } = form; const { data } = await api.post('/daily/tasks/own', { ...rest, dueAt: new Date(`${due}:00+05:30`).toISOString() }); showToast(data.message); onAdded(); }
    catch (err) { showToast(messageOf(err, 'Could not add the task. Try again.'), 'error'); setBusy(false); }
  };
  return (
    <form onSubmit={save} className="space-y-2.5 rounded-xl border border-[#E8DFCB] bg-[#FBF7ED] px-3 py-3">
      <p className="text-[12.5px] text-charcoal/75">Were you told to do something? Write it down here. Whoever gave it and the Manager will see it and check it when it is done.</p>
      <div><label className={fieldLabel} htmlFor="own-task-title">What has to be done</label><input id="own-task-title" required minLength={3} maxLength={200} autoFocus value={form.title} onChange={(e) => set({ title: e.target.value })} className={`${field} w-full`} /></div>
      <div>
        <label className={fieldLabel} htmlFor="own-task-giver">Who gave you this task</label>
        <select id="own-task-giver" required value={form.givenBy} onChange={(e) => set({ givenBy: e.target.value })} className={`${field} w-full`}>
          <option value="">Choose…</option>
          {roles.map((role) => <optgroup key={role} label={role}>{givers.filter((g) => g.roleLabel === role).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</optgroup>)}
        </select>
      </div>
      <div><label className={fieldLabel} htmlFor="own-task-due">To be done by</label><input id="own-task-due" type="datetime-local" required value={form.due} onChange={(e) => set({ due: e.target.value })} className={`${field} w-full`} /></div>
      <div><label className={fieldLabel} htmlFor="own-task-who">About whom (optional)</label><input id="own-task-who" maxLength={120} value={form.who} onChange={(e) => set({ who: e.target.value })} placeholder="Patient or matter" className={`${field} w-full`} /></div>
      <div><label className={fieldLabel} htmlFor="own-task-details">Details (optional)</label><textarea id="own-task-details" rows={2} maxLength={2000} value={form.details} onChange={(e) => set({ details: e.target.value })} className={`${field} w-full`} /></div>
      <div className="flex gap-2"><Button type="submit" size="sm" disabled={busy}>{busy ? 'Adding…' : 'Add task'}</Button><Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button></div>
    </form>
  );
}

// The side list: tasks given to me, and the tasks I wrote down myself. `hideEmpty` leaves it out when there is nothing to show.
export function MyTasks({ showToast, onCount, hideEmpty = false }) {
  const [tasks, setTasks] = useState(null);
  const [givers, setGivers] = useState([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [old, setOld] = useState(false);
  const load = useCallback(async () => {
    try { const { data } = await api.get('/daily/tasks/mine', { skipCache: true }); setTasks(data.tasks); setGivers(data.givers || []); setError(''); onCount?.(data.tasks.filter(isOpen).length); }
    catch (err) { setError(messageOf(err, 'Could not load your tasks.')); }
  }, [onCount]);
  useEffect(() => { load(); const t = setInterval(load, 120000); return () => clearInterval(t); }, [load]);
  useLiveEvent('daily:changed', (payload) => { if (!payload || payload.task) load(); });
  const step = useSteps(load, showToast);
  const open = (tasks || []).filter(isOpen); const rest = (tasks || []).filter((t) => !isOpen(t));
  if (hideEmpty && !error && !(tasks || []).length && !givers.length) return null;
  return (
    <Section title={`Tasks given to you${open.length ? ` · ${open.length}` : ''}`} tone={open.length ? 'action' : undefined}>
      {error && <p role="alert" className={alertBox}>{error}</p>}
      {!tasks && !error && <p className="text-[12.5px] text-charcoal/55">Loading…</p>}
      {tasks && !open.length && !adding && <p className="text-[12.5px] text-charcoal/60">No open task. A task from the Admin, Manager or Doctor shows here.</p>}
      {open.length > 0 && <ul className="space-y-2">{open.map((t) => <TaskCard key={t.id} task={t} onStep={step} />)}</ul>}
      {givers.length > 0 && (adding
        ? <div className="mt-2.5"><AddOwnTask givers={givers} showToast={showToast} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} /></div>
        : <div className="mt-2.5"><Button variant="outline" size="sm" onClick={() => setAdding(true)}><Plus size={14} />Add a task you were given</Button></div>)}
      {rest.length > 0 && <button type="button" aria-expanded={old} onClick={() => setOld((v) => !v)} className="mt-2.5 text-[12.5px] font-semibold text-sage hover:underline">{old ? 'Hide' : 'Show'} finished tasks ({rest.length})</button>}
      {old && <ul className="mt-2 space-y-2">{rest.map((t) => <TaskCard key={t.id} task={t} onStep={step} />)}</ul>}
    </Section>
  );
}

function GiveTask({ people, onGiven, onClose, showToast }) {
  const [form, setForm] = useState({ title: '', who: '', details: '', urgent: false, due: firstDue(), assignees: [] });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const roles = [...new Set(people.map((p) => p.roleLabel))];
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const { due, ...rest } = form; const { data } = await api.post('/daily/tasks', { ...rest, dueAt: new Date(`${due}:00+05:30`).toISOString() }); showToast(data.message); onGiven(); }
    catch (err) { showToast(messageOf(err, 'Could not give the task. Try again.'), 'error'); setBusy(false); }
  };
  return (
    <Section title="Give a task">
      <form onSubmit={save} className="space-y-3">
        <div><label className={fieldLabel} htmlFor="task-title">What has to be done</label><input id="task-title" required minLength={3} maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="For example: Call the parents of Rahul again about sleep" className={`${field} w-full`} /></div>
        <fieldset>
          <legend className={fieldLabel}>Who has to do it</legend>
          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            {roles.map((role) => (
              <div key={role}><p className="text-[11.5px] font-semibold text-charcoal/55">{role}</p>
                {people.filter((p) => p.roleLabel === role).map((p) => <label key={p.id} className="flex items-center gap-2 py-0.5 text-[13px] text-charcoal"><input type="checkbox" checked={form.assignees.includes(p.id)} onChange={(e) => set({ assignees: e.target.checked ? [...form.assignees, p.id] : form.assignees.filter((x) => x !== p.id) })} className="h-4 w-4 accent-[#657B6C]" />{p.name}</label>)}
              </div>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={fieldLabel} htmlFor="task-due">Deadline</label><input id="task-due" type="datetime-local" required value={form.due} onChange={(e) => set({ due: e.target.value })} className={field} /></div>
          <div className="min-w-[180px] flex-1"><label className={fieldLabel} htmlFor="task-who">About whom (optional)</label><input id="task-who" maxLength={120} value={form.who} onChange={(e) => set({ who: e.target.value })} placeholder="Patient or matter" className={`${field} w-full`} /></div>
          <label className="flex items-center gap-2 pb-2 text-[13px] font-semibold text-charcoal"><input type="checkbox" checked={form.urgent} onChange={(e) => set({ urgent: e.target.checked })} className="h-4 w-4 accent-[#F97316]" />Urgent</label>
        </div>
        <div><label className={fieldLabel} htmlFor="task-details">Details (optional)</label><textarea id="task-details" rows={2} maxLength={2000} value={form.details} onChange={(e) => set({ details: e.target.value })} className={`${field} w-full`} /></div>
        <div className="flex gap-2"><Button type="submit" disabled={busy || !form.assignees.length}>{busy ? 'Giving…' : form.assignees.length > 1 ? `Give to ${form.assignees.length} people` : 'Give task'}</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
      </form>
    </Section>
  );
}

const FILTERS = [['check', 'To check', (t) => t.status === 'done'], ['open', 'Open', isOpen], ['over', 'Past the deadline', (t) => t.overdue], ['closed', 'Finished', (t) => ['verified', 'cancelled'].includes(t.status)]];
export default function TasksTab({ showToast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState('');
  const [giving, setGiving] = useState(false);
  const load = useCallback(async () => {
    try { const { data: d } = await api.get('/daily/tasks', { skipCache: true }); setData(d); setError(''); }
    catch (err) { setError(messageOf(err, 'Could not load the tasks.')); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveEvent('daily:changed', (payload) => { if (!payload || payload.task) load(); });
  const step = useSteps(load, showToast);
  if (!data) return error ? <p role="alert" className={alertBox}>{error}</p> : <p className="text-[13px] text-charcoal/55">Loading the tasks…</p>;
  const tasks = data.tasks.filter((t) => !t.mine);
  const current = pick || (tasks.some((t) => t.status === 'done') ? 'check' : 'open');
  const shown = tasks.filter(FILTERS.find(([key]) => key === current)[2]);
  return (
    <div className="space-y-4">
      <MyTasks showToast={showToast} hideEmpty />
      {giving ? <GiveTask people={data.people} showToast={showToast} onClose={() => setGiving(false)} onGiven={() => { setGiving(false); setPick('open'); load(); }} />
        : <Button variant="orange" onClick={() => setGiving(true)}><Plus size={15} />Give a task</Button>}
      <div className="flex flex-wrap gap-1.5">{FILTERS.map(([key, name, test]) => <Chip key={key} on={current === key} onClick={() => setPick(key)}>{name} {tasks.filter(test).length}</Chip>)}</div>
      {shown.length === 0 ? <p className="rounded-xl border border-[#E8DFCB] bg-white px-4 py-6 text-center text-[13px] text-charcoal/60">No task here.</p>
        : <ul className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">{shown.map((t) => <TaskCard key={t.id} task={t} onStep={step} showPerson />)}</ul>}
    </div>
  );
}
