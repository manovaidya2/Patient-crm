// My work today (staff): the one page of the day. Today's work and what is left from before, the log of what was done,
// extra work added by hand (with its proof), the tasks given by the Admin / Manager / Doctor, and the report.
import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Check, Clock, Minus, Plus, Send, Sun } from 'lucide-react';
import api from '../api/axios.js';
import useLiveEvent from '../api/useLiveEvent.js';
import useStaleState from '../hooks/useStaleState.js';
import Button from '../components/ui/Button.jsx';
import Modal from '../components/ui/Modal.jsx';
import Toast from '../components/ui/Toast.jsx';
import { PageHeader, Section } from '../components/ui/Layout.jsx';
import { useToast } from '../components/useToast.js';
import { useAuth } from '../context/AuthContext.jsx';
import ProofPicker from '../components/ui/ProofPicker.jsx';
import { ROLES, isAdminLike } from '../constants/roles.js';
import TodoList from './TodoList.jsx';
import { MyTasks } from './Tasks.jsx';
import { MyFlags } from './Flags.jsx';
import { CountLines, CountSheet } from './Sheet.jsx';
import { DAY_TONE, DAY_WORD, PROOF_HELP, Chip, DayNumbers, DayParts, DayPicker, MarkLine, More, Pending, Proof, StatePill, Tabs, addDays, alertBox, clockLabel, clockOf, dayLabel, field, fieldLabel, flagOf, hasProof, lateText, messageOf, noteBox, shortDay, timeOf, todayIst } from './shared.jsx';

