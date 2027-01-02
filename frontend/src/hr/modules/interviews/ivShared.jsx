import { useEffect, useMemo, useState } from 'react';
import { Copy } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { INTERVIEW_ROUNDS, formatDay, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import usePeople from '../../usePeople.js';
import { Field, Loading, Notice, inputClass } from '../../components/HrUi.jsx';
import { roundForStage } from './scoring.js';

// Pieces shared by Interviews, the conduct screen and Final Round & Offers.
export const MODES = ['In person', 'Phone', 'Video'];
export const STATUSES = ['Scheduled', 'Done', 'No-show', 'Rescheduled', 'Cancelled'];
export const SCALE = [
  { value: 1, label: 'Poor or red flag' },
  { value: 2, label: 'Below expectation' },
  { value: 3, label: 'Meets' },
  { value: 4, label: 'Good' },
  { value: 5, label: 'Excellent' },
];

const BADGE_TONE = { good: 'green', warn: 'amber', bad: 'danger' };
export const toneOfPct = (pct, rules) => (pct === null || pct === undefined ? '' : pct >= rules.ivAdvance ? 'good' : pct >= rules.ivHold ? 'warn' : 'bad');

// A score as a coloured chip: green at the Advance mark or more, amber from Hold, red below.
export function ScoreChip({ pct, rules, className = '' }) {
  const tone = rules ? toneOfPct(pct, rules) : '';
  const colours = { good: 'bg-[#E6F2EA] text-[#1F6B41]', warn: 'bg-[#FBF0DC] text-[#7C5B2E]', bad: 'bg-[#FDE2E1] text-[#9F1D1D]' }[tone] || 'bg-[#F3EEE2] text-charcoal/60';
  return <span className={`inline-flex min-w-[46px] items-center justify-center rounded-lg px-2 py-0.5 font-display text-[13px] font-bold tabular-nums ${colours} ${className}`}>{pct === null || pct === undefined ? '—' : `${pct}%`}</span>;
}
export const DecisionBadge = ({ decision }) => (decision ? <Badge tone={BADGE_TONE[decision.tone] || 'default'}>{decision.label}</Badge> : null);

// Who takes the interview: a person HR keeps (picked from the list) or any name typed.
export function InterviewerInput({ name, onChange, id = 'iv-interviewer' }) {
  const { people } = usePeople();
  const options = useMemo(() => ['Owner / Founder', ...people.map((p) => p.name)], [people]);
  return (
    <>
      <input id={id} className={inputClass} list={`${id}-list`} required maxLength={100} value={name}
        onChange={(event) => { const value = event.target.value; onChange(value, people.find((p) => p.name === value)?.id || ''); }}
        placeholder="Pick or type a name" autoComplete="off" />
      <datalist id={`${id}-list`}>{options.map((option) => <option key={option} value={option} />)}</datalist>
    </>
  );
}

// Schedule a new interview, or edit one (`interview` given).
export function ScheduleModal({ candidates = [], interview = null, preset = {}, onClose, onSaved }) {
  const editing = Boolean(interview);
  const startCandidate = candidates.find((c) => c.id === preset.candidate);
  const tomorrow = (() => { const d = new Date(`${todayDay()}T00:00:00`); d.setDate(d.getDate() + 1); return d.toLocaleDateString('en-CA'); })();
  const [form, setForm] = useState(() => (editing
    ? { round: interview.round, interviewerName: interview.interviewerName, interviewerId: interview.interviewerId, date: interview.date, time: interview.time, mode: interview.mode, status: interview.status, note: interview.note }
    : { candidate: preset.candidate || '', round: startCandidate ? roundForStage(startCandidate.stage) : 'Round 1 (HR)', interviewerName: '', interviewerId: '', date: tomorrow, time: '11:00', mode: 'In person', note: '' }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const { data } = editing ? await api.patch(`/hr/interviews/schedule/${interview.id}`, form) : await api.post('/hr/interviews/schedule', form);
      onSaved(data.interview);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  return (
    <Modal open onClose={() => !busy && onClose()} title={editing ? `Edit interview: ${interview.candidateName}` : 'Schedule interview'} className="max-w-lg">
      <form onSubmit={submit} className="space-y-4">
        {!editing && (
          <Field label="Candidate" required>
            <select className={inputClass} required value={form.candidate} onChange={(event) => { const c = candidates.find((x) => x.id === event.target.value); setForm((prev) => ({ ...prev, candidate: event.target.value, round: c ? roundForStage(c.stage) : prev.round })); }}>
              <option value="">Choose a candidate</option>
              {candidates.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.role || c.roleFamilyName} · {c.stage}</option>)}
            </select>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Round" required>
            <select className={inputClass} value={form.round} onChange={set('round')}>{INTERVIEW_ROUNDS.map((r) => <option key={r} value={r}>{r}</option>)}</select>
          </Field>
          <Field label="Interviewer" required><InterviewerInput name={form.interviewerName} onChange={(name, id) => setForm((prev) => ({ ...prev, interviewerName: name, interviewerId: id }))} /></Field>
          <Field label="Date" required><input className={inputClass} type="date" required min={editing ? undefined : todayDay()} value={form.date} onChange={set('date')} /></Field>
          <Field label="Time"><input className={inputClass} type="time" value={form.time} onChange={set('time')} /></Field>
          <Field label="Mode">
            <select className={inputClass} value={form.mode} onChange={set('mode')}>{MODES.map((m) => <option key={m} value={m}>{m}</option>)}</select>
          </Field>
          {editing && (
            <Field label="Status" hint="Done is set by saving the scorecard (Conduct).">
              <select className={inputClass} value={form.status} onChange={set('status')}>{STATUSES.filter((s) => s !== 'Done').map((s) => <option key={s} value={s}>{s}</option>)}</select>
            </Field>
          )}
        </div>
        <Field label="Note"><input className={inputClass} maxLength={500} value={form.note} onChange={set('note')} /></Field>
        {!editing && <p className="text-xs text-charcoal/55">Send the invitation from Letters &amp; Templates.</p>}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 border-t border-cardline pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Schedule'}</Button>
        </div>
      </form>
    </Modal>
  );
}

const copyText = async (text) => {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
};

// The interview report of a candidate (every round), with a Copy button.
export function ReportModal({ candidateId, rules, onClose }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    api.get(`/hr/interviews/report/${candidateId}`, { skipCache: true })
      .then(({ data }) => { if (live) setReport(data.report); })
      .catch((err) => { if (live) setError(errorText(err, 'The report could not be loaded.')); });
    return () => { live = false; };
  }, [candidateId]);
  return (
    <Modal open onClose={onClose} title={report ? `Interview report: ${report.candidate.name}` : 'Interview report'} className="max-w-2xl">
      {error && <Notice tone="error">{error}</Notice>}
      {!report && !error && <Loading />}
      {report && (
        <div className="space-y-4">
          {report.total && (
            <div className="flex flex-wrap gap-2 text-[13px]">
              <span className="rounded-lg bg-offwhite-100 px-3 py-1.5">Total <ScoreChip pct={report.total.pct} rules={rules} /></span>
              <span className="rounded-lg bg-offwhite-100 px-3 py-1.5">Common <b>{report.total.commonPct ?? '—'}{report.total.commonPct !== null ? '%' : ''}</b></span>
              <span className="rounded-lg bg-offwhite-100 px-3 py-1.5">Position <b>{report.total.rolePct ?? '—'}{report.total.rolePct !== null ? '%' : ''}</b></span>
              <span className="rounded-lg bg-offwhite-100 px-3 py-1.5">Rounds <b>{report.total.rounds}</b></span>
              <span className="rounded-lg bg-offwhite-100 px-3 py-1.5">Must-ask left <b>{report.total.mustPending.length}</b></span>
            </div>
          )}
          {report.rounds.map((round) => (
            <div key={round.id} className="rounded-xl border border-[#E8DFCB] p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-sm text-charcoal">{round.round}</b>
                <ScoreChip pct={round.pct} rules={rules} /><DecisionBadge decision={round.decision} />
                <span className="text-xs text-charcoal/55">{formatDay(round.date)} · {round.interviewerName || round.byName}</span>
              </div>
              {round.competencies.length > 0 && <p className="mt-2 text-[12.5px] text-charcoal/70">{round.competencies.map((c) => `${c.name} ${c.pct}%`).join(' · ')}</p>}
              {round.strengths.length > 0 && <p className="mt-1.5 text-[12.5px]"><b className="text-[#1F6B41]">Strengths:</b> {round.strengths.map((s) => s.competency + (s.note ? ` (${s.note})` : '')).join('; ')}</p>}
              {round.concerns.length > 0 && <p className="mt-1 text-[12.5px]"><b className="text-[#9F1D1D]">Concerns:</b> {round.concerns.map((s) => s.competency + (s.note ? ` (${s.note})` : '')).join('; ')}</p>}
              {round.notes && <p className="mt-1 text-[12.5px] text-charcoal/75">Notes: {round.notes}</p>}
            </div>
          ))}
          <div className="flex justify-end gap-2 border-t border-cardline pt-4">
            {copied && <span className="self-center text-xs text-[#1F6B41]">Copied</span>}
            <Button variant="outline" onClick={async () => setCopied(await copyText(report.text))}><Copy size={14} />Copy report</Button>
            <Button onClick={onClose}>Close</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// One saved scorecard: every question with its rating and note.
export function ScorecardModal({ id, rules, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    api.get(`/hr/interviews/scorecards/${id}`, { skipCache: true })
      .then(({ data: body }) => { if (live) setData(body); })
      .catch((err) => { if (live) setError(errorText(err, 'The scorecard could not be loaded.')); });
    return () => { live = false; };
  }, [id]);
  const card = data?.scorecard;
  return (
    <Modal open onClose={onClose} title={card ? `${card.round}: ${card.candidateName}` : 'Scorecard'} className="max-w-2xl">
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading />}
      {card && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <ScoreChip pct={card.pct} rules={rules} /><DecisionBadge decision={card.decision} />
            <span className="text-charcoal/60">Common {card.commonPct ?? '—'}{card.commonPct !== null ? '%' : ''} · Position {card.rolePct ?? '—'}{card.rolePct !== null ? '%' : ''} · {card.rated} rated</span>
          </div>
          <p className="text-xs text-charcoal/55">{formatDay(card.date)} · by {card.interviewerName || card.byName}{card.applied ? ` · moved ${card.stageBefore} → ${card.stageAfter}` : ' · decision not applied'}</p>
          <ul className="divide-y divide-[#F0E8D8] rounded-xl border border-[#E8DFCB]">
            {card.answers.map((answer) => {
              const q = data.questions[answer.qid] || {};
              return (
                <li key={answer.qid} className="flex gap-3 px-3 py-2.5">
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-display text-sm font-bold ${answer.rating <= 2 ? 'bg-[#FDE2E1] text-[#9F1D1D]' : answer.rating >= 4 ? 'bg-[#E6F2EA] text-[#1F6B41]' : 'bg-[#F3EEE2] text-charcoal'}`}>{answer.rating}</span>
                  <span className="min-w-0 text-[13px]">
                    <span className="block text-charcoal">{q.text}</span>
                    <span className="block text-xs text-charcoal/55">{q.competency}{q.mustAsk ? ' · Must ask' : ''}{answer.note ? ` · "${answer.note}"` : ''}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          {card.notes && <p className="text-[13px] text-charcoal/75">Overall notes: {card.notes}</p>}
          <div className="flex justify-end border-t border-cardline pt-4"><Button onClick={onClose}>Close</Button></div>
        </div>
      )}
    </Modal>
  );
}
