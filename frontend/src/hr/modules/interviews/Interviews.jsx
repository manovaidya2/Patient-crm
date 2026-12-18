import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, ClipboardList, FileText, Pencil, Play } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import { INTERVIEW_ROUNDS, formatClock, formatDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import JourneyBar from '../../components/JourneyBar.jsx';
import { DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, Tabs, inputClass } from '../../components/HrUi.jsx';
import { DecisionBadge, InterviewerInput, ReportModal, ScheduleModal, ScoreChip, ScorecardModal } from './ivShared.jsx';
import { roundForStage } from './scoring.js';
import KitsTab from './KitsTab.jsx';

// The interview invitation letter for a candidate (Letters & Templates fills their details).
const invitePath = (candidateId) => `${HR_PAGES.letters}?tab=gen&template=interview-invitation&candidate=${candidateId}`;

const STATUS_TONE = { Scheduled: 'teal', Done: 'green', 'No-show': 'danger', Rescheduled: 'amber', Cancelled: 'inactive' };
const conductPath = (id) => `${HR_PAGES.interviews}/${id}/conduct`;
const candidatePath = (id) => `${HR_PAGES.candidates}/${id}`;
const when = (iv) => `${formatDay(iv.date, { weekday: 'short', day: 'numeric', month: 'short' })}${iv.time ? ` · ${formatClock(iv.time)}` : ''}`;

// Start an interview now: candidate, round and interviewer, then the conduct screen.
function StartTab({ data, onStarted, openSchedule }) {
  const [form, setForm] = useState({ candidate: '', round: 'Round 1 (HR)', interviewerName: '', interviewerId: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const candidate = data.candidates.find((c) => c.id === form.candidate);
  const size = candidate ? data.kitSizes[candidate.roleFamily] : null;
  const todays = data.interviews.filter((iv) => iv.isToday && iv.status === 'Scheduled').sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const start = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const { data: body } = await api.post('/hr/interviews/start', form);
      onStarted(body.interview.id);
    } catch (err) { setError(errorText(err)); setBusy(false); }
  };
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Panel title="Start an interview now" hint="Pick the candidate and the round. Every question shows with its answer guide; you rate each answer right under the question, and the score and the decision are worked out live.">
        {data.candidates.length === 0 ? <Empty>No active candidates. Add one in <Link className="font-semibold text-sage" to={HR_PAGES.candidates}>Candidates</Link>.</Empty> : (
          <form onSubmit={start} className="space-y-3.5">
            <Field label="Candidate" required>
              <select className={inputClass} required value={form.candidate} onChange={(event) => { const c = data.candidates.find((x) => x.id === event.target.value); setForm((prev) => ({ ...prev, candidate: event.target.value, round: c ? roundForStage(c.stage) : prev.round })); }}>
                <option value="">Choose a candidate</option>
                {data.candidates.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.role || c.roleFamilyName} · {c.stage}</option>)}
              </select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Round" required>
                <select className={inputClass} value={form.round} onChange={(event) => setForm((prev) => ({ ...prev, round: event.target.value }))}>{INTERVIEW_ROUNDS.map((r) => <option key={r} value={r}>{r}</option>)}</select>
              </Field>
              <Field label="Interviewer" required><InterviewerInput id="start-interviewer" name={form.interviewerName} onChange={(name, id) => setForm((prev) => ({ ...prev, interviewerName: name, interviewerId: id }))} /></Field>
            </div>
            {size && (
              <div className="flex flex-wrap gap-2 text-[12.5px]">
                <span className="rounded-lg bg-offwhite-100 px-2.5 py-1">Common <b>{size.common}</b></span>
                <span className="rounded-lg bg-offwhite-100 px-2.5 py-1">{candidate.roleFamilyName} <b>{size.role}</b></span>
                <span className="rounded-lg bg-offwhite-100 px-2.5 py-1">Must ask <b>{size.mustAsk}</b></span>
                <span className="rounded-lg bg-offwhite-100 px-2.5 py-1">Rate at least <b>{data.rules.ivMinRated}</b></span>
              </div>
            )}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}><Play size={14} />{busy ? 'Starting...' : 'Start interview'}</Button>
              <Button variant="outline" onClick={() => openSchedule(form.candidate)}><CalendarPlus size={14} />Schedule for later</Button>
            </div>
          </form>
        )}
      </Panel>
      <Panel title="Scheduled for today">
        {todays.length === 0 && <p className="text-[13px] text-charcoal/55">No interview scheduled for today.</p>}
        <ul className="-my-1 divide-y divide-[#F0E8D8]">
          {todays.map((iv) => (
            <li key={iv.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <Link to={candidatePath(iv.candidateId)} className="block truncate text-sm font-bold text-charcoal hover:text-teal-800">{iv.candidateName}</Link>
                <span className="block text-xs text-charcoal/55">{iv.round} · {iv.time ? formatClock(iv.time) : 'any time'} · {iv.interviewerName}</span>
              </div>
              <Link to={conductPath(iv.id)}><Button size="sm" variant="orange">Conduct</Button></Link>
            </li>
          ))}
        </ul>
        <div className="mt-3 space-y-1 border-t border-[#F0E8D8] pt-3 text-[12.5px] text-charcoal/65">
          <p>Scale: 1 red flag · 2 weak · 3 acceptable · 4 good · 5 excellent.</p>
          <p>Decision: Advance at {data.rules.ivAdvance}% or more with no must-ask answer rated 1 or 2; Hold from {data.rules.ivHold}%; else Reject.</p>
        </div>
      </Panel>
    </div>
  );
}

