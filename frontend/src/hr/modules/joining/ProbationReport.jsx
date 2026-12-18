import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import Badge from '../../../components/ui/Badge.jsx';
import { formatDay, formatMoney, formatStamp } from '../../constants.js';
import { Avatar, Loading, Notice, Progress } from '../../components/HrUi.jsx';
import { ScorePill, useLoad } from './joiningUi.jsx';

// The probation report of one person: everything recorded in their probation period, read before confirming
// (Approvals > View details, and Onboarding & TRP > Probation reviews).  path: '/hr/joining/probation/<id>/report'.

const POINT = {
  good: { icon: CheckCircle2, className: 'text-[#1F6B41]', label: 'Good' },
  warn: { icon: AlertTriangle, className: 'text-[#9A6B12]', label: 'Check' },
  bad: { icon: XCircle, className: 'text-[#B42318]', label: 'Problem' },
};
const RECOMMEND_TONE = { Confirm: 'green', Continue: 'default', Extend: 'amber', Exit: 'danger' };
const TRP_TONE = { Select: 'green', Extend: 'amber', 'Not selected': 'danger' };
const CODE_TONE = { A: 'danger', H: 'amber', L: 'amber', V: 'teal', U: 'orange' };
const FEEDBACK_TONE = { Praise: 'green', Coaching: 'teal', Improve: 'amber', Warning: 'danger' };
const LEAVE_TONE = { Approved: 'green', Pending: 'amber', Rejected: 'danger', Cancelled: 'default' };
const ROW_TONE = { good: 'text-[#1F6B41]', warn: 'text-[#7C5B2E]', bad: 'text-[#9F1D1D]' };
const hours = (minutes) => (minutes === null || minutes === undefined ? '' : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} m`);

function Section({ title, hint, children }) {
  return (
    <section className="rounded-xl border border-[#E8DFCB] bg-white">
      <div className="border-b border-[#F0E8D8] px-4 py-2.5">
        <h3 className="font-display text-[14px] font-bold text-charcoal">{title}</h3>
        {hint && <p className="text-xs text-charcoal/55">{hint}</p>}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}
const None = ({ children }) => <p className="text-[13px] text-charcoal/50">{children}</p>;
function Tile({ label, children, sub }) {
  return (
    <div className="rounded-xl border border-[#E8DFCB] bg-white px-3 py-2.5">
      <p className="text-[11px] font-bold uppercase tracking-wide text-charcoal/45">{label}</p>
      <p className="mt-1 font-display text-[17px] font-bold tabular-nums text-charcoal">{children}</p>
      {sub && <p className="text-xs text-charcoal/55">{sub}</p>}
    </div>
  );
}
// A rating 1..5 as a small coloured number.
function Stars({ value }) {
  if (!value) return <span className="text-charcoal/40">Not rated</span>;
  const tone = value <= 2 ? 'bg-[#FDE2E1] text-[#9F1D1D]' : value >= 4 ? 'bg-[#E6F2EA] text-[#1F6B41]' : 'bg-[#FBF0DC] text-[#7C5B2E]';
  return <span className={`inline-flex rounded-lg px-2 py-0.5 font-display text-[13px] font-bold tabular-nums ${tone}`}>{value} / 5</span>;
}
function Table({ head, children }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-left text-[13px]">
        <thead className="text-[11px] font-bold uppercase tracking-wide text-charcoal/50"><tr>{head.map((h) => <th key={h} scope="col" className="px-2 py-1.5">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-[#F0E8D8] [&_td]:px-2 [&_td]:py-2 [&_td]:align-top">{children}</tbody>
      </table>
    </div>
  );
}

export default function ProbationReport({ path }) {
  const { data, error } = useLoad(path);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading the probation report...</Loading>;
  const r = data.report;
  const { person, probation, summary, attendance: att, trp, onboarding } = r;
  const counts = att?.counts || {};
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E8DFCB] bg-white p-4">
        <Avatar name={person.name} />
        <div className="min-w-0 flex-1">
          <p className="font-display text-[16px] font-bold text-charcoal">{person.name}{person.code && <span className="ml-2 text-xs font-semibold text-charcoal/50">{person.code}</span>}</p>
          <p className="text-[13px] text-charcoal/70">{[person.designation || person.roleFamilyName, person.department, person.ctc ? `${formatMoney(person.ctc)} a month` : ''].filter(Boolean).join(' · ')}</p>
          <p className="text-[13px] text-charcoal/70">
            {person.joiningDate ? `Joined ${formatDay(person.joiningDate)}` : 'Joining date not filled'}
            {probation.day !== null && ` · day ${probation.day} of ${probation.probationDays}`}
            {probation.ends && ` · probation ${probation.ends < r.today ? 'ended' : 'ends'} ${formatDay(probation.ends)}`}
          </p>
          {probation.extendedUntil && <p className="text-xs font-semibold text-[#7C5B2E]">Extended to {formatDay(probation.extendedUntil)}{probation.extendedByName ? ` by ${probation.extendedByName}` : ''}</p>}
          {probation.outcome && <p className="text-xs font-semibold text-charcoal/70">{probation.outcome} {formatDay(probation.outcomeOn)}{probation.outcomeByName ? ` by ${probation.outcomeByName}` : ''}</p>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        <Tile label="Reviews" sub={summary.reviewRating ? `Rating ${summary.reviewRating} of 5` : 'No rating'}>{summary.reviewsDone} of {summary.reviewsPlanned || 3}</Tile>
        <Tile label="TRP score" sub={summary.trpDecision || (trp ? 'Decision pending' : 'No TRP')}>{summary.trpPct === null ? 'No data' : `${summary.trpPct}%`}</Tile>
        <Tile label="Performance" sub={summary.scoreMonth ? `${summary.scoreMonth} · needs ${summary.needs.score}%` : `Needs ${summary.needs.score}%`}>{summary.score === null ? 'No data' : `${summary.score}%`}</Tile>
        <Tile label="Attendance" sub={att ? `${counts.A} absent · ${att.unmarked} not marked` : ''}>{summary.attPct === null ? 'No data' : `${summary.attPct}%`}</Tile>
        <Tile label="Warnings" sub="In the probation period">{summary.warnings}</Tile>
      </div>

      <Section title="Check before confirming">
        <ul className="space-y-1.5">
          {r.points.map((point) => {
            const { icon: Icon, className, label } = POINT[point.tone] || POINT.warn;
            return <li key={point.text} className="flex items-start gap-2 text-[13.5px] text-charcoal"><Icon size={16} className={`mt-0.5 shrink-0 ${className}`} aria-label={label} /><span>{point.text}</span></li>;
          })}
        </ul>
      </Section>

      <Section title="Probation reviews" hint={probation.checkpoints.length ? `Planned: ${probation.checkpoints.map((c) => `day ${c.day} (${formatDay(c.date)})${c.done ? ' done' : ''}`).join(' · ')}` : undefined}>
        {r.reviews.length === 0 ? <None>No review is recorded.</None> : (
          <ul className="space-y-3">
            {r.reviews.map((v) => (
              <li key={`${v.day}-${v.date}-${v.note}`} className="rounded-lg bg-offwhite-100/70 p-3">
                <p className="flex flex-wrap items-center gap-2"><span className="text-sm font-bold text-charcoal">Day {v.day} review</span><Stars value={v.rating} /><Badge tone={RECOMMEND_TONE[v.recommendation] || 'default'}>{v.recommendation}</Badge></p>
                <p className="mt-1 whitespace-pre-line text-[13.5px] text-charcoal/85">{v.note}</p>
                <p className="mt-1 text-xs text-charcoal/50">{[v.date && formatDay(v.date), v.byName && `by ${v.byName}`].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="TRP scorecard (training and review period)" hint={trp ? `Started ${formatDay(trp.start)} · ${trp.rated} of ${trp.total} criteria rated` : undefined}>
        {!trp ? <None>No TRP scorecard was filled for this person.</None> : (
          <div className="space-y-3">
            <p className="flex flex-wrap items-center gap-2 text-[13.5px]"><ScorePill value={trp.pct} />{trp.decision ? <Badge tone={TRP_TONE[trp.decision] || 'default'}>{trp.decision}</Badge> : <Badge tone="amber">Decision pending</Badge>}{trp.suggestion && <span className="text-charcoal/60">Scorecard suggested: {trp.suggestion}{trp.reason ? ` (${trp.reason})` : ''}</span>}</p>
            <Table head={['Criterion', 'Weight', 'Rating']}>
              {trp.criteria.map((c) => <tr key={c.name}><td>{c.name}{c.critical && <Badge tone="orange" className="ml-2">Critical</Badge>}</td><td className="tabular-nums">{c.weight}</td><td><Stars value={c.rating} /></td></tr>)}
            </Table>
            {trp.notes && <p className="whitespace-pre-line text-[13px] text-charcoal/80"><b>Notes: </b>{trp.notes}</p>}
            {trp.decisionNote && <p className="whitespace-pre-line text-[13px] text-charcoal/80"><b>Decision note: </b>{trp.decisionNote}</p>}
            {trp.decision && <p className="text-xs text-charcoal/50">Decided {formatDay(trp.decidedOn)}{trp.decidedByName ? ` by ${trp.decidedByName}` : ''}{trp.earlier > 0 ? ` · ${trp.earlier} earlier TRP` : ''}</p>}
          </div>
        )}
      </Section>

      <Section title="Attendance in the probation period" hint={att ? `${formatDay(att.from)} to ${formatDay(att.to)} · ${att.days} days · % is of the marked working days` : undefined}>
        {!att ? <None>Add the joining date to see the attendance of the probation period.</None> : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-[13px]">
              {[['Present', counts.P], ['Short leave', counts.L], ['Half day', counts.H], ['Absent', counts.A], ['Paid leave', counts.V], ['Unpaid leave', counts.U], ['Weekly off', counts.W], ['Holiday', counts.O], ['Not marked', att.unmarked]].map(([label, n]) => (
                <span key={label} className="rounded-lg border border-[#E8DFCB] px-2.5 py-1"><b className="tabular-nums text-charcoal">{n}</b> <span className="text-charcoal/60">{label}</span></span>
              ))}
            </div>
            <p className="text-[13px] text-charcoal/70">{[att.attPct !== null && `Attendance ${att.attPct}%`, att.punct !== null && `full days without a short leave ${att.punct}%`, att.avgWorkMinutes !== null && `average work ${hours(att.avgWorkMinutes)} a day`].filter(Boolean).join(' · ') || 'Nothing is marked yet.'}</p>
            {att.exceptions.length > 0 && (
              <Table head={['Day', 'Marked', 'In / out', 'Note']}>
                {att.exceptions.map((e) => <tr key={e.date}><td className="whitespace-nowrap">{formatDay(e.date)}</td><td><Badge tone={CODE_TONE[e.code] || 'default'}>{e.label}</Badge></td><td className="whitespace-nowrap tabular-nums">{[e.inTime, e.outTime].filter(Boolean).join(' - ')}</td><td className="text-charcoal/75">{e.note}</td></tr>)}
              </Table>
            )}
          </div>
        )}
      </Section>

      <Section title="Leave">
        {r.leaves.length === 0 ? <None>No leave asked in the probation period.</None> : (
          <Table head={['Leave', 'Days', 'Status', 'Reason']}>
            {r.leaves.map((l) => <tr key={`${l.from}-${l.type}-${l.status}`}><td>{l.type}{!l.paid && ' (unpaid)'}<span className="block text-xs text-charcoal/55">{formatDay(l.from)}{l.to !== l.from ? ` to ${formatDay(l.to)}` : ''}{l.halfDay ? ' · half day' : ''}</span></td><td className="tabular-nums">{l.days}</td><td><Badge tone={LEAVE_TONE[l.status] || 'default'}>{l.status}</Badge></td><td className="text-charcoal/75">{l.reason}</td></tr>)}
          </Table>
        )}
      </Section>

      <Section title="Performance scores and KPIs" hint="The score of each month: KPIs, attendance and feedback together.">
        <div className="space-y-4">
          <Table head={['Month', 'Score', 'KPIs', 'Attendance', 'Feedback']}>
            {r.performance.monthly.map((m) => <tr key={m.month}><td>{m.label}</td><td><ScorePill value={m.overall} /></td><td><ScorePill value={m.kpi} /></td><td><ScorePill value={m.att} /></td><td><ScorePill value={m.fb} /></td></tr>)}
          </Table>
          {r.performance.kpis.length === 0 ? <None>No KPI is set for this job.</None> : (
            <Table head={['KPI', 'Target', 'Logged in the period', 'Against target']}>
              {r.performance.kpis.map((k) => <tr key={k.name}><td>{k.name}{k.better && <span className="block text-xs text-charcoal/50">{k.better}</span>}</td><td>{k.target}</td><td>{k.value === null ? <span className="text-charcoal/40">Nothing logged</span> : <>{k.value} {k.unit} <span className="text-xs text-charcoal/50">({k.kind}, {k.entries} entr{k.entries === 1 ? 'y' : 'ies'}, last {formatDay(k.lastOn)})</span></>}</td><td><ScorePill value={k.attainment} /></td></tr>)}
            </Table>
          )}
        </div>
      </Section>

      <Section title="Feedback and warnings">
        {r.feedback.length === 0 ? <None>No feedback recorded in the probation period.</None> : (
          <ul className="space-y-3">
            {r.feedback.map((f) => (
              <li key={`${f.date}-${f.type}-${f.keepDoing}-${f.improve}`} className="rounded-lg bg-offwhite-100/70 p-3 text-[13.5px]">
                <p className="flex flex-wrap items-center gap-2"><Badge tone={FEEDBACK_TONE[f.type] || 'default'}>{f.type}</Badge><Stars value={f.rating} /><span className="text-xs text-charcoal/50">{[formatDay(f.date), f.fromName && `from ${f.fromName}`].filter(Boolean).join(' · ')}</span></p>
                {f.keepDoing && <p className="mt-1 whitespace-pre-line"><b>Keep doing: </b>{f.keepDoing}</p>}
                {f.improve && <p className="mt-1 whitespace-pre-line"><b>Improve: </b>{f.improve}</p>}
                {f.action && <p className="mt-1 whitespace-pre-line"><b>Action: </b>{f.action}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {r.pips.length > 0 && (
        <Section title="Performance improvement plan (PIP)">
          <ul className="space-y-3">
            {r.pips.map((p) => (
              <li key={`${p.start}-${p.reason}`} className="text-[13.5px]">
                <p className="flex flex-wrap items-center gap-2"><Badge tone={p.status === 'Passed' ? 'green' : p.status === 'Failed' ? 'danger' : 'amber'}>{p.status}</Badge><span>From {formatDay(p.start)}, {p.days} days{p.supervisor ? ` · ${p.supervisor}` : ''}</span></p>
                {p.reason && <p className="mt-1 whitespace-pre-line"><b>Reason: </b>{p.reason}</p>}
                {p.goals.length > 0 && <ul className="mt-1 list-disc pl-5">{p.goals.map((g) => <li key={g}>{g}</li>)}</ul>}
                {p.checkins.map((c) => <p key={`${c.date}-${c.progress}`} className="mt-1 text-charcoal/80">{formatDay(c.date)}: {c.progress}{c.rating ? ` (${c.rating} / 5)` : ''}{c.byName ? ` · ${c.byName}` : ''}</p>)}
                {p.outcome && <p className="mt-1"><b>Outcome: </b>{p.outcome}</p>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Skills">
          <ul className="space-y-1.5 text-[13.5px]">{r.skills.map((s) => <li key={s.skill} className="flex items-center justify-between gap-3"><span>{s.skill}</span><Stars value={s.rating} /></li>)}</ul>
        </Section>
        <Section title="Training">
          {r.trainings.length === 0 ? <None>No training recorded.</None> : (
            <ul className="space-y-2 text-[13.5px]">{r.trainings.map((t) => <li key={`${t.topic}-${t.date}`}><span className="font-semibold">{t.topic}</span> <Badge tone={t.status === 'Done' ? 'green' : 'amber'}>{t.status}</Badge><span className="block text-xs text-charcoal/55">{[t.date && formatDay(t.date), t.trainer, t.status === 'Done' && (t.attended ? 'attended' : 'did not attend'), t.avgScore !== null && t.avgScore !== undefined && `group score ${t.avgScore}%`, t.forSkill && `for ${t.forSkill}`].filter(Boolean).join(' · ')}</span></li>)}</ul>
          )}
        </Section>
      </div>

      <Section title="Onboarding checklist" hint={`${onboarding.done} of ${onboarding.total} done`}>
        <Progress percent={onboarding.percent} />
        {onboarding.items.some((i) => !i.done) && <ul className="mt-3 space-y-1 text-[13.5px]">{onboarding.items.filter((i) => !i.done).map((i) => <li key={i.task} className="flex items-start gap-2"><XCircle size={15} className="mt-0.5 shrink-0 text-[#B42318]" aria-label="Not done" /><span>{i.task} <span className="text-xs text-charcoal/50">({i.phase} · {i.owner})</span></span></li>)}</ul>}
        {onboarding.done > 0 && (
          <details className="mt-3 text-[13px]">
            <summary className="cursor-pointer font-semibold text-sage">Done items ({onboarding.done})</summary>
            <ul className="mt-2 space-y-1">{onboarding.items.filter((i) => i.done).map((i) => <li key={i.task} className="flex items-start gap-2"><CheckCircle2 size={15} className="mt-0.5 shrink-0 text-[#2F7D55]" aria-label="Done" /><span>{i.task} <span className="text-xs text-charcoal/50">({[i.byName, formatStamp(i.at)].filter(Boolean).join(' · ')})</span></span></li>)}</ul>
          </details>
        )}
      </Section>

      {r.more.map((section) => (
        <Section key={section.key} title={section.title}>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {section.rows.map((row) => <div key={`${row.label}-${row.value}-${row.sub}`}><dt className="text-[11px] font-bold uppercase tracking-wide text-charcoal/45">{row.label}</dt><dd className={`text-[13.5px] ${ROW_TONE[row.tone] || 'text-charcoal'}`}>{row.value}{row.sub && <span className="block text-xs text-charcoal/55">{row.sub}</span>}</dd></div>)}
          </dl>
        </Section>
      ))}
    </div>
  );
}
