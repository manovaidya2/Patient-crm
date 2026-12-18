import { useState } from 'react';
import { Gauge } from 'lucide-react';
import { formatDay } from '../../constants.js';
import { Empty, Loading, Notice, PageHeader, Panel, Tabs, inputClass } from '../../components/HrUi.jsx';
import { BandPill, ScoreRing, useLoad, useTab } from './opsUi.jsx';
import { AppraisalTab, ChecklistChart, KraCard, ReviewsTab, TeamTab } from './ScorecardParts.jsx';
import ScorecardSetup from './ScorecardSetup.jsx';

// HR Scorecard (Admin panel): KRAs and KPIs of the HR team, checklist discipline, reviews and appraisal.
export default function HrScorecard() {
  const [tab, setTab] = useTab('card');
  const [person, setPerson] = useState('');
  const [period, setPeriod] = useState('this_month');
  const params = { period, ...(person ? { user: person } : {}) };
  const { data, error, reload } = useLoad('/hr/ops/scorecard', params);
  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading the HR Scorecard...</Loading>;
  const { member } = data;
  const showPerson = ['card', 'reviews', 'appraisal'].includes(tab);
  const showPeriod = ['card', 'team'].includes(tab);

  return (
    <div className="space-y-5">
      <PageHeader title="HR Scorecard" icon={Gauge} eyebrow="Admin panel">KRAs, KPIs and checklist discipline of the HR team. KPIs count {data.config.wKpi}% and the checklist {data.config.wChecklist}% of the overall score.</PageHeader>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'card', label: 'Scorecard' }, { key: 'team', label: 'Team overview' }, { key: 'reviews', label: 'Reviews' }, { key: 'appraisal', label: 'Appraisal' }, { key: 'setup', label: 'KRAs & KPIs setup' }]} />

      {(showPerson || showPeriod) && (
        <div className="flex flex-col gap-2 sm:flex-row">
          {showPerson && data.logins.length > 0 && (
            <select aria-label="Person" className={`${inputClass} sm:w-72`} value={member?.id || ''} onChange={(event) => setPerson(event.target.value)}>
              {data.logins.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.level === 'admin' ? 'HR Admin' : 'HR'}</option>)}
            </select>
          )}
          {showPeriod && (
            <select aria-label="Period" className={`${inputClass} sm:w-48`} value={period} onChange={(event) => setPeriod(event.target.value)}>
              {Object.entries(data.periods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          )}
        </div>
      )}

      {!member && tab !== 'setup' && tab !== 'team' && <Empty>No one is in the HR team yet. Add HR logins in Roles &amp; Access.</Empty>}

      {tab === 'card' && member && (
        <>
          <section className="flex flex-col gap-5 rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card sm:flex-row sm:items-center sm:p-6">
            <ScoreRing score={data.card.overall} size={96} label="Overall" />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 font-display text-xl font-extrabold text-charcoal">{member.name}<BandPill score={data.card.overall} /></p>
              <p className="text-sm text-charcoal/60">{member.level === 'admin' ? 'HR Admin' : 'HR'} · {data.range.label}, {formatDay(data.range.from, { day: 'numeric', month: 'short' })} to {formatDay(data.range.to, { day: 'numeric', month: 'short' })}</p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-[#E9EFE9] px-2.5 py-1 font-semibold text-sage">Checklist {data.card.checklist ?? '—'}% ({data.config.wChecklist}% weight)</span>
                <span className="rounded-full bg-[#E9EFE9] px-2.5 py-1 font-semibold text-sage">KPIs {data.card.kpi ?? '—'}% ({data.config.wKpi}% weight)</span>
                {data.delta !== null && <span className={`rounded-full px-2.5 py-1 font-semibold ${data.delta >= 0 ? 'bg-[#E6F2EA] text-[#1F6B41]' : 'bg-[#FDE2E1] text-[#9F1D1D]'}`}>{data.delta >= 0 ? '+' : ''}{data.delta} vs {data.previous.label.toLowerCase()}</span>}
                <span className={`rounded-full px-2.5 py-1 font-semibold ${data.card.withData * 2 < data.card.totalKpis ? 'bg-[#FBF0DC] text-[#7C5B2E]' : 'bg-[#F3EEE2] text-charcoal/65'}`}>{data.card.withData} of {data.card.totalKpis} KPIs have data</span>
              </div>
            </div>
          </section>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Panel title="Checklist completion, last 30 days" hint="Daily tasks, working days only."><ChecklistChart chart={data.chart} /></Panel>
            <Panel title="Latest reviews" hint={data.reviewDue.text} action={<button type="button" className="text-xs font-bold text-sage hover:text-charcoal" onClick={() => setTab('reviews')}>All reviews</button>}>
              {!data.reviews.length && <Empty>No review yet.</Empty>}
              <ul className="space-y-2 text-[13px]">{data.reviews.map((r) => <li key={r.id}><span className="font-semibold text-charcoal">{formatDay(r.date)} · {r.typeName}</span><span className="block text-charcoal/60">Rating {r.rating}/5 · {r.decision}</span></li>)}</ul>
            </Panel>
          </div>

          {data.card.kras.map((kra) => <KraCard key={kra.id} kra={kra} member={member} onLogged={reload} />)}

          <Panel title="What is remaining">
            <div className="grid gap-4 md:grid-cols-3 text-[13px]">
              <div><p className="font-semibold text-charcoal">Daily tasks not done today</p>{data.remaining.notDoneToday.length ? <ul className="mt-1 list-disc space-y-0.5 pl-4 text-charcoal/70">{data.remaining.notDoneToday.slice(0, 8).map((t) => <li key={t}>{t.length > 90 ? `${t.slice(0, 90)}...` : t}</li>)}{data.remaining.notDoneToday.length > 8 && <li>and {data.remaining.notDoneToday.length - 8} more</li>}</ul> : <p className="mt-1 text-charcoal/55">None.</p>}</div>
              <div><p className="font-semibold text-charcoal">KPIs under 65</p>{data.remaining.low.length ? <ul className="mt-1 space-y-0.5 text-charcoal/70">{data.remaining.low.map((k) => <li key={k.id}>{k.name}: {Math.round(k.value * 10) / 10} against {k.dir === 'down' ? 'a limit of' : ''} {Math.round(k.target * 10) / 10}</li>)}</ul> : <p className="mt-1 text-charcoal/55">None.</p>}</div>
              <div><p className="font-semibold text-charcoal">KPIs without data</p>{data.remaining.noData.length ? <ul className="mt-1 space-y-0.5 text-charcoal/70">{data.remaining.noData.map((k) => <li key={k.name}>{k.name}{!k.connected && ' (source not connected)'}</li>)}</ul> : <p className="mt-1 text-charcoal/55">None.</p>}<p className="mt-2 text-xs text-charcoal/50">Left out of the score, never counted as zero.</p></div>
            </div>
          </Panel>
        </>
      )}
      {tab === 'team' && <TeamTab period={period} onOpen={(id) => { setPerson(id); setTab('card'); }} />}
      {tab === 'reviews' && member && <ReviewsTab key={member.id} member={member} />}
      {tab === 'appraisal' && member && <AppraisalTab key={member.id} member={member} />}
      {tab === 'setup' && <ScorecardSetup />}
    </div>
  );
}
