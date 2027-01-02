import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, LogOut, Mail, Pencil, Plus, Power, Send, Undo2, XCircle } from 'lucide-react';
import api from '../../../api/axios.js';
import { useHrLive } from '../../useHrLive.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, formatMoney, formatStamp, todayDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import JourneyBar from '../../components/JourneyBar.jsx';
import PersonSelect from '../../components/PersonSelect.jsx';
import usePeople from '../../usePeople.js';
import { DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, Progress, Tabs, TodayTile, inputClass } from '../../components/HrUi.jsx';
import { useLoad, useSaver, useTabParam } from './policyUi.js';

const STEP_TONE = { Received: 'danger', Acknowledged: 'amber', 'In notice': 'amber', Handover: 'amber', 'Exit interview': 'purple', 'Full and final': 'orange', Closed: 'inactive' };
const FNF_LABEL = { draft: 'Draft', submitted: 'Waiting for approval', approved: 'Approved', rejected: 'Sent back' };
const addDaysTo = (day, n) => { if (!day) return ''; const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + Number(n || 0)); return d.toISOString().slice(0, 10); };
const signed = (n) => (n < 0 ? `− ${formatMoney(-n)}` : formatMoney(n));

// Start an exit case: notice from HR Settings (shorter on probation), last working day = resignation + notice.
function StartForm({ data, initialPerson, onClose, onSaved }) {
  const { people } = usePeople();
  const [form, setForm] = useState({ personId: initialPerson || '', resignationDate: todayDay(), receivedBy: 'Email', scenario: data.scenarios[0]?.title || '', reason: '', noticeDays: '', lastWorkingDay: '', notes: '' });
  const { busy, error, run } = useSaver();
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const person = people.find((p) => p.id === form.personId);
  const defaultNotice = person?.status === 'probation' ? data.notice.probation : data.notice.confirmed;
  const notice = form.noticeDays === '' ? defaultNotice : Number(form.noticeDays);
  const lwd = form.lastWorkingDay || (person?.status === 'notice' && person.exitDate) || addDaysTo(form.resignationDate, notice);
  const save = (e) => { e.preventDefault(); run(() => api.post('/hr/policy/exits', form), (body) => onSaved(body.id)); };
  return (
    <form onSubmit={save} className="space-y-4">
      <Field label="Employee" required><PersonSelect value={form.personId} onChange={(id) => setForm({ ...form, personId: id })} required placeholder="Choose the employee" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Resignation received" required><input className={inputClass} type="date" required max={todayDay()} value={form.resignationDate} onChange={set('resignationDate')} /></Field>
        <Field label="Received by"><select className={inputClass} value={form.receivedBy} onChange={set('receivedBy')}>{data.lists.receivedBy.map((x) => <option key={x}>{x}</option>)}</select></Field>
      </div>
      <Field label="Scenario" hint={data.scenarios.find((s) => s.title === form.scenario)?.when}><select className={inputClass} value={form.scenario} onChange={set('scenario')}>{data.scenarios.map((s) => <option key={s.title}>{s.title}</option>)}</select></Field>
      <Field label="Reason given"><input className={inputClass} maxLength={500} value={form.reason} onChange={set('reason')} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Notice days" hint={`Policy: ${data.notice.probation} days on probation, ${data.notice.confirmed} after confirmation`}><input className={inputClass} type="number" min={0} max={365} value={form.noticeDays} placeholder={String(defaultNotice)} onChange={set('noticeDays')} /></Field>
        <Field label="Last working day" hint={form.lastWorkingDay ? undefined : `Will be ${formatDay(lwd)}`}><input className={inputClass} type="date" value={form.lastWorkingDay} min={form.resignationDate} onChange={set('lastWorkingDay')} /></Field>
      </div>
      <Field label="Notes"><textarea className={`${inputClass} min-h-[64px]`} maxLength={2000} value={form.notes} onChange={set('notes')} /></Field>
      <Notice>Starting the case puts {person?.name || 'the person'} on notice in HR, with the last working day.</Notice>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2 border-t border-cardline pt-4">
        <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy || !form.personId}>{busy ? 'Saving...' : 'Start exit case'}</Button>
      </div>
    </form>
  );
}

