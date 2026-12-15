import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, FileText, Save } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import { formatClock, formatDay, formatMoney } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { Avatar, Loading, Notice, inputClass } from '../../components/HrUi.jsx';
import { DecisionBadge, ReportModal, SCALE, ScoreChip, ScorecardModal } from './ivShared.jsx';
import { scoreInterview } from './scoring.js';
import { CandidateSteps } from '../intake/HiringSteps.jsx';

const FILTERS = [['all', 'All questions'], ['must', 'Must ask'], ['new', 'Not asked yet'], ['rated', 'Rated now']];

// One question: the rating buttons with what each means, the answer guide, the next question to ask, and a note.
function QuestionCard({ q, index, answer, previous, onRate, onNote }) {
  const rating = answer?.rating || 0;
  const border = rating && rating <= 2 ? 'border-[#EBC4BD]' : rating >= 4 ? 'border-[#CFE3D5]' : 'border-[#E8DFCB]';
  const caption = (value) => (value === 1 ? q.flag || 'Poor or red flag' : value === 5 ? q.good || 'Excellent' : value === 2 ? 'Weak or partly' : value === 3 ? 'Acceptable, nothing special' : 'Good, with examples');
  const probe = rating && rating <= 2 ? q.probeLow : rating >= 4 ? q.probeHigh : '';
  return (
    <li className={`rounded-xl border bg-white p-3.5 shadow-card sm:p-4 ${border}`}>
      <div className="flex gap-3">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-950 text-[11px] font-bold text-offwhite-100">{index + 1}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[14.5px] font-semibold leading-snug text-charcoal">{q.text}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone="teal">{q.competency}</Badge>
            {q.mustAsk && <Badge tone="danger">Must ask</Badge>}
            {q.weight !== 1 && <Badge tone="default">Weight {q.weight}</Badge>}
            {previous && <span className="text-[11.5px] text-charcoal/55">Rated {previous.rating} in {previous.round}</span>}
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-5 gap-1.5 sm:pl-9" role="radiogroup" aria-label={`Rating for question ${index + 1}`}>
        {SCALE.map(({ value, label }) => {
          const on = rating === value;
          const colour = on ? (value <= 2 ? 'border-[#9F1D1D] bg-[#9F1D1D] text-white' : value >= 4 ? 'border-[#1F6B41] bg-[#1F6B41] text-white' : 'border-teal-700 bg-teal-700 text-white') : 'border-cardline bg-white text-charcoal hover:border-sage/60';
          return (
            <button key={value} type="button" role="radio" aria-checked={on} title={`${value} · ${label}`} onClick={() => onRate(on ? 0 : value)}
              className={`flex min-h-[64px] flex-col items-center justify-start gap-0.5 rounded-lg border px-1 py-1.5 text-center transition ${colour}`}>
              <span className="font-display text-base font-bold leading-none">{value}</span>
              <span className={`line-clamp-3 text-[10.5px] leading-tight ${on ? 'text-white/90' : 'text-charcoal/55'}`}>{caption(value)}</span>
            </button>
          );
        })}
      </div>
      {probe && <p className="mt-2.5 rounded-lg bg-[#EFF4F0] px-3 py-2 text-[13px] text-charcoal sm:ml-9"><b className="text-teal-800">Ask next:</b> {probe}</p>}
      <div className="mt-2.5 sm:pl-9">
        <input className={inputClass} maxLength={500} value={answer?.note || ''} onChange={(event) => onNote(event.target.value)} placeholder="What the candidate said (short note)" aria-label={`Note for question ${index + 1}`} />
      </div>
    </li>
  );
}

