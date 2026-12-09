import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, Clock3, FileWarning, Hourglass, Link2, PartyPopper, UserPlus, UserRoundX, UsersRound } from 'lucide-react';
import api from '../../api/axios.js';
import { HR_HOME, WEEKDAYS, formatClock, formatDay } from '../constants.js';
import { errorText } from '../useHr.js';
import { Avatar, Empty, Loading, Notice, Panel, Progress, StatTile } from '../components/HrUi.jsx';

const personPath = (id) => `${HR_HOME}/employees/${id}`;
const daysLeftText = (days) => (days < 0 ? `${-days} day${days === -1 ? '' : 's'} overdue` : days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`);

// A named count with a bar, longest first (one hue: the bar length carries the number, the label names it).
function BarList({ rows, total }) {
  const max = Math.max(...rows.map((row) => row.count), 1);
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.name} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3" title={`${row.name}: ${row.count} of ${total}`}>
          <span className="truncate text-[13px] text-charcoal">{row.name}</span>
          <span className="h-2 rounded-full bg-[#F1EBDD]"><span className="block h-full rounded-full bg-teal-600" style={{ width: `${(row.count / max) * 100}%` }} /></span>
          <span className="w-6 text-right text-[13px] font-semibold tabular-nums text-charcoal">{row.count}</span>
        </li>
      ))}
    </ul>
  );
}

const PersonRow = ({ person, children, aside }) => (
  <li>
    <Link to={personPath(person.id)} className="flex items-center gap-3 rounded-lg px-2 py-2 transition hover:bg-offwhite-100">
      <Avatar name={person.name} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-charcoal">{person.name}</span>
        <span className="block truncate text-xs text-charcoal/55">{children}</span>
      </span>
      {aside}
    </Link>
  </li>
);

// HR's home: how many people there are, where they come from, and what HR should look at today.
export default function HrDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    api.get('/hr/overview', { skipCache: true })
      .then(({ data: body }) => { if (live) setData(body); })
      .catch((err) => { if (live) setError(errorText(err, 'The HR Dashboard could not be loaded. Check the connection and reload.')); });
    return () => { live = false; };
  }, []);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading the HR Dashboard...</Loading>;
  const { overview: o, office } = data;
  const todayText = formatDay(o.today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const closedToday = new Date(`${o.today}T00:00:00`).getDay() === office.weeklyOff;
  const attention = o.loginOffButWorking.length + o.incomplete.length;

  return (
    <div className="space-y-5">
      {/* The headline: who is working today, under the office's rules. */}
      <section className="overflow-hidden rounded-2xl bg-teal-950 text-offwhite-100">
        <div className="flex flex-col gap-6 p-5 sm:p-7 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#D9B66F]">HR system · {todayText}</p>
            <h1 className="mt-2 font-display text-[26px] font-extrabold leading-tight tracking-tight sm:text-3xl">People at Manovaidya</h1>
            <div className="mt-5 flex items-end gap-3">
              <span className="font-display text-6xl font-extrabold leading-none tracking-tight">{o.headcount}</span>
              <span className="pb-1.5 text-sm leading-snug text-teal-100/75">people working<br />across {o.bySystem.filter((system) => system.count > 0).length || 1} system{o.bySystem.filter((system) => system.count > 0).length > 1 ? 's' : ''}</span>
            </div>
          </div>
          <div className="flex flex-col gap-3 lg:items-end">
            <ul className="flex flex-wrap gap-2 text-[12.5px] lg:justify-end">
              <li className="flex items-center gap-1.5 rounded-full bg-teal-800/70 px-3 py-1.5"><Clock3 size={13} aria-hidden="true" className="text-[#D9B66F]" />{formatClock(office.shiftStart)} to {formatClock(office.shiftEnd)}</li>
              <li className="rounded-full bg-teal-800/70 px-3 py-1.5">Grace {office.graceMinutes} min</li>
              <li className={`rounded-full px-3 py-1.5 ${closedToday ? 'bg-[#D9B66F] font-semibold text-teal-950' : 'bg-teal-800/70'}`}>{closedToday ? `Closed today (${WEEKDAYS[office.weeklyOff]})` : `Weekly off ${WEEKDAYS[office.weeklyOff]}`}</li>
            </ul>
            <Link to={`${HR_HOME}/employees`} className="inline-flex items-center gap-2 self-start rounded-[10px] bg-offwhite-100 px-4 py-2.5 text-[13px] font-bold text-teal-950 transition hover:bg-white lg:self-end">Open Employees<ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="On probation" value={o.onProbation} icon={Hourglass} hint={o.probationEnding.length ? `${o.probationEnding.length} review${o.probationEnding.length === 1 ? '' : 's'} due within 30 days` : `Probation is ${office.probationDays} days`} to={`${HR_HOME}/employees?status=probation`} />
        <StatTile label="Joined in the last 30 days" value={o.joinedLast30.length} icon={UserPlus} hint={o.joinedLast30.length ? o.joinedLast30.slice(0, 2).map((p) => p.name).join(', ') + (o.joinedLast30.length > 2 ? ` +${o.joinedLast30.length - 2}` : '') : 'By joining date'} />
        <StatTile label="Profiles to complete" value={o.incomplete.length} icon={FileWarning} alert={o.incomplete.length > 0} hint={o.incomplete.length ? 'Joining date, contact, emergency contact ...' : 'Every profile is complete'} to={`${HR_HOME}/employees?profile=incomplete`} />
        <StatTile label="Working without a login" value={o.withoutLogin} icon={UsersRound} hint="Staff HR added by hand" to={`${HR_HOME}/employees?login=none`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="People by department" hint="Everyone working today. A department comes from the person's role until HR changes it.">
          {o.byDepartment.length ? <BarList rows={o.byDepartment} total={o.headcount} /> : <Empty>No one yet. People show here as soon as they have a login in a connected system.</Empty>}
        </Panel>

        <Panel title="Where people come from" hint="HR does not type the staff list. It reads each business system's logins.">
          <ul className="space-y-2.5">
            {o.bySystem.map((system) => (
              <li key={system.key} className="flex items-center gap-3 rounded-xl border border-[#F0E8D8] bg-offwhite-100/60 px-3.5 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-teal-700 ring-1 ring-[#E8DFCB]"><Link2 size={16} aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-charcoal">{system.name}</span>
                  <span className="block text-xs text-charcoal/55">Connected · logins fetched live</span>
                </span>
                <span className="text-right"><span className="block font-display text-xl font-extrabold leading-none text-charcoal">{system.count}</span><span className="text-[11px] text-charcoal/50">people</span></span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-charcoal/55">When a new system is built (Marketing, Sales ...), its people join this list on their own. Staff who work without a login are added in Employees.</p>
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Needs your attention" hint={attention ? 'Open a person to fill what is missing.' : undefined}
          action={o.incomplete.length > 6 ? <Link to={`${HR_HOME}/employees?profile=incomplete`} className="text-xs font-bold text-sage hover:text-charcoal">See all {o.incomplete.length}</Link> : null}>
          {!attention && <Empty>Nothing is waiting. Every profile is complete.</Empty>}
          {attention > 0 && (
            <ul className="-mx-2 space-y-0.5">
              {o.loginOffButWorking.map((person) => (
                <PersonRow key={`off-${person.id}`} person={person} aside={<UserRoundX size={16} aria-hidden="true" className="shrink-0 text-[#C2410C]" />}>
                  <span className="font-semibold text-[#C2410C]">Login is switched off</span>, but HR still shows them as working
                </PersonRow>
              ))}
              {o.incomplete.slice(0, 6).map((person) => (
                <PersonRow key={person.id} person={person} aside={<Progress percent={person.percent} className="w-24 shrink-0" />}>
                  {person.started ? 'Missing' : 'Not started'}: {person.missing.join(', ')}
                </PersonRow>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Coming up" hint="Probation reviews in the next 30 days and holidays in the next 60.">
          {!o.probationEnding.length && !o.upcomingHolidays.length && <Empty>Nothing in the coming weeks. Add the holiday list in HR Settings.</Empty>}
          {o.probationEnding.length > 0 && (
            <ul className="-mx-2 space-y-0.5">
              {o.probationEnding.map((person) => (
                <PersonRow key={person.id} person={person} aside={<span className={`shrink-0 text-xs font-semibold ${person.daysLeft <= 7 ? 'text-[#C2410C]' : 'text-charcoal/60'}`}>{daysLeftText(person.daysLeft)}</span>}>
                  Probation ends {formatDay(person.date)} · {person.designation || person.department}
                </PersonRow>
              ))}
            </ul>
          )}
          {o.upcomingHolidays.length > 0 && (
            <ul className={`space-y-2 ${o.probationEnding.length ? 'mt-3 border-t border-[#F0E8D8] pt-3' : ''}`}>
              {o.upcomingHolidays.map((holiday) => (
                <li key={holiday.date} className="flex items-center gap-3 text-sm">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F3E7CF] text-[#6B4E16]"><PartyPopper size={15} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1 truncate font-semibold text-charcoal">{holiday.name}</span>
                  <span className="flex shrink-0 items-center gap-1.5 text-xs text-charcoal/60"><CalendarDays size={13} aria-hidden="true" />{formatDay(holiday.date, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
