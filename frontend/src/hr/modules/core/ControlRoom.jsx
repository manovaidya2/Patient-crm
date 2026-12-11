import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, BadgeCheck, Crown, Gauge, LineChart, Settings2, ShieldCheck } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { formatMoney } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { Empty, Loading, Notice, Panel, TodayTile } from '../../components/HrUi.jsx';
import { linkOf } from './HrDashboard.jsx';

const n = (value) => Number(value || 0);
// A colour per kind of decision (the sample's dots).
const KIND = {
  request: { label: 'Hiring', dot: 'bg-[#3B7FA8]' }, payroll: { label: 'Payroll', dot: 'bg-[#2F7D55]' }, fnf: { label: 'Full and final', dot: 'bg-[#D9A441]' },
  increment: { label: 'Increment', dot: 'bg-[#7A5BC4]' }, probation: { label: 'Probation', dot: 'bg-[#C0762F]' }, pip: { label: 'Performance', dot: 'bg-[#B42318]' },
};
const kindOf = (kind) => KIND[kind] || { label: 'Decision', dot: 'bg-charcoal/40' };

function Meter({ label, value, percent }) {
  const tone = percent == null ? 'bg-charcoal/20' : percent >= 85 ? 'bg-[#2F7D55]' : percent >= 60 ? 'bg-[#D9A441]' : 'bg-[#C2410C]';
  return (
    <div>
      <div className="flex justify-between text-[13px]"><span className="text-charcoal/75">{label}</span><span className="font-semibold tabular-nums text-charcoal">{value}</span></div>
      <div className="mt-1 h-1.5 rounded-full bg-[#F1EBDD]"><div className={`h-full rounded-full ${tone}`} style={{ width: `${percent == null ? 0 : Math.min(percent, 100)}%` }} /></div>
    </div>
  );
}