function ScheduleTab({ data, onEdit, openSchedule }) {
  const [show, setShow] = useState('upcoming');
  const upcoming = data.interviews.filter((iv) => ['Scheduled', 'Rescheduled'].includes(iv.status) && !iv.notMarked).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  const notMarked = data.interviews.filter((iv) => iv.notMarked);
  const past = data.interviews.filter((iv) => !upcoming.includes(iv) && !iv.notMarked);
  const rows = show === 'upcoming' ? [...notMarked, ...upcoming] : past;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {[['upcoming', `Coming up (${upcoming.length + notMarked.length})`], ['past', `Done and past (${past.length})`]].map(([key, label]) => (
          <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(key)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${show === key ? 'border-teal-700 bg-teal-700 text-white' : 'border-cardline bg-white text-charcoal/75'}`}>{label}</button>
        ))}
        <span className="flex-1" />
        <Button onClick={() => openSchedule('')}><CalendarPlus size={14} />Schedule interview</Button>
      </div>
      {notMarked.length > 0 && show === 'upcoming' && <Notice tone="warn">{notMarked.length} interview{notMarked.length === 1 ? '' : 's'} not marked: the date has passed. Conduct it, or set No-show, Rescheduled or Cancelled.</Notice>}
      <DataTable
        rows={rows}
        empty={show === 'upcoming' ? 'No interview coming up. Schedule one.' : 'No past interviews yet.'}
        columns={[
          { key: 'when', label: 'When', render: (iv) => <span className="flex flex-wrap items-center gap-1.5 whitespace-nowrap">{when(iv)}{iv.isToday && <Badge tone="orange">Today</Badge>}{iv.notMarked && <Badge tone="danger">Not marked</Badge>}</span> },
          { key: 'candidate', label: 'Candidate', render: (iv) => <Link to={candidatePath(iv.candidateId)} className="font-semibold text-charcoal hover:text-teal-800">{iv.candidateName}</Link> },
          { key: 'round', label: 'Round' },
          { key: 'interviewerName', label: 'Interviewer' },
          { key: 'mode', label: 'Mode' },
          { key: 'status', label: 'Status', render: (iv) => <Badge tone={STATUS_TONE[iv.status] || 'default'}>{iv.status}</Badge> },
          { key: 'actions', label: '', render: (iv) => (
            <span className="flex justify-end gap-1.5">
              {['Scheduled', 'Rescheduled'].includes(iv.status) && !iv.scorecardId && <Link to={conductPath(iv.id)}><Button size="sm" variant={iv.isToday || iv.notMarked ? 'orange' : 'outline'}>Conduct</Button></Link>}
              {iv.scorecardId && <Link to={conductPath(iv.id)}><Button size="sm" variant="outline">Scorecard</Button></Link>}
              {['Scheduled', 'Rescheduled'].includes(iv.status) && !iv.scorecardId && <Link to={invitePath(iv.candidateId)} title="Interview invitation letter"><Button size="sm" variant="ghost"><FileText size={13} />Invite</Button></Link>}
              {!iv.scorecardId && <Button size="sm" variant="ghost" onClick={() => onEdit(iv)} aria-label={`Edit interview of ${iv.candidateName}`}><Pencil size={13} /></Button>}
            </span>
          ) },
        ]}
      />
    </div>
  );
}

function RankingsTab({ data, openReport }) {
  const [family, setFamily] = useState('');
  const rows = data.rankings.filter((r) => !family || r.roleFamily === family);
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <select aria-label="Position" className={`${inputClass} sm:w-64`} value={family} onChange={(event) => setFamily(event.target.value)}>
          <option value="">All positions</option>
          {data.families.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}
        </select>
        <p className="text-xs text-charcoal/55">Total combines every round: the latest rating of each question, common {data.rules.ivCommonWeight}% and position {data.rules.ivRoleWeight}%.</p>
      </div>
      <DataTable
        rows={rows}
        empty="No candidate has a scorecard yet. Run an interview first."
        onRowClick={(r) => openReport(r.id)}
        columns={[
          { key: 'rank', label: '#', render: (r) => rows.indexOf(r) + 1 },
          { key: 'name', label: 'Candidate', render: (r) => <b>{r.name}</b> },
          { key: 'position', label: 'Position', render: (r) => r.role || r.roleFamilyName },
          { key: 'stage', label: 'Stage' },
          { key: 'total', label: 'Total', align: 'right', render: (r) => <ScoreChip pct={r.total?.pct} rules={data.rules} /> },
          { key: 'common', label: 'Common', align: 'right', render: (r) => (r.total?.commonPct ?? '—') + (r.total?.commonPct != null ? '%' : '') },
          { key: 'role', label: 'Position', align: 'right', render: (r) => (r.total?.rolePct ?? '—') + (r.total?.rolePct != null ? '%' : '') },
          { key: 'rounds', label: 'Rounds', align: 'right', render: (r) => r.total?.rounds ?? 0 },
          { key: 'must', label: 'Must-ask left', align: 'right', render: (r) => r.total?.mustPending?.length ?? 0 },
          { key: 'last', label: 'Last decision', render: (r) => <DecisionBadge decision={r.total?.lastDecision} /> },
        ]}
      />
    </div>
  );
}

function ScorecardsTab({ data, openCard, openReport }) {
  return (
    <DataTable
      rows={data.scorecards}
      empty="No scorecards yet. They are saved from the conduct screen."
      onRowClick={(s) => openCard(s.id)}
      columns={[
        { key: 'date', label: 'Date', render: (s) => <span className="whitespace-nowrap">{formatDay(s.date)}</span> },
        { key: 'candidateName', label: 'Candidate', render: (s) => <b>{s.candidateName}</b> },
        { key: 'round', label: 'Round' },
        { key: 'pct', label: 'Score', align: 'right', render: (s) => <ScoreChip pct={s.pct} rules={data.rules} /> },
        { key: 'decision', label: 'Decision', render: (s) => <DecisionBadge decision={s.decision} /> },
        { key: 'by', label: 'By', render: (s) => s.interviewerName || s.byName },
        { key: 'notes', label: 'Notes', render: (s) => <span className="line-clamp-2 max-w-[18rem] text-charcoal/70">{s.notes}</span> },
        { key: 'report', label: '', render: (s) => <Button size="sm" variant="ghost" onClick={(event) => { event.stopPropagation(); openReport(s.candidateId); }}><FileText size={13} />Report</Button> },
      ]}
    />
  );
}

function GuideTab({ rules }) {
  const steps = [
    ['Screening call', 'HR', '10 minutes: basics and the pre-interview form'],
    ['Round 1: HR', 'HR Admin or HR', 'Common questions: intent, stability, attitude, availability, integrity'],
    ['Round 2: Role', 'Department head or senior', 'Position questions: role skills, role-play or a task'],
    ['Final round', 'Owner or HR Admin', 'Culture, commitment, terms, references'],
    ['Offer', 'HR Admin', 'Offer letter, joining date, documents'],
    ['TRP (Training and Review Period)', 'Department head and HR', 'Select, extend or not selected'],
  ];
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="How an interview works">
        <ol className="list-decimal space-y-2 pl-5 text-[13.5px] leading-relaxed text-charcoal/80">
          <li>Every interview shows two sets: <b>common questions</b> (the same for everyone) and <b>position questions</b> (only for the candidate's position).</li>
          <li>Read the pre-interview form, then ask what fits this round. Rate each answer 1 to 5 and write a short note. Questions you do not ask stay unrated and do not count.</li>
          <li>After a rating, the screen shows what to ask next: a deeper question for a weak answer, a stretch question for a strong one.</li>
          <li>Ratings carry across rounds: the candidate's total uses the latest rating of every question asked so far.</li>
          <li><b>Must ask</b> questions have to be asked before the offer. One rated 1 or 2 stops Advance.</li>
          <li>Save and apply the decision: the candidate moves to the next round, to Hold, or to Rejected. Save only keeps the stage.</li>
        </ol>
      </Panel>
      <Panel title="The maths">
        <div className="space-y-2 text-[13.5px] leading-relaxed text-charcoal/80">
          <p><b>Section score</b> = sum of (rating × weight) ÷ sum of (5 × weight), over the rated questions only.</p>
          <p><b>Overall</b> = common × {rules.ivCommonWeight}% + position × {rules.ivRoleWeight}%. If only one section is rated, that section is the score.</p>
          <p><b>Decision</b>: at least {rules.ivMinRated} questions rated, then Advance at {rules.ivAdvance}% or more, Hold from {rules.ivHold}%, else Reject. A must-ask rated 1 or 2 makes it Hold (high score) or Reject. In the final round, a must-ask never asked holds the offer.</p>
          <p><b>Rating scale</b>: 1 poor or red flag · 2 below expectation · 3 meets · 4 good · 5 excellent.</p>
        </div>
      </Panel>
      <Panel title="Stages and who runs them" className="lg:col-span-2">
        <DataTable rowKey={(r) => r[0]} rows={steps} columns={[{ key: 's', label: 'Stage', render: (r) => <b>{r[0]}</b> }, { key: 'w', label: 'Who', render: (r) => r[1] }, { key: 'd', label: 'What', render: (r) => r[2] }]} />
      </Panel>
    </div>
  );
}

const TABS = [['tool', 'Start interview'], ['schedule', 'Schedule'], ['rank', 'Rankings'], ['score', 'Scorecards'], ['kits', 'Interview kits'], ['guide', 'How scoring works']];

// Interviews (sample: interview tool v3): start or schedule interviews, rankings, scorecards, the kits, the rules.
export default function Interviews() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([key]) => key === params.get('tab')) ? params.get('tab') : 'tool';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [schedule, setSchedule] = useState(null); // { candidate } | { interview }
  const [report, setReport] = useState('');
  const [card, setCard] = useState('');
  const [notice, setNotice] = useState('');
  const [invite, setInvite] = useState(''); // candidate id of the interview just scheduled

  const load = useCallback(() => api.get('/hr/interviews/overview', { skipCache: true })
    .then(({ data: body }) => setData(body))
    .catch((err) => setError(errorText(err, 'Interviews could not be loaded. Check the connection and reload.'))), []);
  useEffect(() => { load(); }, [load]);

  // A link from a candidate (?tab=schedule&candidate=ID) opens the schedule form for them.
  const presetCandidate = params.get('candidate');
  useEffect(() => {
    if (data && presetCandidate && tab === 'schedule') {
      setSchedule({ candidate: presetCandidate });
      const next = new URLSearchParams(params); next.delete('candidate'); setParams(next, { replace: true });
    }
  }, [data, presetCandidate, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const setTab = (key) => { const next = new URLSearchParams(params); next.set('tab', key); setParams(next, { replace: true }); };
  const counts = useMemo(() => (data ? { schedule: data.interviews.filter((iv) => iv.status === 'Scheduled' && (iv.isToday || iv.notMarked)).length, alert: data.interviews.some((iv) => iv.notMarked) } : {}), [data]);

  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading interviews...</Loading>;
  return (
    <div className="space-y-5">
      <JourneyBar kind="hire" current="interviews" />
      <PageHeader title="Interviews" icon={ClipboardList}
        actions={<Button onClick={() => setSchedule({ candidate: '' })}><CalendarPlus size={15} />Schedule interview</Button>}>
        Common and position questions with an answer guide, a live score and a decision that moves the candidate.
      </PageHeader>
      {notice && <Notice tone="good" action={invite ? <Link to={invitePath(invite)}><Button size="sm" variant="outline"><FileText size={13} />Invitation letter</Button></Link> : null}>{notice}</Notice>}
      <Tabs value={tab} onChange={setTab} tabs={TABS.map(([key, label]) => ({ key, label, count: key === 'schedule' ? counts.schedule : key === 'score' ? data.scorecards.length : 0, alert: key === 'schedule' && counts.alert }))} />

      {tab === 'tool' && <StartTab data={data} onStarted={(id) => navigate(conductPath(id))} openSchedule={(candidate) => setSchedule({ candidate })} />}
      {tab === 'schedule' && <ScheduleTab data={data} onEdit={(iv) => setSchedule({ interview: iv })} openSchedule={(candidate) => setSchedule({ candidate })} />}
      {tab === 'rank' && <RankingsTab data={data} openReport={setReport} />}
      {tab === 'score' && <ScorecardsTab data={data} openCard={setCard} openReport={setReport} />}
      {tab === 'kits' && <KitsTab rules={data.rules} />}
      {tab === 'guide' && <GuideTab rules={data.rules} />}

      {schedule && (
        <ScheduleModal candidates={data.candidates} interview={schedule.interview || null} preset={{ candidate: schedule.candidate }}
          onClose={() => setSchedule(null)}
          onSaved={(iv) => { setSchedule(null); setInvite(schedule.interview ? '' : iv.candidateId || ''); setNotice(schedule.interview ? 'Interview updated.' : `Interview scheduled: ${iv.candidateName}, ${iv.round}, ${when(iv)}. Send the invitation letter.`); if (!schedule.interview) setTab('schedule'); load(); }} />
      )}
      {report && <ReportModal candidateId={report} rules={data.rules} onClose={() => setReport('')} />}
      {card && <ScorecardModal id={card} rules={data.rules} onClose={() => setCard('')} />}
    </div>
  );
}
