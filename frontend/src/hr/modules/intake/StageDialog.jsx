import { useState } from 'react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { INTERVIEW_ROUNDS, PIPELINE_STAGES, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Field, Notice, inputClass } from '../../components/HrUi.jsx';

const ROUNDS = ['Screening call', ...INTERVIEW_ROUNDS, 'Offer'];
// kind: reject | drop | hold | resume | reconsider
const TITLES = { reject: 'Reject', drop: 'Drop', hold: 'Put on hold', resume: 'Resume', reconsider: 'Reconsider' };
const TARGET = { reject: 'Rejected', drop: 'Dropped', hold: 'Hold', resume: 'resume' };
// The round a rejection happened in, from where the candidate is.
const roundOf = (stage) => (INTERVIEW_ROUNDS.includes(stage) ? stage : stage === 'Offer' ? 'Offer' : 'Screening call');

// Every stage change that needs a word from HR: the reason (and round) is kept on the candidate's history, and a
// candidate who leaves has their open interviews cancelled and open offers withdrawn by the server.
// preset: { round, reason } already known (e.g. rejected after Round 1: that round, "Did not clear the interview").
export default function StageDialog({ kind, candidate, meta, preset = {}, onClose, onSaved }) {
  const reasons = kind === 'reject' ? meta?.rejectReasons : kind === 'drop' ? meta?.dropReasons : kind === 'hold' ? meta?.holdReasons : [];
  const [form, setForm] = useState({ reason: (reasons || []).includes(preset.reason) ? preset.reason : '', round: ROUNDS.includes(preset.round) ? preset.round : roundOf(candidate.stage), note: '', to: 'Contacted', followUp: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const closing = ['reject', 'drop'].includes(kind);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    const to = kind === 'reconsider' ? form.to : TARGET[kind];
    try {
      const { data } = await api.post(`/hr/intake/candidates/${candidate.id}/stage`, { to, reason: form.reason, round: kind === 'reject' ? form.round : '', note: form.note, followUp: form.followUp });
      onSaved(data);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  return (
    <Modal open onClose={() => !busy && onClose()} title={`${TITLES[kind]}: ${candidate.name}`}>
      <form onSubmit={save} className="space-y-4">
        {closing && <Notice>Their scheduled interviews are cancelled and any open offer is withdrawn. You can reconsider them later; nothing is deleted.</Notice>}
        {kind === 'resume' && <p className="text-sm text-charcoal/75">{candidate.name} goes back to <b>{candidate.holdFrom || 'Contacted'}</b>, where they were before the hold.</p>}
        {kind === 'reconsider' && (
          <Field label="Back to stage" required hint={`Was ${candidate.stage}${candidate.closedReason ? `: ${candidate.closedReason}` : ''}.`}>
            <select className={inputClass} value={form.to} onChange={set('to')}>{PIPELINE_STAGES.filter((s) => !['Joined (TRP)'].includes(s)).map((s) => <option key={s}>{s}</option>)}</select>
          </Field>
        )}
        {reasons?.length > 0 && (
          <Field label="Reason" required>
            <select className={inputClass} required value={form.reason} onChange={set('reason')}><option value="">Choose the reason</option>{reasons.map((r) => <option key={r}>{r}</option>)}</select>
          </Field>
        )}
        {kind === 'reject' && (
          <Field label="At which round">
            <select className={inputClass} value={form.round} onChange={set('round')}>{ROUNDS.map((r) => <option key={r}>{r}</option>)}</select>
          </Field>
        )}
        {kind === 'hold' && <Field label="Follow up on" hint="When to look at this candidate again."><input type="date" className={inputClass} min={todayDay()} value={form.followUp} onChange={set('followUp')} /></Field>}
        <Field label="Note" required={form.reason === 'Other'} hint={closing ? 'Shown on their history. Write what a colleague should know.' : undefined}>
          <textarea className={`${inputClass} min-h-[64px]`} maxLength={500} required={form.reason === 'Other'} value={form.note} onChange={set('note')} />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 border-t border-cardline pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant={closing ? 'danger' : 'primary'} disabled={busy}>{busy ? 'Saving...' : TITLES[kind]}</Button>
        </div>
      </form>
    </Modal>
  );
}

// Never hire this person (HR Admin / Super Admin).
export function DoNotHireDialog({ candidate, onClose, onSaved }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const on = !candidate.doNotHire;
  const save = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try { const { data } = await api.post(`/hr/intake/candidates/${candidate.id}/do-not-hire`, { on, reason }); onSaved(data); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={() => !busy && onClose()} title={on ? `Do not hire: ${candidate.name}` : `Remove "do not hire": ${candidate.name}`}>
      <form onSubmit={save} className="space-y-4">
        <p className="text-sm text-charcoal/75">{on ? 'A new application with the same phone number will warn HR, and only the HR Admin or the Super Admin can move this person ahead.' : 'This person can be taken forward like anyone else again.'}</p>
        {on && <Field label="Why" required><input className={inputClass} required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Fake experience letter" /></Field>}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 border-t border-cardline pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant={on ? 'danger' : 'primary'} disabled={busy}>{busy ? 'Saving...' : on ? 'Mark do not hire' : 'Remove'}</Button>
        </div>
      </form>
    </Modal>
  );
}
