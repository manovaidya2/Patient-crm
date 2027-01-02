import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import { formatDay, formatMoney } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { DataTable, Loading, Notice, PageHeader, Panel, inputClass } from '../../components/HrUi.jsx';
import { COLOR, GROUP_WORD, Legend, PeriodBar, RankBars, STEP_COLOR, Tile, TimeBars, usePeriod } from '../../components/HrCharts.jsx';

const STATUS_TONE = { Planned: 'amber', Approved: 'teal', Open: 'teal', Filled: 'green', Live: 'green', Paused: 'default', Done: 'inactive', Draft: 'default', Sent: 'teal', Negotiating: 'amber', Accepted: 'green', Declined: 'danger', Withdrawn: 'default' };
const OFFER_COLOR = { Draft: '#A9B5A3', Sent: '#4EB3A8', Negotiating: '#C98A1B', Accepted: '#0F4642', Declined: '#C2410C', Withdrawn: '#8A8F8A' };
const money = (value) => (value == null ? '—' : formatMoney(value));
const percent = (value) => (value == null ? '—' : `${value}%`);
const CHANNEL_METRICS = [
  { key: 'candidates', label: 'Candidates brought', value: (c) => c.candidates, show: (c) => `${c.candidates}${c.share != null ? ` · ${c.share}% of all` : ''}` },
  { key: 'joinedPct', label: 'Joined (%)', value: (c) => c.joinedPct, show: (c) => `${percent(c.joinedPct)} · ${c.joined} of ${c.candidates}`, max: 100 },
  { key: 'cost', label: 'Money spent', value: (c) => c.cost, show: (c) => `${money(c.cost)}${c.costShare != null ? ` · ${c.costShare}% of all` : ''}` },
  { key: 'costPerHire', label: 'Cost per hire', value: (c) => c.costPerHire, show: (c) => money(c.costPerHire) },
];

// How many of the positions of a request are filled.
function Filled({ filled, positions }) {
  const share = positions ? Math.min((filled / positions) * 100, 100) : 0;
  return (
    <span className="flex min-w-[96px] items-center gap-2">
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EFE8D8]" aria-hidden="true"><span className="block h-full rounded-full bg-[#2F7D55]" style={{ width: `${share}%` }} /></span>
      <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-charcoal/75">{filled} of {positions}</span>
    </span>
  );
}

