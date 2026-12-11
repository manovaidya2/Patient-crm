import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, CalendarPlus, ClipboardList, Download, FileText, History, Pause, Pencil, Phone, Play, RotateCcw, ShieldAlert, Upload, UserCheck, UserX } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { CANDIDATE_STAGES, PIPELINE_STAGES, formatDay, formatMoney, formatStamp } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { Detail, Empty, Loading, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import { CallForm, CandidateForm, FollowUpPill, PreFormModal, StagePill, useIntakeMeta } from './intakeUi.jsx';
import StageDialog, { DoNotHireDialog } from './StageDialog.jsx';
import { useAuth } from '../../../context/AuthContext.jsx';
import { isHrAdminUser } from '../../constants.js';

const INTERVIEW_STAGES = ['Round 1 (HR)', 'Round 2 (Role)', 'Final round'];
const pct = (value) => (value === null || value === undefined || value === '' ? '—' : `${Math.round(Number(value))}%`);
// A scorecard's decision may come as text or as [label, tone].
const recText = (rec) => (Array.isArray(rec) ? rec[0] : typeof rec === 'object' && rec ? rec.label || rec.text || '' : rec || '');
const recTone = (rec) => {
  const text = recText(rec).toLowerCase();
  return text.startsWith('advance') ? 'green' : text.startsWith('reject') ? 'danger' : text ? 'amber' : 'default';
};
const interviewWhen = (iv) => [formatDay(iv.date || iv.day || ''), iv.time || ''].filter(Boolean).join(' at ');

// What to do next with this candidate (the sample's "Next step" box), from their stage, interviews and offer.
function nextStep(c, hiring) {
  const interviews = hiring?.interviews || [];
  const offers = hiring?.offers || [];
  const scheduled = interviews.filter((iv) => String(iv.status || '').toLowerCase() === 'scheduled').sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  const offer = offers[offers.length - 1] || offers[0];
  const link = (to, label, icon, primary = false) => ({ to, label, icon, primary });
  const action = (kind, label, icon, primary = false) => ({ kind, label, icon, primary });
  const schedule = link(`${HR_PAGES.interviews}?tab=schedule&candidate=${c.id}`, 'Schedule interview', CalendarPlus, true);
  if (['New', 'Contacted', 'Interested'].includes(c.stage)) {
    return c.preForm.length
      ? { text: 'Schedule Round 1 (HR)', actions: [schedule, action('call', 'Log a call', Phone)] }
      : { text: 'Call and fill the pre-interview form', actions: [action('call', 'Log a call', Phone, true), action('preform', 'Pre-interview form', ClipboardList)] };
  }
  if (c.stage === 'Pre-form done') return { text: 'Schedule Round 1 (HR)', actions: [schedule, action('call', 'Log a call', Phone)] };
  if (INTERVIEW_STAGES.includes(c.stage)) {
    if (scheduled) {
      const late = scheduled.date && scheduled.date < hiring.today;
      return { text: `${scheduled.round || c.stage} on ${interviewWhen(scheduled)}${late ? ' (not marked yet)' : ''}`, actions: [link(`${HR_PAGES.interviews}/${scheduled.id}/conduct`, 'Conduct and score', Play, true)] };
    }
    return { text: `Schedule ${c.stage}`, actions: [schedule, link(`${HR_PAGES.interviews}?tab=start&candidate=${c.id}`, 'Start interview now', Play)] };
  }
  const offersLink = (label, primary = true) => link(`${HR_PAGES.offers}?candidate=${c.id}`, label, FileText, primary);
  if (c.stage === 'Offer') {
    if (!offer) return { text: 'Create the offer', actions: [link(`${HR_PAGES.offers}?candidate=${c.id}&new=1`, 'Create offer', FileText, true)] };
    if (offer.status === 'Draft') return { text: 'Send the offer letter', actions: [offersLink('Open the offer')] };
    if (['Sent', 'Negotiating'].includes(offer.status)) return { text: `Waiting for the answer (offer ${offer.status.toLowerCase()})`, actions: [offersLink('Record the answer'), action('call', 'Log a call', Phone)] };
    if (offer.status === 'Accepted' && !c.employee) return { text: 'Offer accepted: create the employee and start the TRP', actions: [offersLink('Create employee and start TRP')] };
    return { text: `Offer ${String(offer.status || '').toLowerCase()}`, actions: [offersLink('Open the offer', false)] };
  }
  if (c.stage === 'Joined (TRP)') {
    return c.employeePersonId
      ? { text: `Now an employee${c.employeeStatus ? ` (${c.employeeStatus === 'probation' ? 'on probation' : c.employeeStatus})` : ''}`, actions: [link(`${HR_PAGES.employees}/${c.employeePersonId}`, 'Open employee profile', UserCheck, true)] }
      : { text: 'Joined', actions: [] };
  }
  if (c.stage === 'Hold') return { text: `On hold${c.closedReason ? ` (${c.closedReason})` : ''}: resume, or close`, actions: [action('resume', 'Resume', RotateCcw, true), action('call', 'Log a call', Phone)] };
  return { text: `Closed: ${c.stage}${c.closedReason ? ` (${c.closedReason}${c.closedRound ? `, ${c.closedRound}` : ''})` : ''}`, actions: c.stage === 'Rejected' ? [action('reconsider', 'Reconsider', RotateCcw), link(`${HR_PAGES.letters}?tab=gen&template=regret-after-interview&candidate=${c.id}`, 'Regret letter', FileText)] : [action('reconsider', 'Reconsider', RotateCcw)] };
}

function NextStep({ candidate, hiring, onAction }) {
  const { text, actions } = nextStep(candidate, hiring);
  const at = PIPELINE_STAGES.indexOf(candidate.stage);
  return (
    <section className="flex flex-col gap-3 rounded-[14px] border border-[#D9B66F] bg-[#FBF3E2] p-4 lg:flex-row lg:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#7C5B2E]">Next step</p>
        <p className="font-display text-[16px] font-bold text-charcoal">{text}</p>
        {/* Where the candidate is on the pipeline: one segment per stage, filled up to now. */}
        <ol className="mt-2.5 flex max-w-xl gap-1" aria-label="Hiring stages">
          {PIPELINE_STAGES.map((stage, index) => (
            <li key={stage} title={stage} aria-current={index === at ? 'step' : undefined}
              className={`h-1.5 flex-1 rounded-full ${at === -1 ? 'bg-white' : index < at ? 'bg-teal-600' : index === at ? 'bg-[#D9A441]' : 'bg-white'}`}><span className="sr-only">{stage}</span></li>
          ))}
        </ol>
        <p className="mt-1 text-[11.5px] text-[#7C5B2E]">{at === -1 ? `Off the pipeline: ${candidate.stage}` : `Stage ${at + 1} of ${PIPELINE_STAGES.length}: ${candidate.stage}${at < PIPELINE_STAGES.length - 1 ? ` · next ${PIPELINE_STAGES[at + 1]}` : ''}`}</p>
      </div>
      {actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {actions.map(({ to, kind, label, icon: Icon, primary }) => (to
            ? <Link key={label} to={to}><Button size="sm" variant={primary ? 'primary' : 'outline'}><Icon size={13} />{label}</Button></Link>
            : <Button key={label} size="sm" variant={primary ? 'primary' : 'outline'} onClick={() => onAction(kind)}><Icon size={13} />{label}</Button>))}
        </div>
      )}
    </section>
  );
}