// Work outside the CRM: what, for whom, when, how long, and the proof. The same form adds and changes.
function WorkForm({ day, isToday, entry, suggestions, onSaved, onClose, showToast }) {
  const [form, setForm] = useState({ what: entry?.what || '', who: entry?.who || '', time: entry ? clockOf(entry.at) : isToday ? clockOf() : '12:00', minutes: entry?.minutes ? String(entry.minutes) : '', note: entry?.note || '' });
  const [files, setFiles] = useState([]);
  const [kept, setKept] = useState(entry?.proof || []);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch) => { setProblem(''); setForm((f) => ({ ...f, ...patch })); };
  const submit = (e) => {
    e.preventDefault();
    if (!hasProof({ files: files.length + kept.length, note: form.note, what: form.what })) { setProblem(PROOF_HELP); return; }
    if (files.length + kept.length > 3) { setProblem('At most 3 files can be added.'); return; }
    const body = new FormData();
    Object.entries({ ...form, day, ...(entry ? { keep: JSON.stringify(kept.map((p) => p.url)) } : {}) }).forEach(([key, value]) => body.append(key, value));
    files.forEach((f) => body.append('proof', f));
    save(body);
  };
  const save = async (body) => {
    setBusy(true);
    try { const { data } = entry ? await api.patch(`/daily/my/work/${entry.id}`, body) : await api.post('/daily/my/work', body); showToast(data.message); onSaved(); }
    catch (err) { showToast(messageOf(err, 'Could not save. Try again.'), 'error'); setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="mb-4 space-y-3 rounded-xl border border-[#E8DFCB] bg-[#FBF7ED] p-3.5">
      <div>
        <label className={fieldLabel} htmlFor="work-what">What did you do?</label>
        <input id="work-what" autoFocus required minLength={3} maxLength={200} value={form.what} onChange={(e) => set({ what: e.target.value })} placeholder="For example: Collected the bank statement" className={`${field} w-full`} />
        {!entry && suggestions.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{suggestions.map((s) => <Chip key={s} on={form.what === s} onClick={() => set({ what: s })}>{s}</Chip>)}</div>}
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="min-w-[160px] flex-1"><label className={fieldLabel} htmlFor="work-who">For whom (optional)</label><input id="work-who" maxLength={120} value={form.who} onChange={(e) => set({ who: e.target.value })} placeholder="Patient, parent, courier…" className={`${field} w-full`} /></div>
        <div><label className={fieldLabel} htmlFor="work-time">At what time</label><input id="work-time" type="time" required value={form.time} onChange={(e) => set({ time: e.target.value })} className={field} /></div>
        <div><label className={fieldLabel} htmlFor="work-minutes">How many minutes</label><input id="work-minutes" type="number" inputMode="numeric" min={0} max={720} value={form.minutes} onChange={(e) => set({ minutes: e.target.value })} className={`${field} w-28`} /></div>
      </div>
      <div className="space-y-2.5 rounded-lg border border-[#E8DFCB] bg-white p-3">
        <div><p className="text-[13px] font-bold text-charcoal">Proof: any one is enough</p><p className="text-[12px] text-charcoal/65">Add a photo or PDF, <b>or</b> write the details of what you did. You do not need both.</p></div>
        {kept.length > 0 && <Proof files={kept} onRemove={(url) => setKept((list) => list.filter((p) => p.url !== url))} />}
        <ProofPicker files={files} setFiles={(next) => { setProblem(''); setFiles(next); }} />
        <p className="text-center text-[11.5px] font-bold uppercase tracking-wide text-charcoal/45">or</p>
        <div><label className={fieldLabel} htmlFor="work-note">Details (enough as proof without a photo)</label><textarea id="work-note" rows={2} maxLength={1000} value={form.note} onChange={(e) => set({ note: e.target.value })} placeholder="For example: Took the July statement from the bank counter, 14 pages" className={`${field} w-full`} /></div>
        {problem && <p role="alert" className="text-[12.5px] font-semibold text-[#9F1D1D]">{problem}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{entry ? 'Save change' : 'Add to my day'}</Button>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        {entry && <Button variant="outline" className="ml-auto" disabled={busy} onClick={() => save({ remove: true })}>Remove entry</Button>}
      </div>
    </form>
  );
}

// One checklist item set by the manager: a tick, or a number with minus and plus. It saves as soon as it changes.
function ChecklistRow({ line, mark, disabled, onSave }) {
  const [draft, setDraft] = useState(String(line.count || 0));
  useEffect(() => { setDraft(String(line.count || 0)); }, [line.count]);
  const done = line.kind === 'count' ? line.count > 0 : Boolean(line.done);
  const saveCount = (value) => { const n = Math.max(0, Math.min(9999, Math.round(Number(value)) || 0)); setDraft(String(n)); if (n !== (line.count || 0)) onSave(line, { count: n }); };
  const square = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition disabled:cursor-not-allowed disabled:opacity-50';
  return (
    <li className="flex items-center gap-3 py-2.5">
      {line.kind === 'tick' && (
        <button type="button" role="checkbox" aria-checked={done} aria-label={line.label} disabled={disabled} onClick={() => onSave(line, { done: !done })}
          className={`${square} ${done ? 'border-[#1F6B41] bg-[#1F6B41] text-white' : 'border-cardline bg-white text-transparent hover:border-sage'}`}><Check size={18} /></button>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-semibold text-charcoal">{line.label}</p>
        <p className="text-[11.5px] text-charcoal/55">{[line.hint, line.at ? `saved ${timeOf(line.at)}` : 'not entered yet'].filter(Boolean).join(' · ')}</p>
        <MarkLine mark={mark} />
      </div>
      {line.kind === 'count' && (
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" aria-label={`One less: ${line.label}`} disabled={disabled || (line.count || 0) <= 0} onClick={() => saveCount((line.count || 0) - 1)} className={`${square} border-cardline bg-white text-charcoal hover:bg-[#FBF7ED]`}><Minus size={15} /></button>
          <input type="number" inputMode="numeric" min={0} max={9999} aria-label={line.label} disabled={disabled} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => saveCount(draft)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} className={`${field} h-9 w-16 text-center font-bold tabular-nums disabled:opacity-60`} />
          <button type="button" aria-label={`One more: ${line.label}`} disabled={disabled} onClick={() => saveCount((line.count || 0) + 1)} className={`${square} border-cardline bg-white text-charcoal hover:bg-[#FBF7ED]`}><Plus size={15} /></button>
        </div>
      )}
    </li>
  );
}

// One report as the manager gets it: when it went, the day in numbers and its count sheet. `plan`: the first report
// of the day, which also names the work to do today.
function ReportView({ id, title, plan, role, onClose }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stale = false;
    api.get(`/daily/reports/${id}`, { skipCache: true }).then(({ data }) => { if (!stale) setReport(data.report); }).catch((err) => { if (!stale) setError(messageOf(err, 'Could not load this report.')); });
    return () => { stale = true; };
  }, [id]);
  return (
    <Modal open onClose={onClose} title={title} className="max-w-3xl">
      {error && <p role="alert" className={alertBox}>{error}</p>}
      {!report && !error && <p className="text-[13px] text-charcoal/55">Loading the report…</p>}
      {report && (
        <div className="space-y-3">
          <p className={noteBox}>{report.auto ? `Sent by the system by itself at ${timeOf(report.takenAt)}. It holds your work up to ${timeOf(report.asOf)}.` : `You sent it at ${timeOf(report.sentAt)}.`} The manager sees exactly this, with every entry of your log.</p>
          <DayNumbers content={report} plan={plan} />
          <CountSheet sheet={report.sheet} />
          {plan && <Section title="Work to do today"><Pending pending={report.pending} tasks={report.tasks} role={role} plan /></Section>}
        </div>
      )}
    </Modal>
  );
}