// The live interview (sample: conduct screen v3). Ratings are kept on this screen until saved.
export default function ConductInterview() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState({});
  const [notes, setNotes] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(null); // { scorecard, total, candidateStage }
  const [report, setReport] = useState(false);
  const [cardId, setCardId] = useState('');
  const panelRef = useRef(null);

  useEffect(() => {
    let live = true;
    api.get(`/hr/interviews/conduct/${id}`, { skipCache: true })
      .then(({ data: body }) => { if (live) setData(body); })
      .catch((err) => { if (live) setError(errorText(err, 'This interview could not be opened.')); });
    return () => { live = false; };
  }, [id]);

  const score = useMemo(() => {
    if (!data) return null;
    const seen = { ...data.previous.answers, ...answers };
    return scoreInterview({ kit: data.kit, answers, rules: data.rules, round: data.interview.round, seen });
  }, [data, answers]);

  if (error) return <Notice tone="error" action={<Link to={HR_PAGES.interviews}><Button size="sm" variant="outline">Back to Interviews</Button></Link>}>{error}</Notice>;
  if (!data) return <Loading>Opening the interview...</Loading>;
  const { interview: iv, candidate: c, kit, previous, rules } = data;

  // Already done: the saved scorecard instead of the form.
  if (!data.canConduct || saved) {
    const card = saved?.scorecard || data.scorecard;
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <Link to={`${HR_PAGES.interviews}?tab=schedule`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-sage hover:text-charcoal"><ArrowLeft size={15} />Interviews</Link>
        {saved && <Notice tone="good">Interview saved. Now choose what happens with {c.name} in the Next step box below.</Notice>}
        {!card && <Notice>This interview is {iv.status}. It has no scorecard.</Notice>}
        {card && (
          <section className="rounded-[14px] border border-[#E8DFCB] bg-white p-5 shadow-card">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sage">Interview saved</p>
            <h1 className="mt-1 font-display text-xl font-extrabold text-charcoal">{iv.round}: {c.name}</h1>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <ScoreChip pct={card.pct} rules={rules} className="!text-xl !px-3 !py-1" />
              <div className="space-y-1 text-[13px]">
                <p>Common <b>{card.commonPct ?? '—'}{card.commonPct !== null ? '%' : ''}</b> · Position <b>{card.rolePct ?? '—'}{card.rolePct !== null ? '%' : ''}</b> · {card.rated} rated</p>
                <p className="flex flex-wrap items-center gap-2"><DecisionBadge decision={card.decision} /><span className="text-charcoal/60">{card.decision?.reason}</span></p>
              </div>
            </div>
            {saved?.total && <p className="mt-3 text-[13px] text-charcoal/70">Total across {saved.total.rounds} round{saved.total.rounds === 1 ? '' : 's'}: <b>{saved.total.pct ?? '—'}%</b> · must-ask left {saved.total.mustPending.length}</p>}
            <div className="mt-5 flex flex-wrap gap-2">
              <Button onClick={() => setReport(true)}><FileText size={14} />Interview report</Button>
              <Button variant="outline" onClick={() => setCardId(card.id)}>Every answer</Button>
              <Link to={`${HR_PAGES.candidates}/${c.id}`}><Button variant="outline">Open {c.name}</Button></Link>
            </div>
          </section>
        )}
        {/* After the interview: the one next step (selected, hold, rejected, backed out) and then the offer. */}
        {card && <CandidateSteps id={c.id} />}
        {report && <ReportModal candidateId={c.id} rules={rules} onClose={() => setReport(false)} />}
        {cardId && <ScorecardModal id={cardId} rules={rules} onClose={() => setCardId('')} />}
      </div>
    );
  }

  const roleFirst = ['Round 2 (Role)', 'Trial or task'].includes(iv.round);
  const sections = [
    { key: 'common', title: 'Common questions', sub: 'Asked to every candidate', questions: kit.common },
    { key: 'role', title: `${c.roleFamilyName} questions`, sub: 'Only for this position', questions: kit.role },
  ];
  if (roleFirst) sections.reverse();
  const show = (q) => {
    const a = answers[q.id];
    if (filter === 'must') return q.mustAsk;
    if (filter === 'new') return !previous.answers[q.id] && !a?.rating;
    if (filter === 'rated') return Boolean(a?.rating);
    return true;
  };
  const setAnswer = (qid, patch) => setAnswers((prev) => {
    const next = { ...prev, [qid]: { ...(prev[qid] || {}), ...patch } };
    if (!next[qid].rating && !next[qid].note) delete next[qid];
    return next;
  });
  const ratedNow = Object.values(answers).filter((a) => a.rating).length;

  const save = async (apply) => {
    setBusy(true); setSaveError('');
    try {
      const list = Object.entries(answers).filter(([, a]) => a.rating).map(([qid, a]) => ({ qid, rating: a.rating, note: a.note || '' }));
      const { data: body } = await api.post(`/hr/interviews/conduct/${id}`, { answers: list, notes, apply });
      setSaved(body);
      window.scrollTo({ top: 0 });
    } catch (err) { setSaveError(errorText(err)); } finally { setBusy(false); }
  };
  const leave = () => { if (!ratedNow || window.confirm('Leave without saving? The ratings on this screen will be lost.')) navigate(`${HR_PAGES.interviews}?tab=schedule`); };

  const panel = (
    <div ref={panelRef} className="space-y-3 rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card">
      <div className="flex items-center gap-3">
        <ScoreChip pct={score.pct} rules={rules} className="!px-3 !py-1.5 !text-2xl" />
        <div className="text-[12.5px] text-charcoal/65">
          <p>Common <b className="text-charcoal">{score.commonPct ?? '—'}{score.commonPct !== null ? '%' : ''}</b> · Position <b className="text-charcoal">{score.rolePct ?? '—'}{score.rolePct !== null ? '%' : ''}</b></p>
          <p>{score.rated} of {score.total} rated now</p>
        </div>
      </div>
      <div><DecisionBadge decision={score.decision} /><p className="mt-1 text-[12.5px] text-charcoal/65">{score.decision.reason}</p></div>
      {score.low.length > 0 && <p className="rounded-lg bg-[#FBECE9] px-3 py-2 text-[12.5px] text-[#8C3B2E]"><b>Weak must-ask answer:</b> {score.low.map((q) => q.competency).join(', ')}</p>}
      {score.mustPending.length > 0
        ? <p className="rounded-lg bg-[#FDF4E3] px-3 py-2 text-[12.5px] text-[#6B4E16]"><b>Must ask: {score.mustPending.length} left</b> · {score.mustPending.slice(0, 6).map((q) => q.competency).join(', ')}{score.mustPending.length > 6 ? '…' : ''}</p>
        : <p className="text-[12.5px] text-charcoal/55">All must-ask questions covered.</p>}
      <label className="block">
        <span className="mb-1 block text-[12.5px] font-semibold text-charcoal">Overall notes</span>
        <textarea className={`${inputClass} min-h-[70px]`} maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} />
      </label>
      {saveError && <Notice tone="error">{saveError}</Notice>}
      <div className="flex flex-col gap-2">
        <Button disabled={busy || !ratedNow} onClick={() => save(false)} title={ratedNow ? '' : 'Rate at least one answer'}><Save size={14} />{busy ? 'Saving...' : 'Save the interview'}</Button>
        <Button variant="ghost" disabled={busy} onClick={leave}>Back without saving</Button>
      </div>
      <p className="rounded-lg bg-[#EFF4F0] px-3 py-2 text-[12.5px] leading-snug text-charcoal/80">After saving you choose the result in one step: selected for the next round, hold, rejected by us, or the candidate backed out.</p>
      <p className="text-[11.5px] leading-snug text-charcoal/50">Overall = common {rules.ivCommonWeight}% + position {rules.ivRoleWeight}%. Advance at {rules.ivAdvance}%, hold from {rules.ivHold}%. A must-ask answer rated 1 or 2 stops Advance.</p>
    </div>
  );

  return (
    <div className="space-y-4 pb-24 lg:pb-0">
      <button type="button" onClick={leave} className="inline-flex items-center gap-1.5 text-sm font-semibold text-sage hover:text-charcoal"><ArrowLeft size={15} />Back without saving</button>
      <section className="rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Avatar name={c.name} />
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-xl font-extrabold text-charcoal">{iv.round}: {c.name}</h1>
            <p className="text-[13px] text-charcoal/65">{c.role || c.roleFamilyName} · {c.experienceYears} yrs · expects {c.expectedSalary ? formatMoney(c.expectedSalary) : '—'} · notice {c.noticeDays || 0} days · {formatDay(iv.date)}{iv.time ? ` ${formatClock(iv.time)}` : ''} · {iv.interviewerName}</p>
          </div>
          <Badge tone="teal">{kit.common.length + kit.role.length} questions</Badge>
        </div>
        {data.plannedFor && <p className="mt-2 rounded-lg bg-[#FDF4E3] px-3 py-2 text-[12.5px] text-[#6B4E16]">This {iv.round} was planned for {data.plannedFor}. Holding it today is fine: it is saved in this same interview with today's date, not as a second one.</p>}
        {previous.rounds > 0 && <p className="mt-2 text-[12.5px] text-charcoal/60">{previous.rounds} earlier round{previous.rounds === 1 ? '' : 's'}: questions already rated show their last rating, and count in the total.</p>}
        {c.preForm.length > 0 ? (
          <details className="mt-3 text-[13px]">
            <summary className="cursor-pointer font-semibold text-sage">Pre-interview form</summary>
            <dl className="mt-2 grid gap-x-5 gap-y-1.5 sm:grid-cols-2">
              {c.preForm.map((a) => <div key={a.key || a.label}><dt className="text-[11.5px] text-charcoal/50">{a.label}</dt><dd className="text-charcoal">{a.value}</dd></div>)}
            </dl>
          </details>
        ) : <p className="mt-2 text-[12.5px] text-charcoal/50">No pre-interview form filled.</p>}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${filter === key ? 'border-teal-700 bg-teal-700 text-white' : 'border-cardline bg-white text-charcoal/75 hover:border-sage/60'}`}>{label}</button>
            ))}
          </div>
          {sections.map((section) => {
            const visible = section.questions.filter(show);
            const rated = section.questions.filter((q) => answers[q.id]?.rating).length;
            return (
              <section key={section.key} className="space-y-2.5">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h2 className="font-display text-base font-bold text-charcoal">{section.title}</h2>
                  <span className="text-xs text-charcoal/55">{section.sub} · {rated}/{section.questions.length} rated now</span>
                </div>
                {section.questions.length === 0 && <p className="rounded-xl border border-dashed border-cardline px-4 py-5 text-center text-[13px] text-charcoal/55">This position has no questions yet. They are added in Interviews &gt; Interview kits.</p>}
                {section.questions.length > 0 && visible.length === 0 && <p className="text-[13px] text-charcoal/50">No question here matches this filter.</p>}
                <ol className="space-y-2.5">
                  {visible.map((q) => (
                    <QuestionCard key={q.id} q={q} index={section.questions.indexOf(q)} answer={answers[q.id]}
                      previous={previous.answers[q.id] ? { rating: previous.answers[q.id].rating, round: previous.from[q.id] } : null}
                      onRate={(rating) => setAnswer(q.id, { rating })} onNote={(note) => setAnswer(q.id, { note })} />
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
        <aside className="lg:sticky lg:top-4">{panel}</aside>
      </div>

      {/* Phone: the score stays in sight; the full panel is under the questions. */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-cardline bg-white px-4 py-2.5 shadow-[0_-6px_18px_rgba(0,0,0,0.08)] lg:hidden">
        <ScoreChip pct={score.pct} rules={rules} />
        <span className="min-w-0 flex-1 truncate text-[12.5px]"><DecisionBadge decision={score.decision} /> <span className="text-charcoal/55">{score.rated}/{score.total}</span></span>
        <Button size="sm" onClick={() => panelRef.current?.scrollIntoView({ behavior: 'smooth' })}>Save</Button>
      </div>
    </div>
  );
}
