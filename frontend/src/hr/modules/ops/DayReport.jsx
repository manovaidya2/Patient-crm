import { CheckCircle2, Circle } from 'lucide-react';
import { when } from './opsUi.jsx';

const tone = (percent) => (percent >= 80 ? 'bg-[#2F7D55]' : percent >= 40 ? 'bg-[#D9A441]' : 'bg-[#C2410C]');
const clock = (at) => (at ? new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
const AREA = { 'my-day': 'My Day', attendance: 'Attendance & Leave', candidates: 'Candidates', hiring: 'Hiring', interviews: 'Interviews', offers: 'Offers', rounds: 'Floor Rounds', employees: 'Employees', payroll: 'Payroll', joining: 'Onboarding', policy: 'Policies & exit', settings: 'HR Settings' };
const areaName = (area) => AREA[area] || (area ? area.charAt(0).toUpperCase() + area.slice(1).replace(/-/g, ' ') : 'Other');

function Stat({ label, value, percent, sub }) {
  return (
    <div className="min-w-0 rounded-lg border border-[#EDE5D3] bg-white px-3 py-2.5">
      <p className="truncate text-[11.5px] font-semibold text-charcoal/60">{label}</p>
      <p className="mt-0.5 font-display text-xl font-extrabold leading-none tabular-nums text-charcoal">{value}{percent !== undefined && <span className="ml-1.5 text-[12px] font-bold text-charcoal/55">{percent}%</span>}</p>
      {percent !== undefined && <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[#EFE8D8]"><span className={`block h-full rounded-full ${tone(percent)}`} style={{ width: `${Math.min(100, percent)}%` }} /></span>}
      {sub && <p className="mt-1 truncate text-[11px] text-charcoal/55">{sub}</p>}
    </div>
  );
}
const Head = ({ children }) => <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-sage">{children}</p>;
const Fold = ({ title, children }) => (
  <details className="rounded-lg border border-[#EDE5D3] bg-white px-3 py-2 text-[12.5px]">
    <summary className="cursor-pointer font-semibold text-charcoal">{title}</summary>
    <div className="mt-2">{children}</div>
  </details>
);

// The day of one HR person as the system counted it: checklist, attendance register, floor rounds, hiring calls,
// assigned tasks and the actions done in the CRM. Built live before the end-of-day report is sent, and kept with it.
export default function DayReport({ report }) {
  if (!report) return null;
  const { checklist: c, attendance: a, rounds: r, calls, assigned, activity } = report;
  const areas = [...new Set((activity?.groups || []).map((g) => g.area))];
  return (
    <div className="space-y-3.5 text-[13px] text-charcoal">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat label="Checklist of the day" value={`${c.done}/${c.total}`} percent={c.percent} sub={`By hand ${c.byHand.done}/${c.byHand.total} · by system ${c.bySystem.done}/${c.bySystem.total}`} />
        {a && <Stat label="Attendance marked" value={`${a.marked}/${a.expected}`} percent={a.percent} sub={`${a.present} present · ${a.absent} absent · ${a.onLeave} on leave`} />}
        <Stat label="Floor rounds" value={`${r.done}/${r.total}`} percent={r.percent} sub={`${r.missed} missed · needs ${r.target}`} />
        <Stat label="Hiring calls" value={`${calls.done}/${calls.target}`} percent={calls.percent} sub="Calls logged on candidates" />
        <Stat label="Assigned tasks" value={assigned.open} sub={`${assigned.inProgress} in progress · ${assigned.doneToday} done today · ${assigned.overdue} overdue`} />
        <Stat label="Actions in the CRM" value={activity.total} sub={activity.first ? `${clock(activity.first)} to ${clock(activity.last)}` : 'Nothing logged'} />
      </div>

      <div>
        <Head>Checklist by part of the day</Head>
        <ul className="space-y-1.5">
          {c.groups.map((g) => (
            <li key={g.group} className="flex items-center gap-3">
              <span className="w-44 shrink-0 truncate text-[12.5px] text-charcoal/75">{g.group}</span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EFE8D8]"><span className={`block h-full rounded-full ${tone(g.percent)}`} style={{ width: `${g.percent}%` }} /></span>
              <span className="w-20 shrink-0 text-right text-[12.5px] font-semibold tabular-nums">{g.done}/{g.total} · {g.percent}%</span>
            </li>
          ))}
          <li className="pt-0.5 text-[12px] text-charcoal/60">Weekly tasks {c.week.done}/{c.week.total} ({c.week.percent}%) · monthly tasks {c.month.done}/{c.month.total} ({c.month.percent}%)</li>
        </ul>
      </div>

      {a && (
        <div>
          <Head>Attendance register of the day</Head>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
            {[['Expected', a.expected], ['On time', a.onTime], ['Short leave', a.shortLeave], ['Half day', a.halfDay], ['Absent', a.absent], ['On leave', a.onLeave], ['Not marked', a.notMarked], ['Day not ended yet', a.stillWorking], ['Set by hand', a.byHand]].map(([label, n]) => <span key={label}>{label} <b className="tabular-nums">{n ?? 0}</b></span>)}
          </p>
        </div>
      )}

      <div>
        <Head>Checked by the system</Head>
        <ul className="space-y-1">
          {report.checks.map((k) => (
            <li key={k.key} className="flex items-start gap-2 text-[12.5px]">
              {k.done ? <CheckCircle2 size={15} className="mt-px shrink-0 text-[#2F7D55]" aria-hidden="true" /> : <Circle size={15} className="mt-px shrink-0 text-charcoal/35" aria-hidden="true" />}
              <span><b>{k.name}</b>: {k.done ? 'done' : 'not done'}{k.now ? ` · ${k.now}` : ''}</span>
            </li>
          ))}
        </ul>
      </div>

      {assigned.items.length > 0 && (
        <div>
          <Head>Assigned tasks</Head>
          <ul className="space-y-1.5">
            {assigned.items.map((t, index) => (
              <li key={`${t.text}-${index}`} className="flex items-start gap-3 text-[12.5px]">
                <span className={`mt-0.5 w-11 shrink-0 rounded-md px-1 py-0.5 text-center text-[11.5px] font-bold tabular-nums ${t.state === 'done' ? 'bg-[#E6F2EA] text-[#1F6B41]' : t.state === 'in_progress' ? 'bg-[#FBF0DC] text-[#7C5B2E]' : 'bg-[#F3EEE2] text-charcoal/60'}`}>{t.progress}%</span>
                <span className="min-w-0"><span className="block">{t.text}{t.overdue && <b className="ml-1.5 text-[#9F1D1D]">overdue</b>}</span>{(t.note || t.updatedAt) && <span className="block text-charcoal/60">{t.updatedAt ? `${when(t.updatedAt)}${t.note ? ': ' : ''}` : ''}{t.note}</span>}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {activity.groups.length > 0 && (
        <div>
          <Head>Work done in the CRM (from the Activity Log)</Head>
          <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {areas.map((area) => (
              <li key={area} className="text-[12.5px]"><b>{areaName(area)}</b>: {activity.groups.filter((g) => g.area === area).map((g) => `${g.action} × ${g.n}`).join(', ')}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <Fold title={`Ticked today (${report.ticks.length})`}>
          {report.ticks.length === 0 ? <p className="text-charcoal/55">Nothing ticked.</p> : (
            <ol className="space-y-1.5">{report.ticks.map((t, index) => <li key={`${t.at}-${index}`} className="flex gap-2"><span className="w-16 shrink-0 tabular-nums text-charcoal/50">{clock(t.at)}</span><span className="min-w-0">{t.text}{t.bySystem && <span className="ml-1 font-semibold text-teal-700">(by system)</span>}{t.note && <span className="block text-charcoal/60">{t.note}</span>}</span></li>)}</ol>
          )}
        </Fold>
        <Fold title={`Not done (${c.notDone.length})`}>
          {c.notDone.length === 0 ? <p className="text-charcoal/55">Everything was done.</p> : <ul className="list-disc space-y-1 pl-4">{c.notDone.map((t, index) => <li key={`${t.text}-${index}`}>{t.text} <span className="text-charcoal/50">({t.group}{t.system ? ', system check' : ''})</span></li>)}</ul>}
        </Fold>
      </div>
      <p className="text-[11.5px] text-charcoal/50">Counted by the system {when(report.builtAt)}. These numbers are read from the CRM; they are not typed by the person.</p>
    </div>
  );
}
