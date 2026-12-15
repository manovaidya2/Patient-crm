import { useState } from 'react';
import { formatMoney } from '../../constants.js';
import { DataTable, Empty, Loading, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import { COLOR, GROUP_WORD, Legend, PeriodBar, RankBars, STEP_COLOR, Tile, TimeBars, usePeriod } from '../../components/HrCharts.jsx';
import { useLoad } from './intakeUi.jsx';

// Channel performance in detail: for a period, what each channel cost, how many candidates it brought and how far
// they got (as percentages), the money and the people by day, week or month, and why candidates were lost.

const money = (value) => (value == null ? '—' : formatMoney(value));
const percent = (value) => (value == null ? '—' : `${value}%`);
const METRICS = [
  { key: 'candidates', label: 'Candidates brought', value: (r) => r.candidates, show: (r) => `${r.candidates}${r.share != null ? ` · ${r.share}% of all` : ''}` },
  { key: 'interviewedPct', label: 'Reached an interview (%)', value: (r) => r.interviewedPct, show: (r) => `${percent(r.interviewedPct)} · ${r.interviewed} of ${r.candidates}`, max: 100 },
  { key: 'selectedPct', label: 'Selected (%)', value: (r) => r.selectedPct, show: (r) => `${percent(r.selectedPct)} · ${r.selected} of ${r.candidates}`, max: 100 },
  { key: 'joinedPct', label: 'Joined (%)', value: (r) => r.joinedPct, show: (r) => `${percent(r.joinedPct)} · ${r.joined} of ${r.candidates}`, max: 100 },
  { key: 'cost', label: 'Money spent', value: (r) => r.cost, show: (r) => `${money(r.cost)}${r.costShare != null ? ` · ${r.costShare}% of all` : ''}` },
  { key: 'costPerCandidate', label: 'Cost per candidate', value: (r) => r.costPerCandidate, show: (r) => money(r.costPerCandidate) },
  { key: 'costPerHire', label: 'Cost per hire', value: (r) => r.costPerHire, show: (r) => money(r.costPerHire) },
];

export default function ChannelPerformance() {
  const { query, bar } = usePeriod();
  const [metric, setMetric] = useState('candidates');
  const { data, error } = useLoad(`/hr/intake/channels?${query}`);
  const r = data?.report;
  const picked = METRICS.find((m) => m.key === metric);

  return (
    <div className="space-y-4">
      <PeriodBar {...bar} period={r?.period} />

      {error && <Notice tone="error">{error}</Notice>}
      {!error && !r && <Loading>Loading channel performance...</Loading>}
      {r && r.totals.candidates === 0 && r.totals.cost === 0 && <Empty>No job post, ad or candidate in this period. Choose a longer period, or add posts and candidates.</Empty>}
      {r && (r.totals.candidates > 0 || r.totals.cost > 0) && (
        <>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-6">
            <Tile label="Money spent" value={money(r.totals.cost)} sub={`${r.totals.posts} post${r.totals.posts === 1 ? '' : 's'}${r.totals.adSpend ? ` · ads ${money(r.totals.adSpend)}` : ''}`} />
            <Tile label="Candidates" value={r.totals.candidates} sub={`Cost each ${money(r.totals.costPerCandidate)}`} />
            <Tile label="Interviewed" value={percent(r.totals.interviewedPct)} sub={`${r.totals.interviewed} of ${r.totals.candidates}`} />
            <Tile label="Selected" value={percent(r.totals.selectedPct)} sub={`${r.totals.selected} got an offer`} />
            <Tile label="Joined" value={percent(r.totals.joinedPct)} sub={`${r.totals.joined} of ${r.totals.candidates}`} />
            <Tile label="Cost per hire" value={money(r.totals.costPerHire)} sub={r.totals.joined ? `${r.totals.joined} hired` : 'Nobody joined yet'} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="From candidate to joining" hint="Of the candidates who came in this period, how many reached each step (a rejected candidate still counts for the steps they reached).">
              <RankBars rows={r.funnel.map((step, i) => ({ label: step.label, value: step.count, color: STEP_COLOR[i], text: `${step.count} · ${percent(step.ofAll)}${step.ofPrevious != null ? ` (${step.ofPrevious}% of the step before)` : ''}` }))} />
              <p className="mt-3 text-xs text-charcoal/60">Now: {r.totals.active} still in progress · {r.totals.hold} on hold · {r.totals.rejected} rejected by us ({percent(r.totals.rejectedPct)}) · {r.totals.dropped} backed out ({percent(r.totals.droppedPct)})</p>
            </Panel>
            <Panel title="Compare the channels" action={<select aria-label="Compare by" className={`${inputClass} !w-auto`} value={metric} onChange={(e) => setMetric(e.target.value)}>{METRICS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select>}>
              <RankBars color={COLOR.spend} rows={[...r.channels].sort((a, b) => (picked.value(b) ?? -1) - (picked.value(a) ?? -1)).map((c) => ({ label: c.channel, value: picked.value(c), max: picked.max, text: picked.value(c) == null ? 'No data' : picked.show(c) }))} />
            </Panel>
          </div>

          <Panel title={`Money spent, by ${GROUP_WORD[r.period.group]}`} hint={`Counted on the day a post was made or an ad started.${r.period.group !== r.period.groupAsked ? ` This period is too long to show by ${GROUP_WORD[r.period.groupAsked]}, so it is shown by ${GROUP_WORD[r.period.group]}.` : ''}`}>
            <TimeBars label="Money spent over time" buckets={r.timeline} series={[{ key: 'spend', label: 'Spent', color: COLOR.spend }]} format={money} />
          </Panel>
          <Panel title={`Candidates, by ${GROUP_WORD[r.period.group]}`} hint="Counted on the day they came in, were selected (offer) and joined." action={<Legend items={[{ label: 'Came in', color: COLOR.came }, { label: 'Selected', color: COLOR.selected }, { label: 'Joined', color: COLOR.joined }]} />}>
            <TimeBars label="Candidates over time" buckets={r.timeline} series={[{ key: 'came', label: 'Came in', color: COLOR.came }, { key: 'selected', label: 'Selected', color: COLOR.selected }, { key: 'joined', label: 'Joined', color: COLOR.joined }]} />
            <details className="mt-4">
              <summary className="cursor-pointer text-[13px] font-semibold text-sage">Show the numbers as a table</summary>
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
          </Panel>

          <Panel title="Every channel in numbers" hint="Percentages are of the candidates that channel brought. Meta hiring ad money comes from the Hiring ads tab.">
            <DataTable rowKey={(c) => c.channel} rows={[...r.channels, { ...r.totals, total: true }]} columns={[
              { key: 'channel', label: 'Channel', render: (c) => <span className={c.total ? 'font-bold' : 'font-semibold'}>{c.channel}</span> },
              { key: 'posts', label: 'Posts', align: 'right' },
              { key: 'cost', label: 'Spent', align: 'right', render: (c) => <>{money(c.cost)}{!c.total && c.costShare != null && <span className="block text-xs text-charcoal/50">{c.costShare}% of all</span>}</> },
              { key: 'candidates', label: 'Candidates', align: 'right', render: (c) => <>{c.candidates}{!c.total && c.share != null && <span className="block text-xs text-charcoal/50">{c.share}% of all</span>}</> },
              { key: 'interviewed', label: 'Interviewed', align: 'right', render: (c) => <>{c.interviewed}<span className="block text-xs text-charcoal/50">{percent(c.interviewedPct)}</span></> },
              { key: 'selected', label: 'Selected', align: 'right', render: (c) => <>{c.selected}<span className="block text-xs text-charcoal/50">{percent(c.selectedPct)}</span></> },
              { key: 'joined', label: 'Joined', align: 'right', render: (c) => <>{c.joined}<span className="block text-xs text-charcoal/50">{percent(c.joinedPct)}</span></> },
              { key: 'rejected', label: 'Rejected', align: 'right', render: (c) => <>{c.rejected}<span className="block text-xs text-charcoal/50">{percent(c.rejectedPct)}</span></> },
              { key: 'dropped', label: 'Backed out', align: 'right', render: (c) => <>{c.dropped}<span className="block text-xs text-charcoal/50">{percent(c.droppedPct)}</span></> },
              { key: 'active', label: 'In progress', align: 'right', render: (c) => c.active + c.hold },
              { key: 'costPerCandidate', label: 'Cost per candidate', align: 'right', render: (c) => money(c.costPerCandidate) },
              { key: 'costPerInterview', label: 'Cost per interview', align: 'right', render: (c) => money(c.costPerInterview) },
              { key: 'costPerHire', label: 'Cost per hire', align: 'right', render: (c) => money(c.costPerHire) },
            ]} />
          </Panel>

          <Panel title="Why candidates were lost" hint="Candidates of this period who were rejected by us or backed out, by the reason written.">
            {r.lost.length === 0 ? <p className="text-[13px] text-charcoal/55">Nobody was rejected or backed out in this period.</p> : (
              <RankBars color="#C2410C" rows={r.lost.map((l) => ({ label: `${l.reason} (${l.kind})`, value: l.count, text: `${l.count} · ${percent(l.pct)}` }))} />
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