function CaseList({ data, onOpen, onStart }) {
  const k = data.kpis;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <TodayTile label="Open cases" value={k.open} sub="In progress" />
        <TodayTile label="Exits last 90 days" value={k.exits90} sub="By last working day" />
        <TodayTile label="In notice now" value={k.inNotice} sub="Employees" tone={k.inNotice ? 'warn' : ''} />
        <TodayTile label="Acknowledge within 24h" value={k.toAcknowledge} sub={k.toAcknowledge ? 'Act now' : 'Nothing waiting'} tone={k.toAcknowledge ? 'bad' : 'good'} />
      </div>
      {data.noticeWithoutCase.length > 0 && (
        <Panel title="On notice without an exit case" hint="Put on notice elsewhere (for example TRP not selected). Open a case to run the checklist and the full and final.">
          <ul className="divide-y divide-[#F0E8D8]">
            {data.noticeWithoutCase.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <span className="min-w-0 flex-1 text-sm"><b>{p.name}</b> <span className="text-charcoal/55">· {p.designation}{p.exitDate ? ` · last working day ${formatDay(p.exitDate)}` : ''}</span></span>
                <Button size="sm" onClick={() => onStart(p.id)}><Plus size={13} />Open exit case</Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="flex justify-end"><Button onClick={() => onStart('')}><Plus size={14} />Start exit case</Button></div>
      <DataTable rows={data.cases} onRowClick={(c) => onOpen(c.id)} empty="No exit cases."
        columns={[
          { key: 'personName', label: 'Employee', render: (c) => <><b>{c.personName}</b><span className="block text-xs text-charcoal/50">{c.designation}</span></> },
          { key: 'resignationDate', label: 'Resigned', render: (c) => formatDay(c.resignationDate) },
          { key: 'scenario', label: 'Scenario', render: (c) => <span className="text-xs">{c.scenario}</span> },
          { key: 'lastWorkingDay', label: 'Last working day', render: (c) => formatDay(c.lastWorkingDay) },
          { key: 'notice', label: 'Notice', render: (c) => `${c.noticeDays} d${c.daysServed !== null && c.daysServed !== undefined ? ` · ${c.daysServed} served` : ''}` },
          { key: 'check', label: 'Checklist', render: (c) => `${c.checklistDone}/${c.checklistTotal}` },
          { key: 'status', label: 'Step', render: (c) => <Badge tone={STEP_TONE[c.status]}>{c.outcome === 'withdrawn' ? 'Withdrawn' : c.status}</Badge> },
          { key: 'fnf', label: 'Full and final', render: (c) => (c.fnfStatus === 'draft' ? <span className="text-charcoal/40">Draft</span> : <Badge tone={c.fnfStatus === 'approved' ? 'green' : c.fnfStatus === 'rejected' ? 'danger' : 'orange'}>{FNF_LABEL[c.fnfStatus]}</Badge>) },
        ]} />
    </div>
  );
}

const Row = ({ label, value, strong }) => (
  <div className={`flex items-center justify-between gap-3 py-1.5 text-sm ${strong ? 'border-t border-[#F0E8D8] pt-2.5 font-bold' : ''}`}><span className="text-charcoal/75">{label}</span><span className="tabular-nums text-charcoal">{value}</span></div>
);

function FnfPanel({ c, data, busy, call, onReject }) {
  const [fnf, setFnf] = useState({ payDays: c.fnf.payDays ?? '', incentive: c.fnf.incentive || '', advance: c.fnf.advance || '', other: c.fnf.other || '', note: c.fnf.note });
  const closed = c.status === 'Closed';
  const f = c.fnf.result;
  const locked = ['submitted', 'approved'].includes(c.fnf.status) || closed;
  return (
    <Panel title="Full and final settlement" hint={FNF_LABEL[c.fnf.status] + (c.fnf.decidedByName ? ` by ${c.fnf.decidedByName}` : c.fnf.submittedByName ? ` · sent by ${c.fnf.submittedByName}` : '')}>
      {!c.fnf.hasPay && <div className="mb-3"><Notice tone="warn">No salary in HR for {c.personName}. Add it on the profile so the settlement can be worked out.</Notice></div>}
      {c.fnf.status === 'rejected' && c.fnf.decisionNote && <div className="mb-3"><Notice tone="warn">Sent back: {c.fnf.decisionNote}</Notice></div>}
      <Row label={`Pending salary (${f.payDays} paid day${f.payDays === 1 ? '' : 's'} × ${formatMoney(f.daily)})`} value={formatMoney(f.pending)} />
      <Row label="Incentive due" value={formatMoney(f.incentive)} />
      <Row label={`Notice shortfall (${f.shortfallDays} day${f.shortfallDays === 1 ? '' : 's'} × ${formatMoney(f.daily)})`} value={`− ${formatMoney(f.recovery)}`} />
      <Row label="Advance balance" value={`− ${formatMoney(f.advance)}`} />
      <Row label="Other deductions (assets, damages)" value={`− ${formatMoney(f.other)}`} />
      <Row strong label="Net payable" value={<span className={f.net < 0 ? 'text-[#C2410C]' : ''}>{signed(f.net)}</span>} />
      <p className="mt-1 text-[11.5px] text-charcoal/55">Monthly gross {formatMoney(f.gross)} ÷ {f.daysInMonth} days. A minus amount means the employee owes the clinic. Confirm recovery rules with your policy and adviser.</p>
      {!locked && (
        <form className="mt-3 space-y-3 border-t border-[#F0E8D8] pt-3" onSubmit={(e) => { e.preventDefault(); call(() => api.put(`/hr/policy/exits/${c.id}/fnf`, fnf)); }}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Paid days" hint="Empty = up to the last day"><input className={inputClass} type="number" min={0} max={31} step={0.5} value={fnf.payDays} onChange={(e) => setFnf({ ...fnf, payDays: e.target.value })} /></Field>
            <Field label="Incentive ₹"><input className={inputClass} type="number" min={0} value={fnf.incentive} onChange={(e) => setFnf({ ...fnf, incentive: e.target.value })} /></Field>
            <Field label="Advance ₹" hint="Still to recover"><input className={inputClass} type="number" min={0} value={fnf.advance} onChange={(e) => setFnf({ ...fnf, advance: e.target.value })} /></Field>
            <Field label="Other ₹"><input className={inputClass} type="number" min={0} value={fnf.other} onChange={(e) => setFnf({ ...fnf, other: e.target.value })} /></Field>
          </div>
          <Field label="Note"><input className={inputClass} maxLength={500} value={fnf.note} onChange={(e) => setFnf({ ...fnf, note: e.target.value })} /></Field>
          {c.fnf.fromPayroll && (
            <p className="rounded-lg bg-offwhite-100 px-3 py-2 text-[12.5px] text-charcoal/75">
              From Attendance & Payroll ({c.fnf.fromPayroll.month}): {c.fnf.fromPayroll.payDays} paid days, incentive {formatMoney(c.fnf.fromPayroll.incentive)}, advance owed {formatMoney(c.fnf.fromPayroll.advance)}.{' '}
              <button type="button" className="font-bold text-sage hover:text-charcoal" onClick={() => setFnf({ ...fnf, payDays: String(c.fnf.fromPayroll.payDays), incentive: String(c.fnf.fromPayroll.incentive), advance: String(c.fnf.fromPayroll.advance) })}>Fill from payroll</button>
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="submit" variant="outline" disabled={busy}>Save amounts</Button>
            <Button disabled={busy} onClick={() => call(() => api.post(`/hr/policy/exits/${c.id}/fnf/submit`))}><Send size={13} />Send for approval</Button>
          </div>
        </form>
      )}
      {c.fnf.status === 'submitted' && data.canApprove && !closed && (
        <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-[#F0E8D8] pt-3">
          <Button variant="outline" disabled={busy} onClick={onReject}><XCircle size={13} />Send back</Button>
          <Button disabled={busy} onClick={() => call(() => api.post(`/hr/policy/exits/${c.id}/fnf/approve`, {}))}><CheckCircle2 size={13} />Approve</Button>
        </div>
      )}
      {c.fnf.status === 'submitted' && !data.canApprove && <p className="mt-3 text-xs text-charcoal/55">Waiting for the HR Admin or the Super Admin to approve.</p>}
      {c.fnf.status === 'approved' && data.canApprove && !closed && <div className="mt-3 flex justify-end"><Button size="sm" variant="outline" disabled={busy} onClick={() => call(() => api.post(`/hr/policy/exits/${c.id}/fnf/reopen`))}>Reopen</Button></div>}
    </Panel>
  );
}

function InterviewPanel({ c, questions, busy, call }) {
  const [form, setForm] = useState({ answers: questions.map((q) => ({ question: q, answer: c.interview.answers.find((a) => a.question === q)?.answer || '' })), recommend: c.interview.recommend ?? '' });
  return (
    <Panel title="Exit interview" hint={c.interview.at ? `Recorded by ${c.interview.byName} on ${formatStamp(c.interview.at)}` : '20 minutes, in the last week. Honest answers help the next hire stay.'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); call(() => api.put(`/hr/policy/exits/${c.id}/interview`, form)); }}>
        {form.answers.map((a, i) => (/0 to 10/.test(a.question) ? (
          <Field key={a.question} label={a.question}><input className={`${inputClass} w-28`} type="number" min={0} max={10} value={form.recommend} onChange={(e) => setForm({ ...form, recommend: e.target.value })} /></Field>
        ) : (
          <Field key={a.question} label={a.question}><textarea className={`${inputClass} min-h-[52px]`} maxLength={2000} value={a.answer} onChange={(e) => setForm({ ...form, answers: form.answers.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)) })} /></Field>
        )))}
        <div className="flex justify-end"><Button type="submit" variant="outline" disabled={busy || c.status === 'Closed'}>Save interview</Button></div>
      </form>
    </Panel>
  );
}

// One case: its step, details, checklist, full and final, exit interview and history.
function CaseView({ id, data, onChanged }) {
  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [edit, setEdit] = useState(null);
  const [dialog, setDialog] = useState(null); // close | withdraw | reject
  const [dialogText, setDialogText] = useState('');
  const [switchOff, setSwitchOff] = useState(false);
  const [version, setVersion] = useState(0);
  const { busy, error, setError, run } = useSaver();
  useEffect(() => {
    setState(null); setLoadError('');
    api.get(`/hr/policy/exits/${id}`, { skipCache: true }).then(({ data: body }) => setState(body)).catch(() => setLoadError('This case could not be loaded.'));
  }, [id]);
  if (loadError) return <Notice tone="error">{loadError}</Notice>;
  if (!state) return <Loading />;
  const c = state.case;
  const closed = c.status === 'Closed';
  const after = (body) => { setState((prev) => ({ ...prev, case: body.case })); setVersion((v) => v + 1); onChanged(); };
  const call = (request) => { setError(''); return run(request, after); };
  const scenario = data.scenarios.find((s) => s.title === c.scenario) || state.scenario;
  const at = data.lists.statuses.indexOf(c.status);

  return (
    <div className="space-y-4">
      <section className="rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg font-extrabold text-charcoal">{c.personName}</h2>
            <p className="text-xs text-charcoal/60">{[c.designation, c.department].filter(Boolean).join(' · ')} · resigned {formatDay(c.resignationDate)} ({c.receivedBy}) · {c.scenario}</p>
          </div>
          {closed ? <Badge tone="inactive">{c.outcome === 'withdrawn' ? 'Withdrawn' : 'Closed'}</Badge> : (
            <label className="flex items-center gap-2 text-xs font-semibold text-charcoal/65">Step
              <select className={`${inputClass} w-44`} value={c.status} disabled={busy} onChange={(e) => call(() => api.patch(`/hr/policy/exits/${c.id}`, { status: e.target.value }))}>
                {data.lists.statuses.filter((s) => s !== 'Closed').map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
          )}
        </div>
        <ol className="mt-3 flex flex-wrap gap-1" aria-label="Exit steps">
          {data.lists.statuses.map((s, i) => <li key={s} className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${i < at ? 'bg-[#E6F2EA] text-[#1F6B41]' : i === at ? 'bg-teal-700 text-white' : 'bg-[#F3EEE2] text-charcoal/50'}`}>{i + 1}. {s}</li>)}
        </ol>
        <div className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
          <span><span className="text-charcoal/55">Notice </span>{c.noticeDays} days</span>
          <span><span className="text-charcoal/55">Last working day </span>{formatDay(c.lastWorkingDay) || '—'}</span>
          <span><span className="text-charcoal/55">Days served </span>{c.daysServed ?? 'not entered'}</span>
          <span><span className="text-charcoal/55">Login </span>{c.hasLogin ? (c.loginActive ? 'on' : 'off') : 'none'}</span>
        </div>
        {c.reason && <p className="mt-2 text-sm text-charcoal/75"><b>Reason:</b> {c.reason}</p>}
        {error && !dialog && !edit && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
        {!closed && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => { setError(''); setEdit({ resignationDate: c.resignationDate, receivedBy: c.receivedBy, scenario: c.scenario, reason: c.reason, noticeDays: c.noticeDays, lastWorkingDay: c.lastWorkingDay, daysServed: c.daysServed ?? '', notes: c.notes }); }}><Pencil size={13} />Edit details</Button>
            {scenario?.template && <Link to={`${HR_PAGES.letters}?tab=gen&template=${scenario.template}&person=${c.personId}`}><Button size="sm" variant="outline"><Mail size={13} />Open mail</Button></Link>}
            <Button size="sm" variant="outline" onClick={() => { setError(''); setDialog('withdraw'); setDialogText(''); }}><Undo2 size={13} />Resignation withdrawn</Button>
            <Button size="sm" onClick={() => { setError(''); setDialog('close'); setSwitchOff(Boolean(c.hasLogin && c.loginActive && data.canApprove)); }} disabled={c.fnf.status !== 'approved'} title={c.fnf.status !== 'approved' ? 'The full and final must be approved first' : undefined}><LogOut size={13} />Close case</Button>
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Exit checklist" hint={`${c.checklist.filter((x) => x.done).length} of ${c.checklist.length} done`}>
          <Progress percent={c.checklist.length ? Math.round((c.checklist.filter((x) => x.done).length / c.checklist.length) * 100) : 0} />
          <ul className="mt-3 space-y-1">
            {c.checklist.map((item, index) => (
              <li key={item.item}>
                <label className={`flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-[13px] ${item.done ? 'text-charcoal/55' : 'text-charcoal'} ${closed ? '' : 'cursor-pointer hover:bg-offwhite-100'}`}>
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-teal-700" checked={item.done} disabled={closed || busy} onChange={(e) => call(() => api.patch(`/hr/policy/exits/${c.id}/checklist`, { index, done: e.target.checked }))} />
                  <span>{item.item}{item.done && item.byName && <span className="ml-1 text-[11px] text-charcoal/45">({item.byName})</span>}</span>
                </label>
              </li>
            ))}
          </ul>
        </Panel>
        <FnfPanel key={`f${version}`} c={c} data={data} busy={busy} call={call} onReject={() => { setError(''); setDialog('reject'); setDialogText(''); }} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <InterviewPanel key={`i${version}`} c={c} questions={data.lists.questions} busy={busy} call={call} />
        <div className="space-y-4">
          {scenario && (
            <Panel title={`Playbook: ${scenario.title}`} hint={scenario.when}>
              <ol className="list-decimal space-y-1 pl-5 text-[13px] text-charcoal">{scenario.steps.map((s) => <li key={s}>{s}</li>)}</ol>
            </Panel>
          )}
          <Panel title="History">
            <ol className="space-y-2.5">{c.timeline.map((t, i) => <li key={i} className="text-[13px]"><span className="block text-charcoal">{t.text}</span><span className="text-xs text-charcoal/50">{t.byName} · {formatStamp(t.at)}</span></li>)}</ol>
            {c.notes && <p className="mt-3 whitespace-pre-line border-t border-[#F0E8D8] pt-3 text-[13px] text-charcoal/75"><b>Notes:</b> {c.notes}</p>}
          </Panel>
        </div>
      </div>

      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} title={`Edit case: ${c.personName}`} className="max-w-xl">
        {edit && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => api.patch(`/hr/policy/exits/${c.id}`, edit), (body) => { after(body); setEdit(null); }); }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Resignation received"><input className={inputClass} type="date" value={edit.resignationDate} onChange={(e) => setEdit({ ...edit, resignationDate: e.target.value })} /></Field>
              <Field label="Received by"><select className={inputClass} value={edit.receivedBy} onChange={(e) => setEdit({ ...edit, receivedBy: e.target.value })}>{data.lists.receivedBy.map((x) => <option key={x}>{x}</option>)}</select></Field>
              <Field label="Notice days"><input className={inputClass} type="number" min={0} max={365} value={edit.noticeDays} onChange={(e) => setEdit({ ...edit, noticeDays: e.target.value })} /></Field>
              <Field label="Last working day"><input className={inputClass} type="date" value={edit.lastWorkingDay} onChange={(e) => setEdit({ ...edit, lastWorkingDay: e.target.value })} /></Field>
              <Field label="Days served" hint="Decides the notice shortfall"><input className={inputClass} type="number" min={0} max={400} value={edit.daysServed} onChange={(e) => setEdit({ ...edit, daysServed: e.target.value })} /></Field>
              <Field label="Scenario"><select className={inputClass} value={edit.scenario} onChange={(e) => setEdit({ ...edit, scenario: e.target.value })}>{data.scenarios.map((s) => <option key={s.title}>{s.title}</option>)}</select></Field>
            </div>
            <Field label="Reason given"><input className={inputClass} maxLength={500} value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} /></Field>
            <Field label="Notes"><textarea className={`${inputClass} min-h-[64px]`} maxLength={2000} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setEdit(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>Save</Button></div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(dialog)} onClose={() => !busy && setDialog(null)} title={dialog === 'close' ? `Close the case of ${c.personName}` : dialog === 'withdraw' ? 'Resignation withdrawn' : 'Send the full and final back'}>
        <div className="space-y-4">
          {dialog === 'close' && (
            <>
              <p className="text-sm text-charcoal/75">{c.personName} is marked Exited in HR from {formatDay(c.lastWorkingDay)}. Make sure access was removed and assets returned (checklist).</p>
              {c.hasLogin && c.loginActive && (data.canApprove ? (
                <label className="flex items-start gap-2.5 rounded-lg border border-cardline bg-offwhite-100 p-3 text-sm">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-teal-700" checked={switchOff} onChange={(e) => setSwitchOff(e.target.checked)} />
                  <span><b className="flex items-center gap-1.5"><Power size={14} />Switch the login off now</b><span className="text-charcoal/60">They can no longer sign in to their system. Their name stays on everything they did.</span></span>
                </label>
              ) : <Notice>Their login is still on. The HR Admin or the Super Admin can switch it off when closing.</Notice>)}
            </>
          )}
          {dialog === 'withdraw' && <p className="text-sm text-charcoal/75">{c.personName} keeps working: the case is closed as withdrawn and the HR status goes back.</p>}
          {dialog && dialog !== 'close' && <Field label={dialog === 'withdraw' ? 'Who approved it, and why' : 'Why is it sent back?'} required><textarea className={`${inputClass} min-h-[70px]`} maxLength={500} value={dialogText} onChange={(e) => setDialogText(e.target.value)} /></Field>}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex justify-end gap-2 border-t border-cardline pt-4">
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
            <Button disabled={busy || (dialog !== 'close' && !dialogText.trim())} onClick={() => {
              const path = dialog === 'close' ? 'close' : dialog === 'withdraw' ? 'withdraw' : 'fnf/reject';
              const body = dialog === 'close' ? { switchOffLogin: switchOff } : { note: dialogText };
              run(() => api.post(`/hr/policy/exits/${c.id}/${path}`, body), (res) => { after(res); setDialog(null); });
            }}>{busy ? 'Saving...' : dialog === 'close' ? 'Close case' : dialog === 'withdraw' ? 'Mark withdrawn' : 'Send back'}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function CaseTab({ data, caseId, setCaseId, reload }) {
  const open = data.cases.filter((c) => c.status !== 'Closed');
  const id = (caseId && data.cases.some((c) => c.id === caseId) ? caseId : '') || open[0]?.id || data.cases[0]?.id || '';
  if (!data.cases.length) return <Empty>No exit cases yet.</Empty>;
  return (
    <div className="space-y-4">
      <label className="flex max-w-md items-center gap-2 text-sm font-semibold text-charcoal">Case
        <select className={inputClass} value={id} onChange={(e) => setCaseId(e.target.value)}>
          {data.cases.map((c) => <option key={c.id} value={c.id}>{c.personName} ({c.outcome === 'withdrawn' ? 'Withdrawn' : c.status})</option>)}
        </select>
      </label>
      <CaseView key={id} id={id} data={data} onChanged={reload} />
    </div>
  );
}

function Playbook({ data, reload }) {
  const [form, setForm] = useState(null); // { scenarios, checklist }
  const { busy, error, run } = useSaver();
  const updateScenario = (i, patch) => setForm({ ...form, scenarios: form.scenarios.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  return (
    <div className="space-y-4">
      <Notice>Every way an employee can leave, with exact steps and the right mail. Example: an employee gets upset and emails "I resign with immediate effect". Follow "Sudden resignation".</Notice>
      {data.canApprove && <div className="flex justify-end"><Button variant="outline" onClick={() => setForm({ scenarios: data.scenarios.map((s) => ({ ...s, steps: s.steps.join('\n') })), checklist: data.checklist.join('\n') })}><Pencil size={14} />Edit playbook and checklist</Button></div>}
      <div className="grid gap-4 md:grid-cols-2">
        {data.scenarios.map((s) => (
          <Panel key={s.title} title={s.title} hint={s.when} action={s.template ? <Link to={`${HR_PAGES.letters}?tab=gen&template=${s.template}`}><Button size="sm"><Mail size={13} />Open mail</Button></Link> : null}>
            <ol className="list-decimal space-y-1 pl-5 text-[13px] text-charcoal">{s.steps.map((step) => <li key={step}>{step}</li>)}</ol>
          </Panel>
        ))}
      </div>
      <Modal open={Boolean(form)} onClose={() => setForm(null)} title="Edit the exit playbook" className="max-w-3xl">
        {form && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => api.put('/hr/policy/exits-library', { scenarios: form.scenarios.map((s) => ({ ...s, steps: s.steps.split('\n') })), checklist: form.checklist.split('\n') }), () => { setForm(null); reload(); }); }}>
            <Field label="Exit checklist" hint="One item per line. New cases get this list."><textarea className={`${inputClass} min-h-[160px]`} value={form.checklist} onChange={(e) => setForm({ ...form, checklist: e.target.value })} /></Field>
            {form.scenarios.map((s, i) => (
              <fieldset key={i} className="space-y-2 rounded-xl border border-cardline p-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Scenario"><input className={inputClass} value={s.title} onChange={(e) => updateScenario(i, { title: e.target.value })} /></Field>
                  <Field label="When it happens"><input className={inputClass} value={s.when} onChange={(e) => updateScenario(i, { when: e.target.value })} /></Field>
                </div>
                <Field label="Steps (one per line)"><textarea className={`${inputClass} min-h-[110px]`} value={s.steps} onChange={(e) => updateScenario(i, { steps: e.target.value })} /></Field>
              </fieldset>
            ))}
            <Button variant="outline" onClick={() => setForm({ ...form, scenarios: [...form.scenarios, { key: '', title: '', when: '', steps: '', template: '' }] })}><Plus size={14} />Add scenario</Button>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>Save playbook</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function WhyLeave({ data }) {
  const reasons = useMemo(() => {
    const map = new Map();
    data.cases.filter((c) => c.outcome !== 'withdrawn').forEach((c) => { const why = (c.reason || 'Not recorded').slice(0, 60); map.set(why, (map.get(why) || 0) + 1); });
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [data.cases]);
  const max = Math.max(1, ...reasons.map(([, n]) => n));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Reasons for leaving" hint="From the reason given or the first exit interview answer.">
        {reasons.length ? (
          <ul className="space-y-2.5">{reasons.map(([why, n]) => (
            <li key={why} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-center gap-3 text-[13px]" title={`${why}: ${n}`}><span className="truncate">{why}</span><span className="h-2 rounded-full bg-[#F1EBDD]"><span className="block h-full rounded-full bg-teal-600" style={{ width: `${(n / max) * 100}%` }} /></span><b className="w-5 text-right tabular-nums">{n}</b></li>
          ))}</ul>
        ) : <Empty>No exits recorded yet.</Empty>}
      </Panel>
      <Panel title="Exit interview questions" hint="Asked in every exit interview (Checklist and full and final tab).">
        <ol className="list-decimal space-y-1.5 pl-5 text-[13px] text-charcoal">{data.lists.questions.map((q) => <li key={q}>{q}</li>)}</ol>
      </Panel>
    </div>
  );
}

// Exit Management: cases from resignation to full and final, the scenario playbook and why people leave.
export default function Exits() {
  const { data, error, loading, reload } = useLoad('/hr/policy/exits');
  useHrLive(() => { reload(); }, ['exits', 'policy']); // live: a new resignation shows without a page refresh
  const [tab, setTab, params, setParams] = useTabParam(new URLSearchParams(window.location.search).get('exit') ? 'chk' : 'cases');
  const [start, setStart] = useState(null); // person id ('' = choose) while starting a case
  const caseId = params.get('exit') || '';
  const setCaseId = (id) => { const next = new URLSearchParams(params); next.set('tab', 'chk'); next.set('exit', id); next.delete('new'); next.delete('person'); setParams(next, { replace: true }); };
  // ?person=<id>&new=1 (from Employee 360°): open "Start exit case" for that person.
  useEffect(() => { if (params.get('new') === '1') setStart(params.get('person') || ''); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Notice tone="error">{error}</Notice>;
  if (loading) return <Loading>Loading exit cases...</Loading>;
  return (
    <div className="space-y-5">
      <JourneyBar kind="people" current="exits" />
      <PageHeader title="Exit Management" icon={LogOut}>Every exit handled the same way: acknowledge, notice, handover, exit interview, full and final, then close.</PageHeader>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'cases', label: 'Exit cases', count: data.kpis.open }, { key: 'play', label: 'Scenario playbook' }, { key: 'chk', label: 'Checklist and full and final' }, { key: 'why', label: 'Why people leave' }]} />
      {tab === 'cases' && <CaseList data={data} onOpen={setCaseId} onStart={setStart} />}
      {tab === 'play' && <Playbook data={data} reload={reload} />}
      {tab === 'chk' && <CaseTab data={data} caseId={caseId} setCaseId={setCaseId} reload={reload} />}
      {tab === 'why' && <WhyLeave data={data} />}
      <Modal open={start !== null} onClose={() => setStart(null)} title="Start an exit case" className="max-w-xl">
        {start !== null && <StartForm data={data} initialPerson={start} onClose={() => setStart(null)} onSaved={(id) => { setStart(null); reload(); setCaseId(id); }} />}
      </Modal>
    </div>
  );
}
