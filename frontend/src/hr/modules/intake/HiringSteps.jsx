import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, CalendarClock, CalendarPlus, CheckCircle2, ClipboardList, FileText, MessageSquare, Pause, Pencil, Phone, Play, RotateCcw, Send, UserCheck, UserPlus, UserX } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { PIPELINE_STAGES, formatMoney, todayDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { Field, Loading, Notice, inputClass } from '../../components/HrUi.jsx';
import StageDialog from './StageDialog.jsx';
import { useIntakeMeta } from './intakeUi.jsx';
import { hiringStep } from './hiringSteps.js';

const ICONS = {
  call: Phone, preform: ClipboardList, schedule: CalendarPlus, start: Play, conduct: Play, reschedule: CalendarClock, noshow: UserX,
  'select-next': CheckCircle2, 'select-offer': FileText, hold: Pause, reject: Ban, drop: UserX, resume: RotateCcw, reconsider: RotateCcw, regret: FileText,
  'offer-make': FileText, 'offer-sent': Send, 'offer-accepted': CheckCircle2, 'offer-negotiating': MessageSquare, 'offer-edit': Pencil, 'offer-declined': UserX, 'offer-withdrawn': Ban,
  hire: UserPlus, 'no-join': UserX, employee: UserCheck,
};
const LOOK = {
  primary: 'border-sage bg-sage text-white shadow-sm hover:bg-[#56695D]',
  plain: 'border-cardline bg-white text-charcoal hover:border-sage/60 hover:bg-[#FBF7ED]',
  bad: 'border-[#EBC4BD] bg-white text-[#8C3B2E] hover:bg-[#FBECE9]',
  'bad-primary': 'border-[#8C3B2E] bg-[#8C3B2E] text-white shadow-sm hover:bg-[#763023]',
};
const optionClass = (look) => `inline-flex items-center gap-2 rounded-[10px] border px-3 py-2 text-left text-[13px] font-bold leading-tight outline-none transition focus-visible:ring-2 focus-visible:ring-sage/50 disabled:cursor-not-allowed disabled:opacity-50 ${LOOK[look] || LOOK.plain}`;

// ---------- the small forms behind an answer ----------
function Shell({ title, children, onClose, onSubmit, busy, error, submit, danger = false, extra }) {
  return (
    <Modal open onClose={() => !busy && onClose()} title={title} className="max-w-lg">
      <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }} className="space-y-3.5">
        {children}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-cardline pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          {extra}
          <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy}>{busy ? 'Saving...' : submit}</Button>
        </div>
      </form>
    </Modal>
  );
}
const useSave = (onDone) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (request, message) => {
    setBusy(true); setError('');
    try { await request(); onDone(message); } catch (err) { setError(errorText(err)); setBusy(false); }
  };
  return { busy, error, save };
};

// Make the offer: role, pay and joining date. "Offer sent" marks it sent in the same step.
function OfferMake({ candidate, onClose, onDone }) {
  const [form, setForm] = useState({ role: candidate.role || candidate.roleFamilyName || '', ctc: candidate.expectedSalary || '', joiningDate: '', notes: '' });
  const { busy, error, save } = useSave(onDone);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const send = (status) => save(() => api.post('/hr/interviews/offers', { candidate: candidate.id, ...form, status, offerDate: todayDay() }), status === 'Sent' ? `Offer sent to ${candidate.name}. Record the answer when they reply.` : `Offer saved for ${candidate.name}. Send it, then mark it sent.`);
  return (
    <Shell title={`Make the offer: ${candidate.name}`} onClose={onClose} onSubmit={() => send('Sent')} busy={busy} error={error} submit="Offer sent to the candidate"
      extra={<Button variant="outline" disabled={busy} onClick={(event) => { if (event.currentTarget.form.reportValidity()) send('Draft'); }}>Save, send later</Button>}>
      <p className="text-[13px] text-charcoal/65">{candidate.expectedSalary ? `${candidate.name} expects ${formatMoney(candidate.expectedSalary)} a month.` : 'The expected salary is not noted.'} They move to the Offer stage.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Role" required><input className={inputClass} required maxLength={80} value={form.role} onChange={set('role')} /></Field>
        <Field label="CTC ₹ per month" required><input className={inputClass} type="number" min={1} required value={form.ctc} onChange={set('ctc')} /></Field>
        <Field label="Joining date" hint="Can be set later, when they accept." className="sm:col-span-2"><input className={inputClass} type="date" min={todayDay()} value={form.joiningDate} onChange={set('joiningDate')} /></Field>
      </div>
      <Field label="Notes"><textarea className={`${inputClass} min-h-[56px]`} maxLength={1000} value={form.notes} onChange={set('notes')} /></Field>
    </Shell>
  );
}

