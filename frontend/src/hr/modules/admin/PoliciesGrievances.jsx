import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Lock, Scale } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import { formatDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { DataTable, Loading, Notice, PageHeader, Panel, StatTile, Tabs } from '../../components/HrUi.jsx';

const SEVERITY_TONE = { Critical: 'danger', High: 'orange', Medium: 'amber', Low: 'default' };

// Policies & Grievances (Admin panel): the policies you own (versions and who has accepted them) and every grievance,
// the confidential ones too. Writing and publishing a policy, and working a case, happen on their full pages.
export default function PoliciesGrievances() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'policies';
  const [policies, setPolicies] = useState(null);
  const [cases, setCases] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    Promise.all([api.get('/hr/policy/policies', { skipCache: true }), api.get('/hr/policy/grievances', { skipCache: true })])
      .then(([p, g]) => { if (live) { setPolicies(p.data); setCases(g.data); } })
      .catch((err) => { if (live) setError(errorText(err, 'Policies and grievances could not be loaded.')); });
    return () => { live = false; };
  }, []);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!policies || !cases) return <Loading>Loading...</Loading>;
  const live = policies.policies.filter((p) => p.isActive);
  const pendingAcks = live.reduce((sum, p) => sum + (p.total - p.acknowledged), 0);
  const open = cases.cases.filter((c) => !['Resolved', 'Closed'].includes(c.status));

  return (
    <div className="space-y-5">
      <PageHeader title="Policies & Grievances" icon={Scale} eyebrow="Admin panel">The rules you own and the complaints you must settle. Write or publish a new version on Policies; work a case on Grievances.</PageHeader>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Policies in force" value={live.length} hint={`${policies.policies.length - live.length} archived`} to={HR_PAGES.policies} />
        <StatTile label="Acceptances pending" value={pendingAcks} hint="People × policies not yet accepted" to={`${HR_PAGES.policies}?tab=acks`} alert={pendingAcks > 0} />
        <StatTile label="Open grievances" value={cases.kpis.open} hint={`${cases.kpis.pastSla} past the deadline`} to={HR_PAGES.grievances} alert={cases.kpis.pastSla > 0} />
        <StatTile label="Resolved in 90 days" value={cases.kpis.resolved90} hint={`${cases.kpis.suggestions} suggestions in all`} />
      </div>
      <Tabs value={tab} onChange={(key) => setParams(key === 'policies' ? {} : { tab: key }, { replace: true })} tabs={[{ key: 'policies', label: 'Policies', count: live.length }, { key: 'grievances', label: 'Grievances', count: open.length, alert: cases.kpis.pastSla > 0 }]} />

      {tab === 'policies' && (
        <Panel title="Policies" action={<Link to={HR_PAGES.policies}><Button size="sm">Write or publish</Button></Link>}>
          <DataTable rows={policies.policies} empty="No policy yet." columns={[
            { key: 'title', label: 'Policy', render: (p) => <span><b className="block">{p.title}</b><span className="text-xs text-charcoal/55">{p.category}</span></span> },
            { key: 'version', label: 'Version', render: (p) => `v${p.version}${p.effectiveFrom ? ` · from ${formatDay(p.effectiveFrom)}` : ''}` },
            { key: 'acks', label: 'Accepted', render: (p) => <span className={p.acknowledged < p.total ? 'font-semibold text-[#8A5A12]' : 'text-[#1F6B41]'}>{p.acknowledged}/{p.total}</span> },
            { key: 'state', label: 'State', render: (p) => <Badge tone={p.isActive ? 'green' : 'inactive'}>{p.isActive ? 'In force' : 'Archived'}</Badge> },
            { key: 'by', label: 'Last change', render: (p) => <span className="text-xs text-charcoal/60">{p.updatedByName || '—'}</span> },
          ]} />
        </Panel>
      )}

      {tab === 'grievances' && (
        <Panel title="Grievances" hint="Confidential (harassment) cases show here only for you and the Super Admin." action={<Link to={HR_PAGES.grievances}><Button size="sm">Open Grievances</Button></Link>}>
          <DataTable rows={cases.cases} empty="No grievance yet." columns={[
            { key: 'type', label: 'Case', render: (c) => <span><b className="flex items-center gap-1.5">{c.restricted && <Lock size={12} aria-label="Confidential" className="text-[#9F1D1D]" />}{c.type}</b><span className="text-xs text-charcoal/55">{formatDay(c.date)} · {c.raisedByName}{c.againstName ? ` about ${c.againstName}` : ''}</span></span> },
            { key: 'severity', label: 'Severity', render: (c) => <Badge tone={SEVERITY_TONE[c.severity] || 'default'}>{c.severity}</Badge> },
            { key: 'assigned', label: 'With', render: (c) => c.assignedToName || '—' },
            { key: 'resolveBy', label: 'Resolve by', render: (c) => <span className={c.pastSla ? 'font-bold text-[#9F1D1D]' : ''}>{c.resolveBy ? formatDay(c.resolveBy) : '—'}</span> },
            { key: 'status', label: 'Status', render: (c) => <Badge tone={['Resolved', 'Closed'].includes(c.status) ? 'green' : c.pastSla ? 'danger' : 'amber'}>{c.status}</Badge> },
          ]} />
        </Panel>
      )}
    </div>
  );
}