// One line of "My report": a tick when the report has gone, a clock while it has not.
function ReportStep({ sent, name, time, status, onView }) {
  return (
    <li className="flex gap-2.5">
      <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${sent ? 'bg-[#1F6B41] text-white' : 'border border-cardline bg-white text-charcoal/45'}`}>{sent ? <Check size={12} /> : <Clock size={11} />}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2"><span className="text-[13px] font-bold text-charcoal">{name}</span><span className="shrink-0 text-[12px] tabular-nums text-charcoal/60">{time}</span></span>
        <span className="block text-[12px] text-charcoal/70">{status}</span>
        {onView && <button type="button" onClick={onView} className="mt-0.5 text-[12px] font-semibold text-sage hover:underline">View this report</button>}
      </span>
    </li>
  );
}
const countOf = (report) => (report.count?.todo > 0 ? `${report.count.done} of ${report.count.todo} done (${report.count.pct}%)` : `${report.totals.done} done`);

// My report, in the side column: the reports the system sends, then the one I send.
function ReportCard({ data, onSent, showToast }) {
  const [remark, setRemark] = useState('');
  const [again, setAgain] = useState(false);
  const [sending, setSending] = useState(false);
  const [viewing, setViewing] = useState(null); // { id, title }
  const { eod, live } = data; const { report } = eod;
  const showForm = eod.canSend && (!report || report.reviewState === 'returned' || again);
  const send = async () => {
    setSending(true);
    try { const { data: d } = await api.post('/daily/my/eod', { day: data.day, remark }); showToast(d.message); setAgain(false); setRemark(''); await onSent(); }
    catch (err) { showToast(messageOf(err, 'Could not send the report. Try again.'), 'error'); }
    setSending(false);
  };
  return (
    <Section title="My report" action={<StatePill state={eod.state} />}>
      {eod.optional && !report && <p className="text-[13px] text-charcoal/75">{data.leave ? `You are marked on leave for this day${data.leave.reason ? ` (${data.leave.reason})` : ''}.` : data.ownOff ? 'This is your weekly off.' : 'The clinic is closed on this day.'} A report is not needed.{eod.canSend ? ' If you worked, you can still send one.' : ''}</p>}
      {(!eod.optional || report) && <ul className="space-y-2.5">
        {!eod.optional && data.slots.map((s) => (
          <ReportStep key={s.key} sent={Boolean(s.report)} name={s.label} time={clockLabel(s.time)}
            status={s.report ? `Sent by the system · ${countOf(s.report)}` : s.passed ? (data.isToday ? 'Being sent…' : 'Was not taken') : 'Goes by itself. You do not have to send it.'}
            onView={s.report ? () => setViewing({ id: s.report.id, title: `${s.label}, ${clockLabel(s.time)}`, plan: data.slots[0]?.key === s.key }) : undefined} />
        ))}
        <ReportStep sent={Boolean(report)} name="End-of-day report" time={eod.optional ? '' : `by ${clockLabel(eod.time)}`}
          status={report ? `You sent it at ${timeOf(report.sentAt)} · ${countOf(report)}` : eod.canSend ? 'You send this one. It is ready to send.' : data.canEdit ? `You send this one, from ${clockLabel(eod.opensAt)}.` : 'It was not sent.'}
          onView={report ? () => setViewing({ id: report.id, title: 'End-of-day report' }) : undefined} />
      </ul>}
      {viewing && <ReportView id={viewing.id} plan={Boolean(viewing.plan)} role={data.person.role} title={`${viewing.title} · ${dayLabel(data.day)}`} onClose={() => setViewing(null)} />}
      {report?.late && <p className="mt-2 text-[12.5px] font-semibold text-[#7C5B2E]">It was sent {lateText(report.lateByMinutes)}.</p>}
      {report?.reviewState === 'verified' && <p className="mt-3 text-[13px] text-charcoal">Verified by {report.reviewedByName} at {timeOf(report.reviewedAt)}{report.reviewNote ? `: “${report.reviewNote}”` : ''}. This day is closed.</p>}
      {report && report.reviewState === '' && !again && (
        <div className="mt-3">
          <p className="text-[13px] text-charcoal">It is waiting for the manager&apos;s check.</p>
          {eod.canSend && <Button variant="outline" size="sm" className="mt-2" onClick={() => { setRemark(report.remark || ''); setAgain(true); }}>Change and send again</Button>}
        </div>
      )}
      {!report && !eod.canSend && !eod.optional && <p className="mt-3 text-[13px] text-charcoal/70">{data.canEdit ? `You can send it from ${clockLabel(eod.opensAt)}.` : 'No report was sent for this day, and it can no longer be sent.'}</p>}
      {showForm && (
        <div className="mt-3 border-t border-[#F1E9D8] pt-3">
          {eod.state === 'not_sent' && <p className="mb-2 text-[12.5px] font-semibold text-[#9F1D1D]">This report was due by {clockLabel(eod.time)}. It will go as late.</p>}
          <p className="mb-1 text-[12px] font-semibold text-charcoal">What goes with the report</p>
          <div className="mb-2.5">{live.sheet?.rows.length ? <CountLines sheet={live.sheet} max={10} /> : <p className="text-[12.5px] text-charcoal/65">Nothing is counted yet for this day.</p>}</div>
          <label htmlFor="daily-remark" className={fieldLabel}>Anything the manager should know? (optional)</label>
          <textarea id="daily-remark" rows={3} maxLength={2000} value={remark} onChange={(e) => setRemark(e.target.value)} className={`${field} w-full`} />
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="orange" disabled={sending} onClick={send}><Send size={15} />{sending ? 'Sending…' : report ? 'Send report again' : 'Send end-of-day report'}</Button>
            {again && <Button variant="ghost" onClick={() => setAgain(false)}>Cancel</Button>}
          </div>
        </div>
      )}
    </Section>
  );
}

function RecentDays({ recent, day, onPick }) {
  return (
    <Section title="Last 14 days">
      <div className="grid grid-cols-7 gap-1.5">
        {recent.map((r) => (
          <button key={r.day} type="button" onClick={() => onPick(r.day)} title={`${dayLabel(r.day)}: ${DAY_WORD[r.state]}`} aria-label={`${dayLabel(r.day)}: ${DAY_WORD[r.state]}`}
            className={`flex h-9 items-center justify-center rounded-lg border border-[#E8DFCB] text-[12px] font-bold tabular-nums ${DAY_TONE[r.state] || DAY_TONE.due} ${r.day === day ? 'ring-2 ring-charcoal/70' : ''}`}>{Number(r.day.slice(8))}</button>
        ))}
      </div>
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-charcoal/60">
        {['verified', 'waiting', 'returned', 'not_sent'].map((state) => <span key={state} className="inline-flex items-center gap-1.5"><span className={`h-3 w-3 rounded border border-[#E8DFCB] ${DAY_TONE[state]}`} />{DAY_WORD[state]}</span>)}
      </p>
    </Section>
  );
}