// One answer about an existing offer. kind: sent | accepted | negotiating | declined | withdrawn | nojoin | edit
const OFFER_STEP = {
  sent: { title: 'Offer sent', submit: 'Offer sent', text: 'The offer letter went to the candidate. Next you record the answer.' },
  accepted: { title: 'Candidate accepted', submit: 'Accepted', text: 'Confirm the joining date. On that day you create the employee.' },
  negotiating: { title: 'Asked for changes', submit: 'Save', text: 'Write what the candidate asked for. The offer stays open.' },
  declined: { title: 'Candidate declined', submit: 'Candidate declined', danger: true, text: 'The candidate leaves hiring as "backed out" (declined the offer). Their history keeps the reason.' },
  withdrawn: { title: 'Withdraw the offer', submit: 'Withdraw the offer', danger: true, text: 'We are taking the offer back. The candidate is marked rejected by us. Their history keeps the reason.' },
  nojoin: { title: 'Did not join', submit: 'Did not join', danger: true, text: 'Accepted but did not come on the joining day. The candidate leaves hiring as "did not join".' },
  edit: { title: 'Change the offer', submit: 'Save the offer', text: '' },
};
function OfferAnswer({ kind, candidate, offer, onClose, onDone }) {
  const step = OFFER_STEP[kind];
  const [form, setForm] = useState({ role: offer.role || '', ctc: offer.ctc || '', joiningDate: offer.joiningDate || '', offerDate: kind === 'sent' ? todayDay() : offer.offerDate || todayDay(), reason: '', notes: offer.notes || '' });
  const { busy, error, save } = useSave(onDone);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const body = {
    sent: { status: 'Sent', offerDate: form.offerDate },
    accepted: { status: 'Accepted', joiningDate: form.joiningDate },
    negotiating: { status: 'Negotiating', notes: [offer.notes, form.reason && `Asked: ${form.reason}`].filter(Boolean).join('\n').slice(0, 1000) },
    declined: { status: 'Declined', statusReason: form.reason },
    withdrawn: { status: 'Withdrawn', statusReason: form.reason },
    nojoin: { status: 'Declined', didNotJoin: true, statusReason: form.reason },
    edit: { role: form.role, ctc: form.ctc, joiningDate: form.joiningDate, notes: form.notes },
  }[kind];
  const message = {
    sent: `Offer marked sent. Record ${candidate.name}'s answer when they reply.`, accepted: `${candidate.name} accepted. Create the employee on the joining day.`,
    negotiating: 'Saved. The offer is in negotiation.', declined: `${candidate.name} declined the offer.`, withdrawn: 'Offer withdrawn.', nojoin: `${candidate.name} did not join.`, edit: 'Offer saved.',
  }[kind];
  return (
    <Shell title={`${step.title}: ${candidate.name}`} onClose={onClose} onSubmit={() => save(() => api.patch(`/hr/interviews/offers/${offer.id}`, body), message)} busy={busy} error={error} submit={step.submit} danger={step.danger}>
      <p className="rounded-lg bg-offwhite-100 px-3 py-2 text-[13px] text-charcoal/75">Offer: <b>{offer.role}</b> · {formatMoney(offer.ctc)} a month{offer.joiningDate ? ` · joining ${offer.joiningDate}` : ''}</p>
      {step.text && <p className="text-[13px] text-charcoal/70">{step.text}</p>}
      {kind === 'sent' && <Field label="Sent on" required><input className={inputClass} type="date" required max={todayDay()} value={form.offerDate} onChange={set('offerDate')} /></Field>}
      {kind === 'accepted' && <Field label="Joining date" required><input className={inputClass} type="date" required value={form.joiningDate} onChange={set('joiningDate')} /></Field>}
      {kind === 'negotiating' && <Field label="What did they ask for" required><textarea className={`${inputClass} min-h-[64px]`} required maxLength={300} value={form.reason} onChange={set('reason')} placeholder="e.g. Wants ₹2,000 more, or a later joining date" /></Field>}
      {['declined', 'withdrawn', 'nojoin'].includes(kind) && <Field label="Reason" required hint="Kept on the candidate's history."><input className={inputClass} required maxLength={200} value={form.reason} onChange={set('reason')} placeholder={kind === 'withdrawn' ? 'e.g. Position filled' : 'e.g. Took another job'} /></Field>}
      {kind === 'edit' && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Role" required><input className={inputClass} required maxLength={80} value={form.role} onChange={set('role')} /></Field>
            <Field label="CTC ₹ per month" required><input className={inputClass} type="number" min={1} required value={form.ctc} onChange={set('ctc')} /></Field>
            <Field label="Joining date" className="sm:col-span-2"><input className={inputClass} type="date" value={form.joiningDate} onChange={set('joiningDate')} /></Field>
          </div>
          <Field label="Notes"><textarea className={`${inputClass} min-h-[56px]`} maxLength={1000} value={form.notes} onChange={set('notes')} /></Field>
        </>
      )}
    </Shell>
  );
}