// One candidate (sample: candidate detail): stage, calls, the pre-interview form, resume, interviews and offers.
export default function CandidateDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const meta = useIntakeMeta();
  const { user } = useAuth();
  const [c, setC] = useState(null);
  const [today, setToday] = useState('');
  const [hiring, setHiring] = useState(null); // interviews, scorecards, score, offers (Interviews module)
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [modal, setModal] = useState(''); // edit | call | preform
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    let live = true;
    setC(null); setError(''); setHiring(null); setNotice(null);
    api.get(`/hr/intake/candidates/${id}`, { skipCache: true })
      .then(({ data }) => { if (live) { setC(data.candidate); setToday(data.today); } })
      .catch((err) => { if (live) setError(errorText(err, 'This candidate could not be loaded.')); });
    // Interviews, scorecards and offers come from the Interviews module; the page works without them.
    api.get(`/hr/interviews/candidate/${id}`, { skipCache: true })
      .then(({ data }) => { if (live) setHiring(data); })
      .catch(() => { if (live) setHiring(null); });
    return () => { live = false; };
  }, [id]);

  const saved = (body, message) => { if (body?.candidate) setC(body.candidate); setModal(''); setNotice({ tone: 'good', text: message }); };
  // Rejected / Dropped / Hold ask for the reason; other stages move straight away (and are kept on the history).
  const setStage = async (stage) => {
    if (!stage || stage === c.stage) return;
    const ask = { Rejected: 'reject', Dropped: 'drop', Hold: 'hold' }[stage];
    if (ask) { setModal(ask); return; }
    setBusy(true); setNotice(null);
    try { const { data } = await api.post(`/hr/intake/candidates/${c.id}/stage`, { to: stage }); saved(data, `Moved to ${stage}.`); } catch (err) { setNotice({ tone: 'error', text: errorText(err) }); } finally { setBusy(false); }
  };
  const stageSaved = (body) => { const closed = body.closed?.length ? ` ${body.closed.join(', ')}.` : ''; saved(body, `Now ${body.candidate.stage}${body.candidate.closedReason ? ` (${body.candidate.closedReason})` : ''}.${closed}`); };
  const upload = async (file) => {
    if (!file) return;
    setBusy(true); setNotice(null);
    try {
      const form = new FormData(); form.append('file', file);
      const { data } = await api.post(`/hr/intake/candidates/${c.id}/resume`, form);
      saved(data, 'Resume uploaded.');
    } catch (err) { setNotice({ tone: 'error', text: errorText(err, 'The resume could not be uploaded.') }); } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const download = async () => {
    try {
      const { data } = await api.get(`/hr/intake/candidates/${c.id}/resume`, { responseType: 'blob', skipCache: true });
      const url = URL.createObjectURL(data);
      const a = document.createElement('a'); a.href = url; a.download = c.resumeName || 'resume'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch { setNotice({ tone: 'error', text: 'The resume could not be downloaded.' }); }
  };

  if (error) return <Notice tone="error" action={<Link to={HR_PAGES.candidates}><Button size="sm" variant="outline">All candidates</Button></Link>}>{error}</Notice>;
  if (!c) return <Loading>Loading the candidate...</Loading>;
  const stageOptions = CANDIDATE_STAGES.filter((s) => s !== 'Joined (TRP)' || c.stage === 'Joined (TRP)');
  const interviews = hiring?.interviews || [];
  const scorecards = hiring?.scorecards || [];
  const offers = hiring?.offers || [];
  const score = hiring?.score;

  return (
    <div className="space-y-5">
      <Link to={HR_PAGES.candidates} className="inline-flex items-center gap-1.5 text-sm font-semibold text-sage hover:text-charcoal"><ArrowLeft size={15} />All candidates</Link>
      <NextStep candidate={c} hiring={hiring ? { ...hiring, today } : { today }} onAction={setModal} />
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {c.doNotHire && <Notice tone="error">DO NOT HIRE: {c.doNotHireReason}. Only the HR Admin or the Super Admin can move this person ahead.</Notice>}
      {['Rejected', 'Dropped', 'Hold'].includes(c.stage) && c.closedReason && <Notice tone="warn">{c.stage === 'Hold' ? 'On hold' : c.stage}{c.closedRound ? ` at ${c.closedRound}` : ''}: {c.closedReason}{c.closedNote ? ` · ${c.closedNote}` : ''}</Notice>}

      <section className="rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-charcoal">{c.name}</h1>
            <p className="mt-0.5 text-sm text-charcoal/65">{[c.role, c.roleFamilyName, c.source, `${c.experienceYears || 0} yrs`, c.location].filter(Boolean).join(' · ')}</p>
            {(c.requestRole || c.postLabel) && (
              <p className="mt-1 text-xs text-charcoal/55">
                {c.requestRole && <>Request: <Link className="font-semibold text-sage" to={`${HR_PAGES.manpower}?request=${c.request}`}>{c.requestRole} · {c.requestStatus}</Link></>}
                {c.requestRole && c.postLabel && ' · '}{c.postLabel && <>Came from the {c.postLabel}</>}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StagePill stage={c.stage} />
            <label className="sr-only" htmlFor="cand-stage">Move stage</label>
            <select id="cand-stage" className={`${inputClass} w-auto`} value={c.stage} disabled={busy || c.stage === 'Joined (TRP)'} onChange={(e) => setStage(e.target.value)}>
              {stageOptions.map((s) => <option key={s}>{s}</option>)}
            </select>
            <Button size="sm" variant="outline" onClick={() => setModal('edit')}><Pencil size={13} />Edit</Button>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setModal('call')}><Phone size={13} />Log a call</Button>
          <Link to={`${HR_PAGES.interviews}?tab=schedule&candidate=${c.id}`}><Button size="sm" variant="outline"><CalendarPlus size={13} />Schedule interview</Button></Link>
          <Button size="sm" variant="outline" onClick={() => setModal('preform')}><ClipboardList size={13} />Pre-interview form</Button>
          {!['Joined (TRP)', 'Rejected', 'Dropped'].includes(c.stage) && <Link to={`${HR_PAGES.offers}?candidate=${c.id}&new=1`}><Button size="sm" variant="outline"><FileText size={13} />Create offer</Button></Link>}
          {!['Joined (TRP)', 'Rejected', 'Dropped', 'Hold'].includes(c.stage) && <Button size="sm" variant="outline" onClick={() => setModal('hold')}><Pause size={13} />Hold</Button>}
          {c.stage === 'Hold' && <Button size="sm" variant="outline" onClick={() => setModal('resume')}><RotateCcw size={13} />Resume</Button>}
          {!['Joined (TRP)', 'Rejected', 'Dropped'].includes(c.stage) && <Button size="sm" variant="outline" onClick={() => setModal('drop')}><UserX size={13} />Drop</Button>}
          {!['Joined (TRP)', 'Rejected', 'Dropped'].includes(c.stage) && <Button size="sm" variant="danger" onClick={() => setModal('reject')}><Ban size={13} />Reject</Button>}
          {['Rejected', 'Dropped'].includes(c.stage) && <Button size="sm" variant="outline" onClick={() => setModal('reconsider')}><RotateCcw size={13} />Reconsider</Button>}
          {c.stage === 'Rejected' && <Link to={`${HR_PAGES.letters}?tab=gen&template=regret-after-interview&candidate=${c.id}`}><Button size="sm" variant="outline"><FileText size={13} />Regret letter</Button></Link>}
          {isHrAdminUser(user) && c.stage !== 'Joined (TRP)' && <Button size="sm" variant="ghost" onClick={() => setModal('dnh')}><ShieldAlert size={13} />{c.doNotHire ? 'Remove do not hire' : 'Do not hire'}</Button>}
        </div>
        <dl className="mt-5 grid gap-4 border-t border-[#F0E8D8] pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Phone">{c.phone && <a className="font-semibold text-sage" href={`tel:${c.phone}`}>{c.phone}</a>}</Detail>
          <Detail label="Salary: current / expected">{c.currentSalary || c.expectedSalary ? `${c.currentSalary ? formatMoney(c.currentSalary) : '—'} / ${c.expectedSalary ? formatMoney(c.expectedSalary) : '—'}` : ''}</Detail>
          <Detail label="Notice period">{`${c.noticeDays || 0} days`}</Detail>
          <Detail label="Next follow-up">{c.nextFollowUp && !['Joined (TRP)', 'Rejected', 'Dropped'].includes(c.stage) ? <FollowUpPill day={c.nextFollowUp} today={today} /> : ''}</Detail>
          <Detail label="Email">{c.email}</Detail>
          <Detail label="Recruiter">{c.recruiterName}</Detail>
          <Detail label="Added">{c.addedOn ? `${formatDay(String(c.addedOn).slice(0, 10))}${c.addedByName ? ` by ${c.addedByName}` : ''}` : ''}</Detail>
          <Detail label="Resume">
            <span className="flex flex-wrap items-center gap-2">
              {c.hasResume && <button type="button" onClick={download} className="inline-flex items-center gap-1 font-semibold text-sage hover:text-charcoal"><Download size={13} />{c.resumeName || 'Download'}</button>}
              <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 text-xs font-semibold text-charcoal/60 hover:text-charcoal"><Upload size={13} />{c.hasResume ? 'Replace' : 'Upload'}</button>
              <input ref={fileRef} type="file" accept=".pdf,.doc,.docx,image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
            </span>
          </Detail>
        </dl>
        {c.notes && <p className="mt-4 whitespace-pre-line rounded-lg bg-offwhite-100 px-3 py-2 text-sm text-charcoal/80">{c.notes}</p>}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Pre-interview form" hint={c.preFormAt ? `Saved ${formatStamp(c.preFormAt)}` : undefined} action={<Button size="sm" variant="outline" onClick={() => setModal('preform')}>{c.preForm.length ? 'Edit' : 'Fill'}</Button>}>
          {c.preForm.length ? (
            <dl className="space-y-1.5 text-sm">{c.preForm.map((a) => <div key={a.key}><dt className="inline text-charcoal/55">{a.label}: </dt><dd className="inline whitespace-pre-line text-charcoal">{a.value}</dd></div>)}</dl>
          ) : <p className="text-sm text-charcoal/55">Not filled. Ask these on the first call; the interviewer reads it before Round 1.</p>}
        </Panel>
        <Panel title="Calls and follow-ups" hint={`${c.calls.length} call${c.calls.length === 1 ? '' : 's'}`} action={<Button size="sm" onClick={() => setModal('call')}><Phone size={13} />Log a call</Button>}>
          {!c.calls.length && <p className="text-sm text-charcoal/55">No calls logged.</p>}
          <ul className="space-y-2">
            {c.calls.map((call) => (
              <li key={call.id} className="rounded-lg border border-[#F0E8D8] bg-offwhite-100/50 px-3 py-2">
                <p className="text-sm font-bold text-charcoal">{formatDay(call.date)} · {call.outcome}</p>
                {call.note && <p className="whitespace-pre-line text-sm text-charcoal/75">{call.note}</p>}
                <p className="text-xs text-charcoal/50">{[call.nextFollowUp && `Next: ${formatDay(call.nextFollowUp)}`, call.byName && `by ${call.byName}`].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      {hiring && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Interviews" hint={score && score.pct != null ? `Total score ${pct(score.pct)}${score.cPct != null || score.rPct != null ? ` (common ${pct(score.cPct)}, position ${pct(score.rPct)})` : ''}` : undefined}>
            {!interviews.length && <Empty>None scheduled.</Empty>}
            <ul className="space-y-2">
              {interviews.map((iv) => (
                <li key={iv.id} className="flex items-center gap-3 rounded-lg border border-[#F0E8D8] px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-charcoal">{iv.round}</span>
                    <span className="block text-xs text-charcoal/60">{[interviewWhen(iv), iv.interviewerName || iv.interviewer || 'interviewer not set', iv.mode, iv.status].filter(Boolean).join(' · ')}</span>
                  </span>
                  {String(iv.status || '').toLowerCase() === 'scheduled' && <Link to={`${HR_PAGES.interviews}/${iv.id}/conduct`}><Button size="sm">Conduct</Button></Link>}
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Scorecards">
            {!scorecards.length && <Empty>No scorecards yet.</Empty>}
            <ul className="space-y-2">
              {scorecards.map((s, index) => (
                <li key={s.id || index} className="rounded-lg border border-[#F0E8D8] px-3 py-2">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-charcoal">{s.round}: {pct(s.pct)} <Badge tone={recTone(s.recommendation || s.rec)}>{recText(s.recommendation || s.rec)}</Badge></p>
                  {s.notes && <p className="text-sm text-charcoal/75">{s.notes}</p>}
                  <p className="text-xs text-charcoal/50">{[s.byName && `by ${s.byName}`, (s.at || s.date) && formatDay(String(s.at || s.date).slice(0, 10))].filter(Boolean).join(' · ')}</p>
                </li>
              ))}
            </ul>
          </Panel>
          {offers.length > 0 && (
            <Panel title="Offers" className="lg:col-span-2">
              <ul className="space-y-2">
                {offers.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-[#F0E8D8] px-3 py-2 text-sm">
                    <Badge tone={o.status === 'Accepted' ? 'green' : ['Declined', 'Withdrawn'].includes(o.status) ? 'danger' : 'amber'}>{o.status}</Badge>
                    <span className="text-charcoal">{[o.role, o.ctc ? `${formatMoney(o.ctc)} a month` : '', o.joiningDate && `joining ${formatDay(o.joiningDate)}`].filter(Boolean).join(' · ')}</span>
                    <Link className="ml-auto font-semibold text-sage" to={`${HR_PAGES.offers}?candidate=${c.id}`}>Open</Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}

      {c.stageHistory?.length > 0 && (
        <Panel title="Stage history" hint="Every move, with its reason. Newest first.">
          <ol className="space-y-2.5">
            {c.stageHistory.map((h, index) => (
              <li key={`${h.at}-${index}`} className="flex gap-2.5 text-[13px]">
                <History size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-charcoal/35" />
                <span className="min-w-0">
                  <span className="block text-charcoal">{h.from === h.to ? h.reason : `${h.from} → ${h.to}`}{h.from !== h.to && h.reason ? `: ${h.reason}` : ''}{h.round ? ` (${h.round})` : ''}</span>
                  {h.note && <span className="block text-charcoal/65">{h.note}</span>}
                  <span className="block text-xs text-charcoal/50">{h.byName || 'Unknown'} · {formatStamp(h.at)}</span>
                </span>
              </li>
            ))}
          </ol>
        </Panel>
      )}

      {['reject', 'drop', 'hold', 'resume', 'reconsider'].includes(modal) && <StageDialog kind={modal} candidate={c} meta={meta} onClose={() => setModal('')} onSaved={stageSaved} />}
      {modal === 'dnh' && <DoNotHireDialog candidate={c} onClose={() => setModal('')} onSaved={(body) => saved(body, body.candidate.doNotHire ? 'Marked do not hire.' : 'Do not hire removed.')} />}
      {modal === 'edit' && meta && <CandidateForm candidate={c} meta={meta} onClose={() => setModal('')} onOpen={(other) => navigate(`${HR_PAGES.candidates}/${other}`)} onSaved={(body) => saved(body, 'Saved.')} />}
      {modal === 'call' && <CallForm candidate={c} meta={meta} onClose={() => setModal('')} onSaved={(body) => saved(body, body.stageChanged ? `Call logged. Now ${body.candidate.stage}.` : 'Call logged.')} />}
      {modal === 'preform' && meta && <PreFormModal candidate={c} meta={meta} onClose={() => setModal('')} onSaved={(body) => saved(body, 'Pre-interview form saved.')} />}
    </div>
  );
}
