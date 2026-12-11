import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, IndianRupee, Megaphone, Target, UserCheck } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import { formatDay, formatMoney } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { DataTable, Loading, Notice, PageHeader, Panel, StatTile } from '../../components/HrUi.jsx';

const STATUS_TONE = { Planned: 'amber', Approved: 'teal', Open: 'teal', Filled: 'green', Live: 'green', Paused: 'default', Done: 'inactive' };
const show = (v, suffix = '') => (v === null || v === undefined ? '—' : `${v}${suffix}`);

// Hiring control (Admin panel): every request and how far its hiring has got, what posts and ads cost, and how
// offers end. Requests and ads are approved in Approvals.
export default function HiringControl() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    api.get('/hr/admin/hiring', { skipCache: true }).then(({ data: body }) => { if (live) setData(body); }).catch((err) => { if (live) setError(errorText(err, 'Hiring control could not be loaded.')); });
    return () => { live = false; };
  }, []);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading hiring...</Loading>;
  const waiting = data.requests.filter((r) => r.status === 'Planned').length + data.ads.filter((a) => a.status === 'Planned').length;

  return (
    <div className="space-y-5">
      <PageHeader title="Hiring Control" icon={Briefcase} eyebrow="Admin panel"
        actions={waiting > 0 && <Link to="/admin/hr/approvals?tab=request"><Button size="sm">{waiting} waiting for approval</Button></Link>}>
        Every hiring request and its pipeline, what job posts and ads cost, and how offers end.
      </PageHeader>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={IndianRupee} label="Hiring spend" value={formatMoney(data.spend.total)} hint={`Posts ${formatMoney(data.spend.posts)} · Ads ${formatMoney(data.spend.ads)}`} />
        <StatTile icon={UserCheck} label="Cost per hire" value={data.spend.costPerHire ? formatMoney(data.spend.costPerHire) : '—'} hint={`${data.spend.joined} joined so far`} />
        <StatTile icon={Target} label="Offer acceptance" value={show(data.offers.acceptance, '%')} hint={`${data.offers.accepted90} accepted · ${data.offers.declined90} declined (90 days)`} />
        <StatTile icon={Megaphone} label="Candidates active" value={data.funnel.active} hint={`${data.funnel.rejected} rejected · ${data.funnel.dropped} dropped`} to={HR_PAGES.candidates} />
      </div>

      <Panel title="Hiring requests" hint="From request to joining. A Planned request waits for your approval.">
        <DataTable rows={data.requests} empty="No hiring request yet." columns={[
          { key: 'role', label: 'Role', render: (r) => <span><b className="block">{r.role} × {r.positions}</b><span className="text-xs text-charcoal/55">{[r.department, r.priority && `${r.priority} priority`, r.raisedByName && `by ${r.raisedByName}`].filter(Boolean).join(' · ')}</span></span> },
          { key: 'status', label: 'Status', render: (r) => <Badge tone={STATUS_TONE[r.status] || 'default'}>{r.status === 'Planned' ? 'Waiting for you' : r.status}</Badge> },
          { key: 'posts', label: 'Posts', align: 'right', render: (r) => `${r.livePosts}/${r.posts}` },
          { key: 'applicants', label: 'Applicants', align: 'right' },
          { key: 'interviewing', label: 'Interviewing', align: 'right' },
          { key: 'offers', label: 'Offers', align: 'right' },
          { key: 'joined', label: 'Joined', align: 'right', render: (r) => `${r.joined}/${r.positions}` },
          { key: 'neededBy', label: 'Needed by', render: (r) => (r.neededBy ? formatDay(r.neededBy) : '—') },
        ]} />
      </Panel>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Paid hiring ads" hint="A planned ad goes live only after you approve its budget.">
          <DataTable rows={data.ads} empty="No hiring ad yet." columns={[
            { key: 'role', label: 'Ad', render: (a) => <span><b className="block">{a.role}</b><span className="text-xs text-charcoal/55">{[a.location, a.start && `from ${formatDay(a.start)}`].filter(Boolean).join(' · ')}</span></span> },
            { key: 'dailyBudget', label: 'Per day', align: 'right', render: (a) => formatMoney(a.dailyBudget) },
            { key: 'spend', label: 'Spent', align: 'right', render: (a) => formatMoney(a.spend) },
            { key: 'applicants', label: 'Applicants', align: 'right' },
            { key: 'status', label: 'Status', render: (a) => <Badge tone={STATUS_TONE[a.status] || 'default'}>{a.status === 'Planned' ? 'Waiting for you' : a.status}</Badge> },
          ]} />
        </Panel>
        <Panel title="Which channel works" hint="Candidates by source, how far they got, and what each channel cost.">
          <DataTable rows={data.channels} rowKey={(c) => c.channel} empty="No post or candidate yet." columns={[
            { key: 'channel', label: 'Channel' },
            { key: 'candidates', label: 'Candidates', align: 'right' },
            { key: 'interviewed', label: 'Interviewed', align: 'right' },
            { key: 'joined', label: 'Joined', align: 'right' },
            { key: 'cost', label: 'Cost', align: 'right', render: (c) => formatMoney(c.cost) },
            { key: 'costPerHire', label: 'Per hire', align: 'right', render: (c) => (c.costPerHire ? formatMoney(c.costPerHire) : '—') },
          ]} />
        </Panel>
      </div>
      <p className="text-xs text-charcoal/50">Open offers: {data.offers.open}{data.offers.averageCtc ? ` · average offered CTC ${formatMoney(data.offers.averageCtc)} a month (90 days)` : ''}. <Link className="font-semibold text-sage" to={HR_PAGES.offers}>Final Round & Offers</Link></p>
    </div>
  );
}