// A planned interview: a new date / time, or "did not turn up".
function InterviewChange({ kind, candidate, interview, onClose, onDone }) {
  const [form, setForm] = useState({ date: interview.date || todayDay(), time: interview.time || '' });
  const { busy, error, save } = useSave(onDone);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const noShow = kind === 'noshow';
  const submit = () => save(() => api.patch(`/hr/interviews/schedule/${interview.id}`, noShow ? { status: 'No-show' } : { date: form.date, time: form.time }), noShow ? `${candidate.name} did not turn up for ${interview.round}.` : `${interview.round} moved to ${form.date}${form.time ? ` at ${form.time}` : ''}.`);
  return (
    <Shell title={`${noShow ? 'Did not turn up' : 'Change the date or time'}: ${interview.round}`} onClose={onClose} onSubmit={submit} busy={busy} error={error} submit={noShow ? 'Did not turn up' : 'Save'} danger={noShow}>
      {noShow
        ? <p className="text-[13px] leading-relaxed text-charcoal/75">{candidate.name} did not come for {interview.round}. The first time, a follow-up call is set for tomorrow. The second time, the candidate is closed as "did not turn up".</p>
        : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Date" required><input className={inputClass} type="date" required min={todayDay()} value={form.date} onChange={set('date')} /></Field>
            <Field label="Time"><input className={inputClass} type="time" value={form.time} onChange={set('time')} /></Field>
          </div>
        )}
    </Shell>
  );
}

