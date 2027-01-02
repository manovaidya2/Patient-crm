import { useEffect, useMemo, useState } from 'react';
import { Copy, LineChart } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { formatDay, formatMoney } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { DataTable, Loading, Notice, PageHeader, Panel, StatTile, Tabs } from '../../components/HrUi.jsx';

const n = (value) => Number(value || 0);
const show = (value, suffix = '') => (value === null || value === undefined ? '—' : `${value}${suffix}`);

// The weekly / monthly HR report as plain text, ready to paste in WhatsApp or email.
const reportText = (kind, data) => {
  const a = data.analytics; const c = data.counts;
  return [
    `MANOVAIDYA HR REPORT (${kind === 'm' ? 'Monthly' : 'Weekly'})`,
    formatDay(data.today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    '',
    `Headcount: ${a.headcount} (probation ${n(c.probation)}, notice ${n(c.notice)})`,
    `Open positions: ${n(c.openPositions)}`,
    `Candidates in pipeline: ${n(c.activeCandidates)}; interviews scheduled ${n(c.interviewsScheduled)}; hires ${a.hires}`,
    `Attendance today: ${n(c.markedToday)} marked of ${n(c.expectedToday)}`,
    `Leave pending: ${n(c.leaveWaiting)}`,
    `Payroll ${c.payrollMonth || ''}: ${c.payrollStatus || 'Not started'}`,
    `Open exit cases: ${n(c.openExits)}`,
    `Open grievances: ${n(c.openGrievances)}`,
    `Attrition, last 90 days: ${n(a.attrition)}% (${n(a.exits90)} exits)`,
    '',
    'Due now:',
    ...(data.inbox.length ? data.inbox.slice(0, 8).map((item) => `- ${item.text}`) : ['- Nothing']),
  ].join('\n');
};

// What the system does by itself (the sample's autopilot rules), and where each one works now.
const RULES = [
  ['New candidate added', 'Follow-up due the next day', 'Working now (HR inbox)'],
  ['Interview today or not marked done', 'Reminder on the HR Dashboard', 'Working now'],
  ['Offer accepted', 'One click makes the HR record (and the login, if asked) and starts the TRP', 'Working now'],
  ['TRP ends', 'Decision due with the scorecard', 'Working now'],
  ['Probation reaches its review days', 'Review due', 'Working now'],
  ['Leave request waiting', 'Shows as due until HR decides', 'Working now'],
  ['Leave approved for someone with a login', 'Their leave shows in Operation (Care Schedule)', 'Working now'],
  ['Resignation received', 'Acknowledge within 24 hours; exit checklist', 'Working now'],
  ['Exit closed', 'HR Admin can switch the login off in its system', 'Working now'],
  ['Payroll verified', 'Waits in the Owner Control Room for approval', 'Working now'],
  ['Birthday or work anniversary', 'Reminder to wish', 'Working now'],
  ['Staff press Start day, Start lunch and End day on their panel', 'Attendance fills itself: on time, Short leave or Half day by the rules in HR Settings, with the hours worked', 'Working now'],
  ['Automatic WhatsApp or email to candidates and staff', 'Needs a connection', 'Planned'],
];

// HR Analytics & Reports (Admin panel).
export default function Reports() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'analytics';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('w');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    api.get('/hr/reports', { skipCache: true })
      .then(({ data: body }) => { if (live) setData(body); })
      .catch((err) => { if (live) setError(errorText(err, 'HR reports could not be loaded. Check the connection and reload.')); });
    return () => { live = false; };
  }, []);
  const text = useMemo(() => (data ? reportText(kind, data) : ''), [kind, data]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading HR reports...</Loading>;
  const a = data.analytics;
  const maxDept = Math.max(1, ...a.departments.map((d) => d.count));
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); } };

  return (
    <div className="space-y-5">
      <PageHeader title="HR Analytics & Reports" icon={LineChart} eyebrow="Admin panel">How hiring, people and HR work are going, and a report to share.</PageHeader>
      <Tabs value={tab} onChange={(key) => setParams({ tab: key }, { replace: true })} tabs={[{ key: 'analytics', label: 'Analytics' }, { key: 'report', label: 'Reports' }, { key: 'auto', label: 'Autopilot rules' }]} />

      {tab === 'analytics' && <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Headcount" value={a.headcount} hint={`${a.departments.length} departments`} />
          <StatTile label="Time to hire" value={show(a.timeToHireDays, ' days')} hint="From first contact to joining" />
          <StatTile label="Offer acceptance" value={show(a.offerAcceptance, '%')} hint={`${a.offersDecided} decided`} />
          <StatTile label="TRP selection rate" value={show(a.trpSelectionRate, '%')} hint={`${n(a.trpDecided)} decided`} />
          <StatTile label="Cost per hire" value={a.costPerHire ? formatMoney(a.costPerHire) : '—'} hint={`Posting spend ${formatMoney(a.postingSpend)}`} />
          <StatTile label="Payroll cost" value={a.payrollCost ? formatMoney(a.payrollCost) : '—'} hint="This month, once approved" />
          <StatTile label="Open cases" value={n(a.openGrievances ?? data.counts.openGrievances)} hint="Grievances" />
          <StatTile label="Policies acknowledged" value={show(a.policiesAcknowledged, '%')} hint="Across all employees" />
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Headcount by department">
            <ul className="space-y-2.5">
              {a.departments.map((row) => (
                <li key={row.name} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-[13px]">
                  <span className="truncate text-charcoal">{row.name}</span>
                  <span className="h-2 rounded-full bg-[#F1EBDD]"><span className="block h-full rounded-full bg-teal-600" style={{ width: `${(row.count / maxDept) * 100}%` }} /></span>
                  <span className="w-6 text-right font-semibold tabular-nums">{row.count}</span>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Hiring funnel">
            <DataTable columns={[{ key: 'stage', label: 'Stage' }, { key: 'count', label: 'Candidates', align: 'right' }]} rows={data.funnel.filter((row) => row.stage !== 'Hold')} rowKey={(row) => row.stage} />
          </Panel>
        </div>
      </>}

      {tab === 'report' && (
        <Panel title="Report to share" action={<span className="flex gap-2">
          <select aria-label="Report period" className="rounded-lg border border-cardline bg-white px-2.5 py-1.5 text-xs" value={kind} onChange={(e) => setKind(e.target.value)}><option value="w">Weekly</option><option value="m">Monthly</option></select>
          <Button size="sm" variant="outline" onClick={copy}><Copy size={13} />{copied ? 'Copied' : 'Copy'}</Button>
        </span>}>
          <pre className="whitespace-pre-wrap rounded-xl bg-offwhite-100 p-4 font-body text-[13px] leading-relaxed text-charcoal">{text}</pre>
        </Panel>
      )}

      {tab === 'auto' && (
        <Panel title="HR autopilot rules" hint="What the system does by itself.">
          <DataTable rowKey={(row) => row[0]} rows={RULES} columns={[
            { key: 'when', label: 'When', render: (row) => row[0] },
            { key: 'does', label: 'The system does', render: (row) => row[1] },
            { key: 'status', label: 'Status', render: (row) => <Badge tone={row[2].startsWith('Working') ? 'green' : 'teal'}>{row[2]}</Badge> },
          ]} />
        </Panel>
      )}
    </div>
  );
}
