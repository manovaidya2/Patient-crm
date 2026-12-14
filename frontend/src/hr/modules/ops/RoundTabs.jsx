import { useState } from 'react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { DataTable, Field, Loading, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import { clock12, useLoad } from './opsUi.jsx';

// The tabs of Floor Rounds besides "Today": issues and rechecks, rules.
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