// ---------- the step box ----------
// One box: what to do next with this candidate, and the few answers that fit. Used on the candidate's page, after an
// interview is saved and on the Offers page.
//   hiring: what GET /hr/interviews/candidate/:id gives. onChanged(message): something was saved (the host reloads).
//   onAction(kind): the host's own forms ('call', 'preform'). onHire(offerId): open "create employee" in place.
export default function HiringSteps({ candidate, hiring, today = '', meta, onChanged, onAction, onHire, bar = true }) {
  const [dialog, setDialog] = useState(null); // { kind, option }
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const c = candidate;
  const step = hiringStep({ candidate: c, interviews: hiring?.interviews, scorecards: hiring?.scorecards, offers: hiring?.offers, nextRound: hiring?.nextRound, today });
  const at = PIPELINE_STAGES.indexOf(c.stage);
  const done = (message) => { setDialog(null); setBusy(''); setError(''); onChanged?.(message); };

  const linkOf = (option) => ({
    schedule: `${HR_PAGES.interviews}?tab=schedule&candidate=${c.id}`,
    start: `${HR_PAGES.interviews}?tab=start&candidate=${c.id}`,
    conduct: `${HR_PAGES.interviews}/${option.id}/conduct`,
    regret: `${HR_PAGES.letters}?tab=gen&template=regret-after-interview&candidate=${c.id}`,
    employee: `${HR_PAGES.employees}/${c.employeePersonId}`,
    hire: onHire ? '' : `${HR_PAGES.offers}?candidate=${c.id}&hire=1`,
    call: onAction ? '' : `${HR_PAGES.candidates}/${c.id}`,
    preform: onAction ? '' : `${HR_PAGES.candidates}/${c.id}`,
  }[option.key] || '');
  const choose = async (option) => {
    setError('');
    if (option.key === 'call' || option.key === 'preform') { onAction?.(option.key); return; }
    if (option.key === 'hire') { onHire?.(step.offer.id); return; }
    if (option.key === 'select-next') {
      setBusy(option.key);
      try { await api.post(`/hr/intake/candidates/${c.id}/stage`, { to: option.to, note: `Selected after ${step.scorecard?.round || 'the interview'}` }); done(`${c.name} is selected for ${option.to}. Schedule it next.`); } catch (err) { setError(errorText(err)); setBusy(''); }
      return;
    }
    setDialog({ kind: option.key, option });
  };

  const go = step.options.filter((o) => !o.look.startsWith('bad'));
  const stop = step.options.filter((o) => o.look.startsWith('bad'));
  const render = (option) => {
    const Icon = ICONS[option.key] || CheckCircle2;
    const to = linkOf(option);
    const inner = <><Icon size={15} aria-hidden="true" className="shrink-0" />{busy === option.key ? 'Saving...' : option.label}</>;
    return to
      ? <Link key={option.key} to={to} className={optionClass(option.look)}>{inner}</Link>
      : <button key={option.key} type="button" disabled={Boolean(busy)} onClick={() => choose(option)} className={optionClass(option.look)}>{inner}</button>;
  };
  const stageKind = { reject: 'reject', drop: 'drop', hold: 'hold', resume: 'resume', reconsider: 'reconsider' }[dialog?.kind];
  const offerKind = { 'offer-sent': 'sent', 'offer-accepted': 'accepted', 'offer-negotiating': 'negotiating', 'offer-declined': 'declined', 'offer-withdrawn': 'withdrawn', 'no-join': 'nojoin', 'offer-edit': 'edit' }[dialog?.kind];

  return (
    <section className="rounded-[14px] border border-[#D9B66F] bg-[#FBF3E2] p-4 sm:p-5" aria-label="Next step">
      <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#7C5B2E]">Next step</p>
      <h2 className="mt-0.5 font-display text-[17px] font-bold leading-snug text-charcoal">{step.title}</h2>
      {step.hint && <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-charcoal/70">{step.hint}</p>}
      {go.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{go.map(render)}</div>}
      {stop.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[12px] font-semibold text-[#7C5B2E]">{go.length ? 'Or, if it stops here:' : 'Close it:'}</span>
          {stop.map(render)}
        </div>
      )}
      {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
      {bar && (
        <>
          {/* Where the candidate is on the pipeline: one segment per stage, filled up to now. */}
          <ol className="mt-4 flex max-w-xl gap-1" aria-label="Hiring stages">
            {PIPELINE_STAGES.map((stage, index) => (
              <li key={stage} title={stage} aria-current={index === at ? 'step' : undefined} className={`h-1.5 flex-1 rounded-full ${at === -1 ? 'bg-white' : index < at ? 'bg-teal-600' : index === at ? 'bg-[#D9A441]' : 'bg-white'}`}><span className="sr-only">{stage}</span></li>
            ))}
          </ol>
          <p className="mt-1 text-[11.5px] text-[#7C5B2E]">{at === -1 ? `Off the pipeline: ${c.stage}` : `Stage ${at + 1} of ${PIPELINE_STAGES.length}: ${c.stage}${at < PIPELINE_STAGES.length - 1 ? ` · next ${PIPELINE_STAGES[at + 1]}` : ''}`}</p>
        </>
      )}

      {stageKind && <StageDialog kind={stageKind} candidate={c} meta={meta} preset={{ round: dialog.option.round, reason: dialog.option.reason }} onClose={() => setDialog(null)}
        onSaved={(body) => done(`${c.name}: now ${body.candidate.stage}${body.candidate.closedReason ? ` (${body.candidate.closedReason})` : ''}.${body.closed?.length ? ` ${body.closed.join(', ')}.` : ''}`)} />}
      {(dialog?.kind === 'offer-make' || dialog?.kind === 'select-offer') && <OfferMake candidate={c} onClose={() => setDialog(null)} onDone={done} />}
      {offerKind && step.offer && <OfferAnswer kind={offerKind} candidate={c} offer={step.offer} onClose={() => setDialog(null)} onDone={done} />}
      {['reschedule', 'noshow'].includes(dialog?.kind) && step.interview && <InterviewChange kind={dialog.kind} candidate={c} interview={step.interview} onClose={() => setDialog(null)} onDone={done} />}
    </section>
  );
}

// The same box for a candidate known only by id (after an interview, on the Offers page): it loads the candidate
// and reloads after every answer.
export function CandidateSteps({ id, onChanged, onHire, bar = false }) {
  const meta = useIntakeMeta();
  const [state, setState] = useState(null); // { candidate, today, hiring }
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const load = useCallback(() => Promise.all([api.get(`/hr/intake/candidates/${id}`, { skipCache: true }), api.get(`/hr/interviews/candidate/${id}`, { skipCache: true })])
    .then(([person, hiring]) => { setState({ candidate: person.data.candidate, today: person.data.today, hiring: hiring.data }); setError(''); })
    .catch((err) => setError(errorText(err, 'The next step could not be loaded.'))), [id]);
  useEffect(() => { setState(null); setNotice(''); load(); }, [load]);
  if (error && !state) return <Notice tone="error">{error}</Notice>;
  if (!state) return <Loading>Loading the next step...</Loading>;
  return (
    <div className="space-y-3">
      {notice && <Notice tone="good">{notice}</Notice>}
      <HiringSteps candidate={state.candidate} hiring={state.hiring} today={state.today} meta={meta} bar={bar} onHire={onHire}
        onChanged={(message) => { setNotice(message || ''); load(); onChanged?.(message); }} />
    </div>
  );
}