// Owner Control Room (Admin panel): what needs the owner's decision, how HR is doing today, and where the risks are.
export default function ControlRoom() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => api.get('/hr/control-room', { skipCache: true })
    .then(({ data: body }) => setData(body))
    .catch((err) => setError(errorText(err, 'The Control Room could not be loaded. Check the connection and reload.'))), []);
  useEffect(() => { load(); }, [load]);

  const decide = async (item, path, word) => {
    setBusy(`${item.kind}-${item.id}`); setError(''); setNotice('');
    try {
      await api.post(path.replace(/^\/api/, ''));
      setNotice(`${word}: ${item.title}`);
      await load();
    } catch (err) { setError(errorText(err, 'This could not be saved. Open it and decide there.')); } finally { setBusy(''); }
  };

  if (!data && error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading the Control Room...</Loading>;
  const { approvals, counts: c, discipline: d, redFlags } = data;
  const tools = [
    { to: HR_PAGES.approvals, icon: BadgeCheck, title: 'Approvals', text: 'Every decision waiting, and every one taken' },
    { to: HR_PAGES.teamWork, icon: Gauge, title: 'HR Team Work', text: 'What each HR person did today' },
    { to: HR_PAGES.hiringControl, icon: LineChart, title: 'Hiring Control', text: 'Requests, ads and posts spend, offers' },
    { to: HR_PAGES.policyAdmin, icon: ShieldCheck, title: 'Policies & Grievances', text: 'Policies you own, every case incl. confidential' },
    { to: HR_PAGES.reports, icon: LineChart, title: 'HR Analytics & Reports', text: 'Hiring speed, offer acceptance, cost per hire, weekly report' },
    { to: HR_PAGES.scorecard, icon: Gauge, title: 'HR Scorecard', text: 'KRAs, KPIs and checklist score of the HR role' },
    { to: HR_PAGES.settings, icon: Settings2, title: 'HR Settings', text: 'Timing, leave, hiring thresholds, payroll rules' },
    { to: HR_PAGES.activity, icon: Activity, title: 'Activity Log', text: 'Who changed what, and when' },
    { to: HR_PAGES.access, icon: ShieldCheck, title: 'Roles & Access', text: 'HR logins and what each level can open' },
  ];

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-5 rounded-2xl bg-teal-950 p-5 text-offwhite-100 sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#D9B66F]"><Crown size={13} aria-hidden="true" />Admin panel</p>
          <h1 className="mt-1.5 font-display text-[26px] font-extrabold leading-tight tracking-tight">Admin Home</h1>
          <p className="mt-1 text-sm text-teal-100/75">Owner Control Room: what needs your decision, how HR is doing today, and where the risks are.</p>
        </div>
        <div className="flex items-end gap-2.5"><span className="font-display text-6xl font-extrabold leading-none">{approvals.length}</span><span className="pb-1.5 text-sm leading-snug text-teal-100/75">waiting<br />for you</span></div>
      </section>

      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
        <TodayTile label="Headcount" value={n(c.active)} sub={`${n(c.probation)} probation · ${n(c.notice)} notice`} to={HR_PAGES.employees} />
        <TodayTile label="Open positions" value={n(c.openPositions)} sub={`${n(c.toApprove)} to approve`} to={HR_PAGES.manpower} tone={c.toApprove ? 'warn' : ''} />
        <TodayTile label="Candidates active" value={n(c.activeCandidates)} sub="In the pipeline" to={HR_PAGES.candidates} />
        <TodayTile label={`Payroll ${c.payrollMonth || ''}`.trim()} value={c.payrollNet ? formatMoney(c.payrollNet) : '—'} sub={c.payrollStatus || 'Not started'} to={HR_PAGES.payroll} tone={c.payrollStatus === 'Verified' ? 'warn' : ''} />
        <TodayTile label="Attrition, 90 days" value={`${n(c.attrition)}%`} sub={`${n(c.exits90)} exits`} to={HR_PAGES.exits} tone={n(c.attrition) > 10 ? 'bad' : 'good'} />
        <TodayTile label="Open grievances" value={n(c.openGrievances)} sub="Confidential cases" to={HR_PAGES.grievances} tone={c.grievancesPastDue ? 'bad' : ''} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Waiting for your approval" action={<Link to={HR_PAGES.approvals} className="text-xs font-bold text-sage hover:text-charcoal">All approvals ({approvals.length})</Link>}>
          {approvals.length === 0 ? <Empty>Nothing waiting. HR is up to date.</Empty> : (
            <ul className="divide-y divide-[#F0E8D8]">
              {approvals.map((item) => {
                const key = `${item.kind}-${item.id}`;
                const kind = kindOf(item.kind);
                return (
                  <li key={key} className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center">
                    <span className="flex min-w-0 flex-1 items-start gap-2.5">
                      <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${kind.dot}`} aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-charcoal">{item.title}</span>
                        <span className="block text-xs text-charcoal/60">{kind.label}{item.detail ? ` · ${item.detail}` : ''}</span>
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-2">
                      {item.approvePath && <Button size="sm" disabled={busy === key} onClick={() => decide(item, item.approvePath, 'Approved')}>{busy === key ? 'Saving...' : 'Approve'}</Button>}
                      {item.rejectPath && <Link to={`${HR_PAGES.approvals}?tab=${item.kind}`}><Button size="sm" variant="outline">Reject…</Button></Link>}
                      {linkOf(item.link) && <Link to={linkOf(item.link)}><Button size="sm" variant="outline">Review</Button></Link>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="HR discipline today" action={<Link to={HR_PAGES.scorecard} className="text-xs font-bold text-sage hover:text-charcoal">Scorecard</Link>}>
          <div className="space-y-3">
            <Meter label="Checklist" value={d.checklistTotal ? `${n(d.checklistDone)}/${n(d.checklistTotal)}` : '—'} percent={d.checklistTotal ? Math.round((n(d.checklistDone) / d.checklistTotal) * 100) : null} />
            <Meter label="Floor rounds" value={d.roundsPercent == null ? '—' : `${d.roundsPercent}%`} percent={d.roundsPercent ?? null} />
            <Meter label="Surprise checks answered" value={d.checksPercent == null ? '—' : `${d.checksPercent}%`} percent={d.checksPercent ?? null} />
            <div className="flex items-center justify-between text-[13px]"><span className="text-charcoal/75">End-of-day report</span><Badge tone={d.eodSubmitted ? 'green' : 'amber'}>{d.eodSubmitted ? 'Submitted' : 'Not yet'}</Badge></div>
            <div className="flex items-center justify-between text-[13px]"><span className="text-charcoal/75">Overdue items in HR inbox</span><Badge tone={redFlags.length ? 'danger' : 'green'}>{redFlags.length}</Badge></div>
          </div>
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Red flags" action={<Badge tone={redFlags.length ? 'danger' : 'green'}>{redFlags.length}</Badge>}>
          {redFlags.length === 0 ? <Empty>No red flags.</Empty> : (
            <ul className="space-y-2">
              {redFlags.slice(0, 8).map((item, index) => (
                <li key={`${item.text}-${index}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-[#EBC4BD] bg-[#FBECE9] px-3 py-2.5 text-[13px]">
                  <span className="min-w-0 flex-1 text-charcoal">{item.text}</span>
                  {linkOf(item.link) && <Link to={linkOf(item.link)} className="rounded-md border border-cardline bg-white px-2.5 py-1 text-xs font-bold">Open</Link>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Admin tools">
          <div className="grid gap-2 sm:grid-cols-2">
            {tools.map(({ to, icon: Icon, title, text }) => (
              <Link key={to} to={to} className="flex items-start gap-2.5 rounded-xl border border-[#F0E8D8] p-3 transition hover:border-sage/60 hover:bg-offwhite-100/60">
                <Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-teal-700" />
                <span className="min-w-0"><span className="block text-[13px] font-bold text-charcoal">{title}</span><span className="block text-xs text-charcoal/55">{text}</span></span>
              </Link>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