// Hiring control (Admin panel): the requests and how far each has got, and for the chosen period the money, the
// candidates and how far they got, the channels, the offers and why candidates were lost. Requests and ads are
// approved in Approvals.
export default function HiringControl() {
  const { query, bar } = usePeriod();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [metric, setMetric] = useState('candidates');
  useEffect(() => {
    let live = true;
    api.get(`/hr/admin/hiring?${query}`, { skipCache: true })
      .then(({ data: body }) => { if (live) { setData(body); setError(''); } })
      .catch((err) => { if (live) setError(errorText(err, 'Hiring control could not be loaded.')); });
    return () => { live = false; };
  }, [query]);
  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading hiring...</Loading>;
  const r = data.report;
  const t = r.totals;
  const waiting = data.positions.waiting + data.ads.filter((a) => a.status === 'Planned').length;
  const picked = CHANNEL_METRICS.find((m) => m.key === metric);
  const offerRows = data.offers.byStatus.filter((s) => s.count > 0);

  return (
    <div className="space-y-4">
      <PageHeader title="Hiring Control" icon={Briefcase} eyebrow="Admin panel"
        actions={waiting > 0 && <Link to="/admin/hr/approvals?tab=request"><Button size="sm" variant="orange">{waiting} waiting for your approval</Button></Link>}>
        Every hiring request and how far it has got, and for the period you choose: what was spent, how many candidates came and how far they got, which channel works and how offers end.
      </PageHeader>
      <PeriodBar {...bar} period={r.period} />
      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 xl:grid-cols-6">
        <Tile label="Open positions" value={data.positions.open} sub={`${data.positions.openRequests} request${data.positions.openRequests === 1 ? '' : 's'}${data.positions.overdue ? ` · ${data.positions.overdue} past the needed date` : ''}`} />
        <Tile label="Hiring spend" value={money(t.cost)} sub={`Posts ${money(t.cost - t.adSpend)} · ads ${money(t.adSpend)}`} />
        <Tile label="Candidates" value={t.candidates} sub={`${t.active + t.hold} in progress · ${t.rejected + t.dropped} lost`} />
        <Tile label="Joined" value={t.joined} sub={`${percent(t.joinedPct)} of candidates${r.daysToHire != null ? ` · ${r.daysToHire} days on average` : ''}`} />
        <Tile label="Cost per hire" value={money(t.costPerHire)} sub={`Per candidate ${money(t.costPerCandidate)}`} />
        <Tile label="Offer acceptance" value={percent(data.offers.acceptance)} sub={`${data.offers.total} offer${data.offers.total === 1 ? '' : 's'}${data.offers.averageCtc ? ` · average ${money(data.offers.averageCtc)}` : ''}`} />
      </div>

      <Panel title="Hiring requests" hint="As they stand today, whatever the period. A request that waits for you is approved in Approvals." action={<Link to={HR_PAGES.manpower || '/admin/hr/manpower'} className="text-[13px] font-semibold text-sage hover:underline">Manpower & JDs</Link>}>
        <DataTable rows={data.requests} empty="No hiring request yet." columns={[
          { key: 'role', label: 'Job', render: (q) => <span><b className="block">{q.role}</b><span className="text-xs text-charcoal/55">{[q.department, q.priority && `${q.priority} priority`, q.raisedByName && `by ${q.raisedByName}`].filter(Boolean).join(' · ')}</span></span> },
          { key: 'status', label: 'Status', render: (q) => <span className="flex flex-wrap gap-1"><Badge tone={STATUS_TONE[q.status] || 'default'}>{q.status === 'Planned' ? 'Waiting for you' : q.status}</Badge>{q.overdue && <Badge tone="danger">Past needed date</Badge>}</span> },
          { key: 'filled', label: 'Filled', render: (q) => <Filled filled={q.filled} positions={q.positions} /> },
          { key: 'posts', label: 'Live posts', align: 'right', render: (q) => `${q.livePosts} of ${q.posts}` },
          { key: 'applicants', label: 'Applicants', align: 'right' },
          { key: 'interviewing', label: 'In interviews', align: 'right' },
          { key: 'offers', label: 'At offer', align: 'right' },
          { key: 'cost', label: 'Spent', align: 'right', render: (q) => money(q.cost) },
          { key: 'neededBy', label: 'Needed by', render: (q) => <span>{q.neededBy ? formatDay(q.neededBy) : '—'}{q.daysOpen != null && <span className="block text-xs text-charcoal/55">open {q.daysOpen} day{q.daysOpen === 1 ? '' : 's'}</span>}</span> },
        ]} />
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="From candidate to joining" hint="Of the candidates who came in this period, how many reached each step.">
          {t.candidates === 0 ? <p className="text-[13px] text-charcoal/55">No candidate came in this period.</p> : <>
            <RankBars rows={r.funnel.map((step, i) => ({ label: step.label, value: step.count, color: STEP_COLOR[i], text: `${step.count} · ${percent(step.ofAll)}${step.ofPrevious != null ? ` (${step.ofPrevious}% of the step before)` : ''}` }))} />
            <p className="mt-3 text-xs text-charcoal/60">{t.rejected} rejected by us ({percent(t.rejectedPct)}) · {t.dropped} backed out ({percent(t.droppedPct)}) · {t.hold} on hold</p>
          </>}
        </Panel>
        <Panel title="Where those candidates are today" hint="The present stage of each candidate of this period." action={<Link to={HR_PAGES.candidates} className="text-[13px] font-semibold text-sage hover:underline">Candidates</Link>}>
          {r.stagesNow.length === 0 ? <p className="text-[13px] text-charcoal/55">No candidate came in this period.</p> : (
            <RankBars color={COLOR.spend} rows={r.stagesNow.map((s) => ({ label: s.stage, value: s.count, color: s.stage === 'Rejected' || s.stage === 'Dropped' ? '#C2410C' : s.stage === 'Joined (TRP)' ? COLOR.joined : COLOR.came, text: `${s.count} · ${percent(Math.round((s.count / t.candidates) * 100))}` }))} />
          )}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={`Money spent, by ${GROUP_WORD[r.period.group]}`} hint={`Counted on the day a post was made or an ad started.${r.period.group !== r.period.groupAsked ? ` Shown by ${GROUP_WORD[r.period.group]}: the period is too long to show by ${GROUP_WORD[r.period.groupAsked]}.` : ''}`}>
          <TimeBars label="Money spent over time" buckets={r.timeline} series={[{ key: 'spend', label: 'Spent', color: COLOR.spend }]} format={money} />
        </Panel>
        <Panel title={`Candidates, by ${GROUP_WORD[r.period.group]}`} action={<Legend items={[{ label: 'Came in', color: COLOR.came }, { label: 'Selected', color: COLOR.selected }, { label: 'Joined', color: COLOR.joined }]} />}>
          <TimeBars label="Candidates over time" buckets={r.timeline} series={[{ key: 'came', label: 'Came in', color: COLOR.came }, { key: 'selected', label: 'Selected', color: COLOR.selected }, { key: 'joined', label: 'Joined', color: COLOR.joined }]} />
        </Panel>
      </div>
      <details className="rounded-[14px] border border-[#E8DFCB] bg-white px-4 py-3 shadow-card">
        <summary className="cursor-pointer text-[13px] font-semibold text-sage">Show the money and the candidates of each {GROUP_WORD[r.period.group]} as a table</summary>
        <div className="mt-3">
          <DataTable rowKey={(b) => b.key} rows={[...r.timeline].reverse()} columns={[
            { key: 'label', label: { day: 'Day', week: 'Week', month: 'Month' }[r.period.group] },
            { key: 'spend', label: 'Spent', align: 'right', render: (b) => money(b.spend) },
            { key: 'posts', label: 'Posts', align: 'right' },
            { key: 'came', label: 'Came in', align: 'right' },
            { key: 'interviewed', label: 'Interviewed', align: 'right' },
            { key: 'selected', label: 'Selected', align: 'right' },
            { key: 'joined', label: 'Joined', align: 'right' },
          ]} />
        </div>
      </details>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Which channel works" action={<select aria-label="Compare by" className={`${inputClass} !w-auto`} value={metric} onChange={(e) => setMetric(e.target.value)}>{CHANNEL_METRICS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select>}>
          {r.channels.length === 0 ? <p className="text-[13px] text-charcoal/55">No post or candidate in this period.</p> : (
            <RankBars color={COLOR.spend} rows={[...r.channels].sort((a, b) => (picked.value(b) ?? -1) - (picked.value(a) ?? -1)).map((c) => ({ label: c.channel, value: picked.value(c), max: picked.max, text: picked.value(c) == null ? 'No data' : picked.show(c) }))} />
          )}
          <p className="mt-3 text-xs text-charcoal/60"><Link className="font-semibold text-sage hover:underline" to={`${HR_PAGES.posts || '/admin/hr/posts'}?tab=channels`}>Every channel in numbers</Link> is on Job Posts & Sourcing.</p>
        </Panel>
        <Panel title="Offers" hint="Offers made in this period, by how they stand." action={<Link to={HR_PAGES.offers} className="text-[13px] font-semibold text-sage hover:underline">Final Round & Offers</Link>}>
          {offerRows.length === 0 ? <p className="text-[13px] text-charcoal/55">No offer was made in this period.</p> : (
            <RankBars rows={offerRows.map((s) => ({ label: s.status, value: s.count, color: OFFER_COLOR[s.status], text: `${s.count} · ${percent(Math.round((s.count / data.offers.total) * 100))}` }))} />
          )}
          {data.offers.open.length > 0 && (
            <div className="mt-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-charcoal/45">Waiting for an answer ({data.offers.open.length})</p>
              <ul className="mt-1.5 divide-y divide-[#F0E8D8] text-[13px]">
                {data.offers.open.map((o) => <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><span><b>{o.candidateName}</b> <span className="text-charcoal/60">· {o.role}</span></span><span className="flex items-center gap-2 tabular-nums text-charcoal/75">{money(o.ctc)}{o.offerDate && <span className="text-xs text-charcoal/50">{formatDay(o.offerDate)}</span>}<Badge tone={STATUS_TONE[o.status] || 'default'}>{o.status}</Badge></span></li>)}
              </ul>
            </div>
          )}
          {data.offers.declined.length > 0 && (
            <div className="mt-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-charcoal/45">Declined or withdrawn</p>
              <ul className="mt-1.5 space-y-1 text-[13px]">{data.offers.declined.map((o) => <li key={o.id}><b>{o.candidateName}</b> <span className="text-charcoal/60">· {o.role} · {o.status}{o.reason ? `: ${o.reason}` : ''}</span></li>)}</ul>
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Why candidates were lost" hint="Rejected by us or backed out, by the reason written.">
          {r.lost.length === 0 ? <p className="text-[13px] text-charcoal/55">Nobody was rejected or backed out in this period.</p> : (
            <RankBars color="#C2410C" rows={r.lost.map((l) => ({ label: `${l.reason} (${l.kind})`, value: l.count, text: `${l.count} · ${percent(l.pct)}` }))} />
          )}
        </Panel>
        <Panel title="Who brought the candidates" hint="By the recruiter on the candidate (or who added them).">
          <DataTable rowKey={(x) => x.name} rows={r.recruiters} empty="No candidate came in this period." columns={[
            { key: 'name', label: 'Recruiter', render: (x) => <span className="font-semibold">{x.name}</span> },
            { key: 'candidates', label: 'Candidates', align: 'right' },
            { key: 'interviewed', label: 'Interviewed', align: 'right' },
            { key: 'selected', label: 'Selected', align: 'right' },
            { key: 'joined', label: 'Joined', align: 'right', render: (x) => `${x.joined} (${percent(x.joinedPct)})` },
          ]} />
        </Panel>
      </div>

      <Panel title="Paid hiring ads" hint="A planned ad goes live only after you approve its budget.">
        <DataTable rows={data.ads} empty="No hiring ad yet." columns={[
          { key: 'role', label: 'Ad', render: (a) => <span><b className="block">{a.role}</b><span className="text-xs text-charcoal/55">{[a.location, a.start && `from ${formatDay(a.start)}`, a.createdByName && `by ${a.createdByName}`].filter(Boolean).join(' · ')}</span></span> },
          { key: 'dailyBudget', label: 'Per day', align: 'right', render: (a) => money(a.dailyBudget) },
          { key: 'spend', label: 'Spent', align: 'right', render: (a) => money(a.spend) },
          { key: 'applicants', label: 'Applicants', align: 'right' },
          { key: 'perApplicant', label: 'Per applicant', align: 'right', render: (a) => (a.applicants && a.spend ? money(Math.round(a.spend / a.applicants)) : '—') },
          { key: 'status', label: 'Status', render: (a) => <Badge tone={STATUS_TONE[a.status] || 'default'}>{a.status === 'Planned' ? 'Waiting for you' : a.status}</Badge> },
        ]} />
      </Panel>
    </div>
  );
}