const greeting = () => { const h = Number(clockOf().slice(0, 2)); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

export default function MyWork() {
  const { user } = useAuth();
  const { toasts, showToast, dismissToast } = useToast();
  const [tab, setTab] = useState('todo');
  const [day, setDay] = useState('');
  const [data, setData] = useStaleState(`daily-my|${day}`, null);
  const [error, setError] = useState('');
  const [waiting, setWaiting] = useState(null); // { total, today, before }
  const [taskCount, setTaskCount] = useState(0);
  const [form, setForm] = useState(''); // '' | 'new' | the id of the entry being changed
  const other = isAdminLike(user) || user?.role === ROLES.DOCTOR;
  const me = String(user?.id || user?._id || '');

  const load = useCallback(async () => {
    if (other) return;
    try { const { data: d } = await api.get('/daily/my', { params: day ? { day } : {}, skipCache: true }); setData(d); setError(''); }
    catch (err) { setError(messageOf(err, 'Could not load your day.')); }
  }, [day, other, setData]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  useLiveEvent('daily:changed', (payload) => { if (!payload?.user || payload.user === me) load(); });
  // A report the system sent by itself: said here, so the person knows it has gone.
  useLiveEvent('daily:report', (sent) => { if (sent?.label && !other) showToast(`${sent.label} (${clockLabel(sent.time)}) went to the manager by itself. See it under “My report”.`); });
  if (other) return <Navigate to="/admin/daily-reports" replace />;

  const pickDay = (d) => { setDay(d === todayIst() ? '' : d); setForm(''); setTab('log'); };
  const saveLine = async (line, body) => {
    // Shown at once; the server's answer then confirms it (or the list is read again if it was refused).
    const put = (patch) => setData((old) => (old ? { ...old, live: { ...old.live, routine: old.live.routine.map((r) => (r.item === line.item ? { ...r, ...patch } : r)) } } : old));
    put({ ...body, ...(body.count !== undefined ? { done: body.count > 0 } : { count: body.done ? 1 : 0 }), at: new Date().toISOString() });
    try { const { data: d } = await api.put(`/daily/my/entries/${line.item}`, { ...body, day: data.day }); put(d.entry); }
    catch (err) { showToast(messageOf(err, 'Could not save. Try again.'), 'error'); load(); }
  };
  const live = data?.live; const report = data?.eod.report;
  const entry = form && form !== 'new' ? live?.work.find((w) => w.id === form) : null;
  const toCorrect = (report?.marks || []).filter((m) => m.back && flagOf(m) === 'red');
  const otherReturned = (data?.recent || []).filter((r) => r.state === 'returned' && r.day !== data.day);
  const doneCount = live ? live.summary.done + live.summary.own : 0;

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Sun}
        eyebrow={dayLabel(todayIst())}
        title={`${greeting()}, ${user?.name || ''}`}
        subtitle={[waiting ? `${waiting.today} of today’s work to do, ${waiting.before} pending from before` : '', data ? `${doneCount} done ${data.isToday ? 'today' : `on ${shortDay(data.day)}`}` : ''].filter(Boolean).join(' · ') || 'Loading your day…'}
      />
      {error && <p role="alert" className={alertBox}>{error}</p>}
      {taskCount > 0 && <a href="#my-tasks" className="block rounded-xl border border-[#FDBA74] bg-[#FFF7ED] px-4 py-2.5 text-[13px] font-semibold text-[#C2410C] xl:hidden">{taskCount} {taskCount === 1 ? 'task is' : 'tasks are'} given to you. See below.</a>}
      {report?.reviewState === 'returned' && (
        <Section tone="action" title={`Your report of ${dayLabel(data.day, { weekday: undefined })} was sent back`}>
          <p className="text-[13.5px] text-charcoal"><span className="font-semibold">{report.reviewedByName}</span>, {timeOf(report.reviewedAt)}: {report.reviewNote}</p>
          {toCorrect.length > 0 && <div className="mt-2"><More items={toCorrect} first={5}>{(items) => <ul className="divide-y divide-[#F1E9D8] rounded-lg bg-[#FEF2F2] px-3 text-[12.5px]">{items.map((m) => <li key={m.key} className="py-1.5"><span className="font-bold text-charcoal">{m.label}</span>{m.note && <span className="text-[#9F1D1D]">: {m.note}</span>}</li>)}</ul>}</More></div>}
          <p className="mt-1.5 text-[12.5px] text-charcoal/65">{toCorrect.length ? 'These have a red flag in your log. ' : ''}Correct it, then send the report again.</p>
          {tab !== 'log' && <Button variant="orange" size="sm" className="mt-2.5" onClick={() => setTab('log')}>Open my log</Button>}
        </Section>
      )}

      {otherReturned.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#FDBA74] bg-[#FFF7ED] px-4 py-2.5 text-[13px] font-semibold text-[#C2410C]">
          {otherReturned.length === 1 ? 'A report of an earlier day was sent back to you.' : `${otherReturned.length} reports of earlier days were sent back to you.`}
          {otherReturned.map((r) => <Button key={r.day} variant="outline" size="sm" onClick={() => pickDay(r.day)}>Open {shortDay(r.day)}</Button>)}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Tabs label="My work" value={tab} onChange={setTab} tabs={[['todo', 'To do', waiting?.total || 0], ['log', 'Done (my log)', 0]]} />
          <div className={tab === 'todo' ? '' : 'hidden'}><TodoList role={user?.role} onCounts={setWaiting} /></div>
          {tab === 'log' && data && (
            <>
              <DayPicker day={data.day} today={data.today} min={addDays(data.today, -13)} onChange={pickDay} />
              {!data.canEdit && <p className={noteBox}>{report?.reviewState === 'verified' ? 'This day is verified, so it can no longer be changed.' : 'This day can no longer be changed.'}</p>}
              <DayNumbers content={live} />
              <CountSheet sheet={live.sheet} />
              <DayParts content={live} live={data.isToday} showPending={!data.isToday} title={data.isToday ? 'What I did today' : `What I did on ${dayLabel(data.day)}`} marks={report?.marks || []} role={user?.role}
                empty="Nothing yet. Work you save in the CRM comes here by itself." onEdit={data.canEdit ? setForm : undefined}
                extraAction={data.canEdit && !form ? <Button size="sm" onClick={() => setForm('new')}><Plus size={14} />Add extra work</Button> : null}
                extraForm={form ? <WorkForm key={form} day={data.day} isToday={data.isToday} entry={entry} suggestions={data.suggestions || []} showToast={showToast} onClose={() => setForm('')} onSaved={() => { setForm(''); load(); }} /> : null} />
              {live.routine.length > 0 && (
                <Section title={`Daily checklist · ${live.routine.filter((r) => (r.kind === 'count' ? r.count > 0 : r.done)).length} of ${live.routine.length}`}>
                  <ul className="divide-y divide-[#F1E9D8]">{live.routine.map((line) => <ChecklistRow key={line.item} line={line} mark={report?.marks.find((m) => m.key === `routine:${line.item}`)} disabled={!data.canEdit} onSave={saveLine} />)}</ul>
                </Section>
              )}
            </>
          )}
        </div>
        <aside id="my-tasks" className="space-y-4">
          <MyTasks showToast={showToast} onCount={setTaskCount} />
          <MyFlags showToast={showToast} />
          {data?.canEdit && !form && (
            <Section title={`Extra work${live.work.length ? ` · ${live.work.length}` : ''}`}>
              <p className="text-[12.5px] text-charcoal/65">Work you did outside the CRM: a bank visit, a file, a call from your own phone.</p>
              {live.work.length > 0 && <ul className="mt-2 space-y-1 text-[12.5px]">{live.work.map((w) => <li key={w.id}><span className="text-charcoal/60">{timeOf(w.at)}</span> <span className="font-semibold text-charcoal">{w.what}</span></li>)}</ul>}
              <Button variant="outline" size="sm" className="mt-2.5" onClick={() => { setTab('log'); setForm('new'); }}><Plus size={14} />Add extra work</Button>
            </Section>
          )}
          {data && <ReportCard key={data.day} data={data} showToast={showToast} onSent={load} />}
          {data && <RecentDays recent={data.recent} day={data.day} onPick={pickDay} />}
        </aside>
      </div>
      <Toast toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
