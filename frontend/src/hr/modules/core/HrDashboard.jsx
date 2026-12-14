import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Briefcase, CalendarClock, CalendarOff, Clock3, Compass, HeartHandshake, LineChart, Link2, MessageSquareWarning, ShieldCheck, Sprout, TrendingDown, UserCheck, UserSearch, UsersRound, Workflow } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import { useAuth } from '../../../context/AuthContext.jsx';
import { WEEKDAYS, formatClock, formatDay, isHrAdminUser } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import JourneyBar from '../../components/JourneyBar.jsx';
import { Empty, Loading, Notice, Panel, StatTile, TodayTile } from '../../components/HrUi.jsx';

const n = (value) => Number(value || 0);
const TONE_BADGE = { bad: 'danger', warn: 'amber', info: 'teal' };

// Where an inbox line opens: a full address, or a page key of HR_PAGES.
export const linkOf = (link) => (!link ? '' : link.startsWith('/') ? link : HR_PAGES[link] || '');

// The HR Dashboard (as the sample): today's work, the hiring and employee journeys, the numbers, everything due
// (collected from every page) and the hiring funnel.
export default function HrDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    api.get('/hr/dashboard', { skipCache: true })
      .then(({ data: body }) => { if (live) setData(body); })
      .catch((err) => { if (live) setError(errorText(err, 'The HR Dashboard could not be loaded. Check the connection and reload.')); });
    return () => { live = false; };
  }, []);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading the HR Dashboard...</Loading>;
  const { counts: c, office, inbox, funnel, overview: o } = data;
  const closedToday = new Date(`${data.today}T00:00:00`).getDay() === office.weeklyOff;
  const toMark = Math.max(n(c.expectedToday) - n(c.markedToday), 0);
  const maxStage = Math.max(1, ...funnel.map((row) => row.count));
  const areas = [
    { title: 'Hire', text: 'Requests, JDs, posts, candidates, interviews, offers', to: HR_PAGES.manpower, icon: Briefcase },
    { title: 'Join and grow', text: 'Onboarding, TRP, training, scorecards, increments', to: HR_PAGES.onboarding, icon: Sprout },
    { title: 'Run', text: 'Attendance, leave, payroll, incentives', to: HR_PAGES.attendance, icon: Workflow },
    { title: 'Protect', text: 'Policies, letters, exits, grievances', to: HR_PAGES.policies, icon: ShieldCheck },
    { title: 'Culture', text: 'Values, rituals, kudos, pulse survey', to: HR_PAGES.culture, icon: HeartHandshake },
    ...(isHrAdminUser(user) ? [{ title: 'Understand', text: 'HR analytics and reports', to: HR_PAGES.reports, icon: LineChart }] : []),
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sage">HR system · {formatDay(data.today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-charcoal">HR Dashboard</h1>
          <p className="mt-1 text-sm text-charcoal/65">Today's work, the hiring journey and everything due.</p>
        </div>
        <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-charcoal/70">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-cardline bg-white px-3 py-1.5"><Clock3 size={13} aria-hidden="true" />{formatClock(office.shiftStart)} to {formatClock(office.shiftEnd)}</span>
          <span className={`rounded-full px-3 py-1.5 ${closedToday ? 'bg-[#D9B66F] font-semibold text-teal-950' : 'border border-cardline bg-white'}`}>{closedToday ? `Closed today (${WEEKDAYS[office.weeklyOff]})` : `Weekly off ${WEEKDAYS[office.weeklyOff]}`}</span>
        </p>
      </div>

      <section aria-label="Today">
        <p className="mb-2 ml-0.5 text-[11px] font-bold uppercase tracking-[0.12em] text-charcoal/50">Today</p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7">
          <TodayTile label={isHrAdminUser(user) ? 'HR checklist' : 'My checklist'} value={c.checklistTotal ? `${n(c.checklistDone)}/${n(c.checklistTotal)}` : '—'} sub={isHrAdminUser(user) ? 'HR team, today' : 'Daily duties'} to={isHrAdminUser(user) ? HR_PAGES.teamWork : HR_PAGES.myDay} tone={c.checklistTotal ? (c.checklistDone / c.checklistTotal >= 0.8 ? 'good' : c.checklistDone / c.checklistTotal >= 0.4 ? 'warn' : 'bad') : ''} />
          <TodayTile label="Attendance to mark" value={toMark} sub={toMark ? 'Mark before 11:00' : 'All marked'} to={`${HR_PAGES.attendance}?tab=today`} tone={toMark ? 'warn' : 'good'} />
          <TodayTile label="Candidate calls" value={c.callTarget ? `${n(c.callsToday)}/${c.callTarget}` : n(c.callsToday)} sub="Logged today" to={`${HR_PAGES.candidates}?tab=calls`} tone={c.callTarget ? (n(c.callsToday) >= c.callTarget ? 'good' : 'warn') : ''} />
          <TodayTile label="Follow-ups due" value={n(c.followUpsDue)} sub={c.followUpsDue ? 'Call them today' : 'None due'} to={`${HR_PAGES.candidates}?tab=followups`} tone={c.followUpsDue ? 'warn' : 'good'} />
          <TodayTile label="Interviews today" value={n(c.interviewsToday)} sub={c.interviewsToday ? 'Conduct and score' : 'None today'} to={HR_PAGES.interviews} tone={c.interviewsToday ? 'warn' : ''} />
          <TodayTile label="Leave waiting" value={n(c.leaveWaiting)} sub={c.leaveWaiting ? 'Decide within 24 hours' : 'Nothing waiting'} to={`${HR_PAGES.attendance}?tab=leave`} tone={c.leaveWaiting ? 'warn' : 'good'} />
          <TodayTile label="Floor rounds" value={c.roundsPercent == null ? '—' : `${c.roundsPercent}%`} sub="Every 30 minutes" to={HR_PAGES.rounds} tone={c.roundsPercent == null ? '' : c.roundsPercent >= 90 ? 'good' : c.roundsPercent >= 60 ? 'warn' : 'bad'} />
        </div>
      </section>

      <JourneyBar kind="hire" current="dashboard" />
      <JourneyBar kind="people" current="dashboard" />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={UsersRound} label="Active employees" value={n(c.active)} hint={`${n(c.probation)} on probation`} to={HR_PAGES.employees} />
        <StatTile icon={Briefcase} label="Open positions" value={n(c.openPositions)} hint={`${n(c.toApprove)} planned, not approved`} to={HR_PAGES.manpower} />
        <StatTile icon={UserSearch} label="Candidates in pipeline" value={n(c.activeCandidates)} hint={`${n(c.followUpsDue)} follow-ups due`} to={HR_PAGES.candidates} />
        <StatTile icon={CalendarClock} label="Interviews scheduled" value={n(c.interviewsScheduled)} hint={c.interviewsNotMarked ? `${c.interviewsNotMarked} not marked done` : 'From today on'} to={HR_PAGES.interviews} alert={n(c.interviewsNotMarked) > 0} />
        <StatTile icon={UserCheck} label="Present today" value={n(c.presentToday ?? c.markedToday)} hint={`${n(c.markedToday)} marked of ${n(c.expectedToday)}`} to={`${HR_PAGES.attendance}?tab=today`} />
        <StatTile icon={CalendarOff} label="Leave requests waiting" value={n(c.leaveWaiting)} hint="Decide within 24 hours" to={`${HR_PAGES.attendance}?tab=leave`} alert={n(c.leaveWaiting) > 0} />
        <StatTile icon={TrendingDown} label="Attrition, last 90 days" value={`${n(c.attrition)}%`} hint={`${n(c.exits90)} exits · ${n(c.attrition) <= 10 ? 'healthy' : 'high'}`} to={HR_PAGES.exits} alert={n(c.attrition) > 10} />
        <StatTile icon={MessageSquareWarning} label="Open cases" value={n(c.openGrievances)} hint="Grievances and conflicts" to={HR_PAGES.grievances} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="HR autopilot: due now" hint="Everything that needs HR today, collected from every page." action={<Badge tone={inbox.some((x) => x.tone === 'bad') ? 'danger' : inbox.length ? 'amber' : 'green'}>{inbox.length} item{inbox.length === 1 ? '' : 's'}</Badge>}>
          {inbox.length === 0 ? <Empty>Nothing due. Well done.</Empty> : (
            <ul className="space-y-2">
              {inbox.slice(0, 14).map((item, index) => (
                <li key={`${item.text}-${index}`} className={`flex flex-wrap items-center gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] ${item.tone === 'bad' ? 'border-[#EBC4BD] bg-[#FBECE9]' : item.tone === 'warn' ? 'border-[#F1D9B5] bg-[#FDF4E3]' : 'border-[#D8E3DC] bg-[#EFF4F0]'}`}>
                  <Badge tone={TONE_BADGE[item.tone] || 'default'}>{item.tone === 'bad' ? 'Overdue' : item.tone === 'warn' ? 'Due' : 'Info'}</Badge>
                  <span className="min-w-0 flex-1 text-charcoal">{item.text}</span>
                  {linkOf(item.link) && <Link to={linkOf(item.link)} className="shrink-0 rounded-md border border-cardline bg-white px-2.5 py-1 text-xs font-bold text-charcoal hover:border-sage/60">Open</Link>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Hiring funnel" action={<Link to={HR_PAGES.candidates} className="text-xs font-bold text-sage hover:text-charcoal">Candidates</Link>}>
          <ul className="space-y-2">
            {funnel.map((row) => (
              <li key={row.stage}>
                <div className="flex items-center justify-between text-[13px]"><span className="text-charcoal/80">{row.stage}</span><span className="font-semibold tabular-nums text-charcoal">{row.count}</span></div>
                <div className="mt-1 h-1.5 rounded-full bg-[#F1EBDD]"><div className="h-full rounded-full bg-teal-600" style={{ width: `${(row.count / maxStage) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel title="Where people come from" hint="HR does not type the staff list: it reads each business system's logins, live.">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {o.bySystem.map((system) => (
            <div key={system.key} className="flex items-center gap-3 rounded-xl border border-[#F0E8D8] bg-offwhite-100/60 px-3.5 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-teal-700 ring-1 ring-[#E8DFCB]"><Link2 size={16} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-charcoal">{system.name}</span><span className="block text-xs text-charcoal/55">Connected</span></span>
              <span className="font-display text-xl font-extrabold text-charcoal">{system.count}</span>
            </div>
          ))}
          <Link to={`${HR_PAGES.employees}?login=none`} className="flex items-center gap-3 rounded-xl border border-dashed border-cardline px-3.5 py-3 hover:border-sage/60">
            <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-charcoal">Without a login</span><span className="block text-xs text-charcoal/55">Added by HR</span></span>
            <span className="font-display text-xl font-extrabold text-charcoal">{o.withoutLogin}</span>
          </Link>
        </div>
      </Panel>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {areas.map(({ title, text, to, icon: Icon }) => (
          <Link key={title} to={to} className="group flex items-start gap-3 rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card transition hover:border-sage/60">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E9EFE9] text-teal-700"><Icon size={17} aria-hidden="true" /></span>
            <span className="min-w-0 flex-1"><span className="block font-display text-[15px] font-bold text-charcoal">{title}</span><span className="mt-0.5 block text-[13px] text-charcoal/60">{text}</span></span>
            <ArrowRight size={15} aria-hidden="true" className="mt-1 text-charcoal/30 transition group-hover:text-teal-700" />
          </Link>
        ))}
      </div>
      <p className="flex items-center gap-1.5 text-xs text-charcoal/45"><Compass size={12} aria-hidden="true" />Staff mark their own start and end time with Start day / End day on top of their panel; HR checks and corrects it in Attendance & Leave.</p>
    </div>
  );
}
