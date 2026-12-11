import { useState } from 'react';
import { Check, ShieldAlert } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import PersonSelect from '../../components/PersonSelect.jsx';
import { formatDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { DataTable, Empty, Field, Loading, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import { clock12, useLoad } from './opsUi.jsx';

// The tabs of Floor Rounds & Checks besides "Today": issues and rechecks, surprise checks, rules.
export const SLOT_STYLE = { done: 'border-[#2F7D55] bg-[#E6F2EA] text-[#1F6B41]', missed: 'border-[#E9B8AE] bg-[#FDE2E1] text-[#9F1D1D]', due: 'border-[#D9A441] bg-[#FBF0DC] text-[#7C5B2E]', later: 'border-cardline bg-white text-charcoal/55' };
const short = (day) => formatDay(day, { day: 'numeric', month: 'short' });

export const RULES = [
  ['Tell the doctor immediately', 'Patient health or safety concern, prescription or medicine mismatch, fear that medicine reached the wrong patient, serious dispute or leak of personal information. HR never makes a clinical decision.'],
  ['Operational, same hour', 'Power, water, internet or equipment failure stopping OPD, key staff absent, payment proof mismatch, a delivery stuck. Give the problem, the impact and the options.'],
  ['Fix first, report in routine', 'Cleanliness, supplies or an incomplete entry: have the owner fix it, report the result, and escalate the same day if work is affected, time runs out or it repeats.'],
  ['If the doctor is busy', "Send a short written note. In an urgent case do not wait. Keep the clinic's named backup contact available. Never give patient or staff records to an unauthorised person."],
  ['What HR does not decide', 'Fines, salary deductions, hiring or firing, absence on the basis of a missing entry, or any date or rule that has not been approved. Those stay "approval pending" until the doctor decides.'],
  ['Every entry carries', 'Date, actual time, task or ID, done, pending, problem or not applicable, number or proof, and the owner or next time. If a task is not applicable, write why. An empty entry is not "done".'],
  ['Order for every task', 'Assign, check, correct, close. One responsible person and a time before the work starts; HR checks the result; any gap gets the exact place or record ID and a recheck time; the task closes only after the recheck result is written.'],
  ['If HR is absent', "Hand the same checklist, today's appointments, important contacts and the pending list to the named backup. Write the backup's name and the handover time. When HR returns, show the unfinished work and the proof of closure."],
];

export function AnswerCheck({ ping, areas, onDone }) {
  const [form, setForm] = useState({ area: '', person: '', doing: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await api.post(`/hr/ops/pings/${ping.slot}/answer`, form); onDone('Answer recorded. The doctor may verify it.'); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={() => !busy && onDone('')} title="Doctor check: where are you now?">
      <form onSubmit={submit} className="space-y-4">
        <Notice tone="warn">Answer from where you are standing. This check closes at {clock12(ping.closesAt)}.</Notice>
        <Field label="Which area are you standing in right now?" required>
          <select className={inputClass} required value={form.area} onChange={(event) => setForm({ ...form, area: event.target.value })}><option value="">Choose the area</option>{areas.map((a) => <option key={a}>{a}</option>)}</select>
        </Field>
        <Field label="Which employee is nearest you or in front of you?" required><PersonSelect required value={form.person} onChange={(value) => setForm({ ...form, person: value })} /></Field>
        <Field label="What exactly is that person doing at this moment?" required hint="At least 15 characters."><textarea className={`${inputClass} min-h-[80px]`} required minLength={15} maxLength={500} value={form.doing} onChange={(event) => setForm({ ...form, doing: event.target.value })} /></Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => onDone('')} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Send answer'}</Button></div>
      </form>
    </Modal>
  );
}

export function IssuesTab({ canRecheck }) {
  const { data, error, reload } = useLoad('/hr/ops/rounds/issues');
  const [recheck, setRecheck] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  const repeats = [...data.repeats.areas, ...data.repeats.people];
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setFormError('');
    try { await api.post(`/hr/ops/rounds/issues/${recheck.id}/recheck`, recheck); setRecheck(null); reload(); } catch (err) { setFormError(errorText(err)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <Notice>An issue is closed only after HR rechecks it in person and writes what was seen. A verbal "done" does not close it.</Notice>
      {repeats.length > 0 && <Notice tone="warn">Repeating in the last 30 days: {repeats.map((r) => `${r.name} (${r.count})`).join(', ')}. Tell the doctor about training or backup needs. HR does not fine or cut salary.</Notice>}
      <Panel title="Open issues">
        <DataTable rows={data.open} empty="No open issues." columns={[
          { key: 'where', label: 'Where', render: (i) => <><span className="font-semibold">{i.area}</span><span className="block text-xs text-charcoal/55">{short(i.day)} {clock12(i.time)}</span></> },
          { key: 'what', label: 'What' },
          { key: 'responsibleName', label: 'Responsible' },
          { key: 'fixBy', label: 'Fix by', render: (i) => <span className="flex flex-wrap items-center gap-1.5">{clock12(i.fixBy)}{i.overdue && <Badge tone="danger">Overdue</Badge>}</span> },
          { key: 'status', label: 'Status', render: (i) => <span>{i.status}{i.rechecks > 0 && <span className="block text-xs text-charcoal/55">rechecked {i.rechecks}x</span>}</span> },
          { key: 'act', label: '', render: (i) => canRecheck && <Button size="sm" variant="outline" onClick={() => { setFormError(''); setRecheck({ id: i.id, area: i.area, note: '', result: '', newFixBy: '' }); }}>Recheck</Button> },
        ]} />
      </Panel>
      <Panel title="Closed in the last 30 days">
        <DataTable rows={data.closed} empty="None closed yet." columns={[
          { key: 'area', label: 'Where' }, { key: 'what', label: 'What' }, { key: 'responsibleName', label: 'Responsible' },
          { key: 'closed', label: 'Recheck', render: (i) => <span className="text-xs">{i.lastRecheck?.note}<span className="block text-charcoal/50">{i.lastRecheck?.byName}</span></span> },
        ]} />
      </Panel>
      <Modal open={Boolean(recheck)} onClose={() => !busy && setRecheck(null)} title={`Recheck: ${recheck?.area || ''}`}>
        {recheck && (
          <form onSubmit={save} className="space-y-4">
            <Field label="Rechecked in person at the fix time. What did you see?" required hint="At least 10 characters."><textarea className={`${inputClass} min-h-[80px]`} required minLength={10} value={recheck.note} onChange={(event) => setRecheck({ ...recheck, note: event.target.value })} /></Field>
            <Field label="Result" required><select className={inputClass} required value={recheck.result} onChange={(event) => setRecheck({ ...recheck, result: event.target.value })}><option value="">Choose</option><option value="fixed">Fixed</option><option value="not_fixed">Not fixed, new time given</option></select></Field>
            {recheck.result === 'not_fixed' && <Field label="New fix time" required><input className={inputClass} type="time" required value={recheck.newFixBy} onChange={(event) => setRecheck({ ...recheck, newFixBy: event.target.value })} /></Field>}
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setRecheck(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save recheck'}</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export function ChecksTab({ today: t, areas }) {
  const { data, error, reload } = useLoad('/hr/ops/pings');
  const [audit, setAudit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  const mark = async (id, verdict) => { setBusy(true); setFormError(''); try { await api.post(`/hr/ops/pings/${id}/verdict`, { verdict }); reload(); } catch (err) { setFormError(errorText(err)); } finally { setBusy(false); } };
  const saveAudit = async (event) => {
    event.preventDefault(); setBusy(true); setFormError('');
    try { const { data: r } = await api.post('/hr/ops/audits', audit); setAudit(null); if (r.mismatch) setFormError('MISMATCH: HR reported this area as OK shortly before.'); reload(); } catch (err) { setFormError(errorText(err)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <Notice>Four unannounced doctor checks happen every working day at random times. HR has 10 minutes to say where they are and what a nearby employee is doing. A missed check lowers the score. The doctor can also run a surprise audit at any time and the system compares it with what HR reported.</Notice>
      {formError && !audit && <Notice tone={formError.startsWith('MISMATCH') ? 'warn' : 'error'}>{formError}</Notice>}
      {t.can.audit ? (
        <Panel title="Today's check times" hint="Hidden from HR." action={<Button size="sm" onClick={() => { setFormError(''); setAudit({ area: '', person: '', finding: '', result: '' }); }}><ShieldAlert size={14} />Log a doctor surprise audit</Button>}>
          {!t.pings.length ? <p className="text-sm text-charcoal/55">No checks today (office closed).</p> : (
            <ul className="flex flex-wrap gap-2">{t.pings.map((p) => <li key={p.slot} className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${SLOT_STYLE[p.state === 'answered' ? 'done' : p.state === 'active' ? 'due' : p.state]}`}>{clock12(p.time)} · {p.state}</li>)}</ul>
          )}
        </Panel>
      ) : <p className="text-sm text-charcoal/60">Today's check times are hidden from HR.</p>}
      <Panel title="HR answers" hint="The last 30.">
        {!data.answers.length && <Empty>No answer yet.</Empty>}
        <ul className="divide-y divide-[#F0E8D8]">
          {data.answers.map((a) => (
            <li key={a.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center">
              <span className="min-w-0 flex-1 text-[13px]">
                <span className="font-semibold text-charcoal">{short(a.day)} {clock12(a.answeredAt)} · {a.area}</span>
                <span className="block text-charcoal/70">{a.personName}: {a.doing}</span>
                <span className="block text-xs text-charcoal/50">by {a.byName}</span>
              </span>
              {a.verdict === 'pending' && t.can.verdict
                ? <span className="flex gap-1.5"><Button size="sm" variant="outline" disabled={busy} onClick={() => mark(a.id, 'pass')}><Check size={13} />Correct</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => mark(a.id, 'fail')}>Wrong</Button></span>
                : <Badge tone={a.verdict === 'pass' ? 'green' : a.verdict === 'fail' ? 'danger' : 'default'}>{a.verdict === 'pass' ? 'Verified' : a.verdict === 'fail' ? 'Wrong' : 'Unchecked'}</Badge>}
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Doctor surprise audits" hint="The last 20, compared with HR's last round.">
        {!data.audits.length && <Empty>No audit yet.</Empty>}
        <ul className="space-y-2">
          {data.audits.map((a) => (
            <li key={a.id} className={`rounded-xl border-l-4 bg-offwhite-100/60 px-3 py-2 text-[13px] ${a.mismatch ? 'border-l-[#C2410C]' : a.problem ? 'border-l-[#D9A441]' : 'border-l-[#2F7D55]'}`}>
              <span className="font-semibold text-charcoal">{short(a.day)} {clock12(a.time)} · {a.area}{a.personName && ` · ${a.personName}`}</span>
              <span className="block text-charcoal/75">{a.finding}</span>
              <span className="block text-xs text-charcoal/55">HR's last round said: {a.hrSaid}{a.mismatch && <strong className="text-[#9F1D1D]"> · MISMATCH: HR reported this area as OK shortly before</strong>}</span>
            </li>
          ))}
        </ul>
      </Panel>
      <Modal open={Boolean(audit)} onClose={() => !busy && setAudit(null)} title="Doctor surprise audit">
        {audit && (
          <form onSubmit={saveAudit} className="space-y-4">
            <Field label="Area or person checked" required><select className={inputClass} required value={audit.area} onChange={(event) => setAudit({ ...audit, area: event.target.value })}><option value="">Choose</option>{[...areas, 'An employee (live question)'].map((a) => <option key={a}>{a}</option>)}</select></Field>
            <Field label="Employee (if you asked someone)"><PersonSelect value={audit.person} onChange={(value) => setAudit({ ...audit, person: value })} placeholder="No one" /></Field>
            <Field label="What did you find?" required><textarea className={`${inputClass} min-h-[80px]`} required value={audit.finding} onChange={(event) => setAudit({ ...audit, finding: event.target.value })} /></Field>
            <Field label="Result" required><select className={inputClass} required value={audit.result} onChange={(event) => setAudit({ ...audit, result: event.target.value })}><option value="">Choose</option><option value="fine">All fine</option><option value="problem">Problem found</option></select></Field>
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setAudit(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save audit'}</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}
