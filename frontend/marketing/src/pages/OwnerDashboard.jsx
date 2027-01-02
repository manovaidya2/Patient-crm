import { useAuth } from '../context/AuthContext.jsx'
import { Bar, fmtD, go, inr, Kpi, Legend, LineChart, num, PageState, pct, Pill, Ring, ROLE_LABEL, Table, tone, useApi } from '../components/ui.jsx'
import { useInView } from '../components/useInView.js'
import StrategyApproval from '../components/StrategyApproval.jsx'
import './OwnerDashboard.css'

// Colours follow the Business OS owner page: each channel and platform has a fixed token.
const CHANNEL_COLOR = { meta: '--c3', google: '--c2', seo: '--c1', social: '--c4', ref: '--c5', events: '--c6' }
const PLATFORM_COLOR = { ig: '--c4', fb: '--c3', yt: '--c4', wa: '--c5', gbp: '--c1', web: '--c1', meta: '--c3', gads: '--c2' }
const band = n => tone(n, 85, 65)
const share = (n, total) => total > 0 && n != null ? (100 * n) / total : null
const score = n => n == null ? 0 : Math.max(0, Math.min(100, Math.round(n)))
const longDate = d => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
const proofValue = v => v === null || v === undefined || v === '' ? <span className="mut">Add</span> : num(v, 1)

function Section({ title, sub, action, children, className = '' }) {
  return <section className={'card ' + className}>
    <div className="hd"><h3>{title}</h3>{sub && <span className="sub">{sub}</span>}{action}</div>
    {children}
  </section>
}

function Open({ page, params, children = 'Open' }) {
  const { can } = useAuth()
  return can(page) ? <button className="btn sm ghost" onClick={() => go(page, params)}>{children}</button> : null
}

function Metrics({ d }) {
  const { last30: m, last7, latest, targets: t, consistency: c, range } = d
  const pace = share(latest?.qualified, t.qualPerDay)
  const goal = share(last7.qualAvg, t.goal)
  return <div className="grid g4 od-metrics">
    <Kpi label="Qualified leads, latest day" value={num(latest?.qualified)} sub={latest ? longDate(latest.date) + ' · phase target ' + t.qualPerDay : 'No data'}
      tone={pace != null && [Math.round(pace) + '% of target', tone(pace, 100, 60)]} />
    <Kpi label="7-day average qualified" value={num(last7.qualAvg)} sub={'Goal ' + t.goal + ' per day'}
      tone={goal != null && [Math.round(goal) + '% of goal', tone(goal, 80, 40)]} />
    <Kpi label="Lead consistency" value={pct(c)} sub={'Range ' + Math.min(...range) + ' to ' + Math.max(...range) + ' per day (14 days)'}
      tone={c != null && [c > 80 ? 'Steady' : c > 65 ? 'Uneven' : 'Unpredictable', tone(c, 81, 66)]} />
    <Kpi label="Cost per qualified lead" value={inr(m.cpql)} sub={'Target ' + inr(t.cpql) + ' (30 days)'}
      tone={m.cpql != null && (m.cpql <= t.cpql ? ['On target', 'good'] : ['Above target', 'bad'])} />
    <Kpi label="Cost per patient" value={inr(m.cpp)} sub={num(m.patients) + ' patients from marketing (30 days)'} />
    <Kpi label="Dependence on Meta" value={pct(d.metaShare)} sub={'Limit ' + t.metaCap + '%'}
      tone={m.leads > 0 && (d.metaShare <= t.metaCap ? ['Safe', 'good'] : ['Too high', 'bad'])} />
    <Kpi label="Fake or wrong leads" value={pct(m.fakeRate)} sub={num(m.fake) + ' of ' + num(m.leads) + ' leads'}
      tone={m.fakeRate != null && [m.fakeRate <= 10 ? 'Healthy' : m.fakeRate <= 15 ? 'Watch' : 'High', m.fakeRate <= 10 ? 'good' : m.fakeRate <= 15 ? 'warn' : 'bad']} />
    <Kpi label="Marketing spend (30 days)" value={inr(m.spend)} sub={num(m.leads) + ' leads · ' + num(m.qualified) + ' qualified'} />
  </div>
}

function Health({ d, ops }) {
  const { targets: t, last30: m, last7 } = d
  const parts = [
    ['Lead delivery', t.qualPerDay ? (last7.qualAvg / t.qualPerDay) * 100 : null, num(last7.qualAvg) + ' of ' + t.qualPerDay + ' per day'],
    ['Consistency', d.consistency, pct(d.consistency) + ' steady'],
    ['Lead quality', m.fakeRate == null ? null : 100 - m.fakeRate * 4, pct(m.fakeRate) + ' fake or wrong'],
    ['Cost efficiency', m.cpql ? (m.cpql <= t.cpql ? 100 : (t.cpql / m.cpql) * 100) : null, inr(m.cpql) + ' per qualified lead'],
    ['Channel spread', d.metaShare <= t.metaCap ? 100 : (t.metaCap / d.metaShare) * 100, pct(d.metaShare) + ' from Meta'],
    ['Tracking', share(ops.completed, ops.tracking), 'Setup items done'],
    ['Content readiness', (Math.min(7, ops.ready) / 7) * 100, 'Posts ready for 7 days'],
    ['Team discipline', ops.discipline, 'Checklist completion this week'],
    ['SEO visibility', ops.indexedPages == null ? 0 : Math.min(100, (ops.indexedPages / ops.sitemapPages) * 100), ops.indexedPages == null ? 'Indexing not confirmed' : ops.indexedPages + ' of ' + ops.sitemapPages + ' indexed'],
  ].map(([name, n, hint]) => [name, score(n), hint])
  const overall = Math.round(parts.reduce((sum, [, n]) => sum + n, 0) / parts.length)
  return <Section title="Marketing health score" sub="Nine things that decide whether lead flow stays steady" className="od-block">
    <div className="od-health">
      <div className="od-health-score">
        <Ring p={overall} size={96} col={'var(--' + (overall >= 85 ? 'good' : overall >= 65 ? 'warn' : 'bad') + ')'} />
        <div className="sub">{overall >= 85 ? 'On track' : overall >= 65 ? 'Watch' : 'Behind'}</div>
      </div>
      <div className="grid g3 od-health-grid">
        {parts.map(([name, n, hint]) => <div key={name}>
          <div className="row od-between sm"><span>{name}</span><b>{n}</b></div>
          <Bar p={n} c={band(n)} /><div className="sub">{hint}</div>
        </div>)}
      </div>
    </div>
  </Section>
}

function Team({ rows }) {
  const { can } = useAuth()
  return <Section title="Team performance" sub="This month vs last month" className="od-block"
    action={<div className="row"><Open page="perfos">Performance OS</Open><Open page="score">Open scorecards</Open></div>}>
    <Table rows={rows} rowKey={r => r.user._id} cols={[
      { k: 'user', l: 'Person', render: r => <><b>{r.user.name}</b><div className="sub">{ROLE_LABEL[r.user.role]}</div></> },
      { k: 'score', l: 'Score', n: 1, render: r => <Pill c={band(r.score)}>{num(r.score)}</Pill> },
      { k: 'checklist', l: 'Checklist', n: 1, render: r => pct(r.checklist) },
      { k: 'kpis', l: 'KPIs', n: 1, render: r => {
        const values = r.kpis.filter(k => k.attainment != null)
        return values.length ? pct(values.reduce((sum, k) => sum + k.attainment, 0) / values.length) : '–'
      } },
      { k: 'trend', l: 'Trend', render: r => {
        if (r.previous == null || r.score == null) return '–'
        const delta = r.score - r.previous
        return <Pill c={delta < 0 ? 'bad' : 'good'}>{delta > 0 ? '+' : ''}{delta}</Pill>
      } },
      { k: 'review', l: 'Review', render: r => can('perfos')
        ? <button className="btn sm" onClick={() => go('perfos', { tab: 'review', person: r.user._id })}>
          <Pill c={!r.reviewedAt || Date.now() - Date.parse(r.reviewedAt) > 30 * 86400000 ? 'warn' : 'good'}>{r.reviewedAt ? 'Last review · ' + fmtD(r.reviewedAt) : 'No review yet'}</Pill>
        </button> : <Open page="score" params={{ person: r.user._id }}>Review</Open> },
    ]} />
  </Section>
}

function Donut({ items, center }) {
  const [ref, inView] = useInView()
  const total = items.reduce((sum, item) => sum + item.v, 0) || 1
  let offset = 25
  return <svg ref={ref} className="od-donut" viewBox="0 0 42 42" width="150" height="150" role="img" aria-label="Share of qualified leads by channel">
    <circle cx="21" cy="21" r="15.9155" fill="none" style={{ stroke: 'var(--surface2)' }} strokeWidth="6" />
    {items.map((item, i) => {
      const p = (item.v / total) * 100
      const arc = <circle key={i} cx="21" cy="21" r="15.9155" fill="none" style={{ stroke: item.c, '--chart-v': p, '--chart-g': 100 - p, animationDelay: `${i * 160}ms` }}
        strokeWidth="6" pathLength="100" strokeDasharray={`${p} ${100 - p}`} strokeDashoffset={offset}
        className={inView ? '[@media(prefers-reduced-motion:no-preference)]:tw-animate-chart-ring' : ''} />
      offset -= p
      return arc
    })}
    <text x="21" y="22.5" textAnchor="middle" className={`od-donut-total ${inView ? '[@media(prefers-reduced-motion:no-preference)]:tw-animate-chart-fade' : ''}`}>{center}</text>
  </svg>
}

function Leads({ d }) {
  const legend = [{ n: 'Qualified leads', c: 'var(--c3)' }, { n: 'All leads', c: 'var(--c1)' }]
  const flags = d.flags.slice(0, 7)
  return <div className="grid g21">
    <Section title="Qualified leads per day" sub={d.phase.n + ' target ' + d.targets.qualPerDay + ' · final goal ' + d.targets.goal}>
      <LineChart labels={d.trend.map(t => fmtD(t.date))} series={[
        { ...legend[0], v: d.trend.map(t => t.qualified), area: true }, { ...legend[1], v: d.trend.map(t => t.leads) },
      ]} target={d.targets.qualPerDay} targetLabel="Phase target" aria="Qualified leads and total leads per day for the last 30 days" />
      <Legend items={legend} />
    </Section>
    <Section title="Needs attention" action={<Pill c={d.flags.some(f => f.s === 'bad') ? 'bad' : d.flags.length ? 'warn' : 'good'}>{d.flags.length} flags</Pill>}>
      <div className="stack od-flags">
        {!flags.length && <p className="sm">No open flags.</p>}
        {flags.map(f => <div key={f.t} className={'sev ' + f.s}><div><b>{f.t}</b><span className="sm mut">{f.d}</span> <Open page={f.go} /></div></div>)}
      </div>
    </Section>
  </div>
}

function Funnel({ groups }) {
  const total = groups.reduce((sum, g) => sum + g.value, 0)
  const purchased = groups.find(g => g.label === 'Package purchased')?.value || 0
  return <>
    <div className="stack">{groups.map(g => {
      const s = share(g.value, total) ?? 0
      return <div key={g.label}>
        <div className="row od-between sm"><span>{g.label}</span><span><b>{num(g.value)}</b> <span className="mut">{Math.round(s)}%</span></span></div>
        <Bar p={s * 1.4} />
      </div>
    })}</div>
    <p className="sub od-caption">{num(total)} leads in total. Only {pct(share(purchased, total))} became package patients. Marketing and Sales share this number.</p>
  </>
}

function Channels({ d }) {
  const qualified = d.last30.qualified
  const rows = d.mix.map(r => ({ ...r, s: Math.round(share(r.qualified, qualified) ?? 0), plan: d.targets.mix[r.key] ?? 0 }))
  return <div className="grid g2">
    <Section title="Where qualified leads come from" sub={'Last 30 days vs plan for ' + d.phase.n}>
      <div className="od-channels">
        <Donut items={rows.map(r => ({ v: r.qualified, c: 'var(' + CHANNEL_COLOR[r.key] + ')' }))} center={num(qualified)} />
        <div className="stack">{rows.map(r => <div key={r.key}>
          <div className="row od-between sm">
            <span><i className="dot" style={{ background: 'var(' + CHANNEL_COLOR[r.key] + ')' }} /> {r.name}</span>
            <span><b>{r.s}%</b> <span className="sub">plan {r.plan}%</span></span>
          </div>
          <Bar p={r.s} c={r.key === 'meta' && r.s > r.plan ? 'bad' : ''} />
        </div>)}</div>
      </div>
    </Section>
    <Section title="Where leads end up" sub="TeleCRM stages" action={<Pill c="acc">Sample: TeleCRM snapshot, 9 Oct 2026</Pill>}>
      <Funnel groups={d.funnel} />
    </Section>
  </div>
}

function Operations({ ops }) {
  const { can } = useAuth()
  return <>
    <Section title="Platform scorecard" sub="Tasks done today and this week" className="od-block" action={<Open page="platforms">Open Platforms Hub</Open>}>
      <div className="grid g4 od-platforms">{ops.platforms.map(({ key, name, day, week }) => {
        const rate = share(day.done, day.total)
        return <button key={key} className="card flat" disabled={!can('platforms')} onClick={() => go('platforms', { platform: key })}>
          {rate == null ? <span className="od-no-day">–</span> : <Ring p={rate} size={52} col={'var(' + (PLATFORM_COLOR[key] || '--c1') + ')'} />}
          <span><b>{name}</b><span className="sub">Today {day.done}/{day.total} · Week {week.done}/{week.total}</span></span>
        </button>
      })}</div>
    </Section>
    <div className="grid g2">
      <Section title="Next in the content calendar" action={<Open page="cprod" params={{ tab: 'cal' }}>Open Content Studio</Open>}>
        <Table rows={ops.calendar} empty="Nothing planned. Add content." cols={[
          { k: 'postDate', l: 'Date', render: r => fmtD(r.postDate) },
          { k: 'title', l: 'Piece', render: r => <><b>{r.title}</b><div className="sub">{r.platformName} · {r.format}</div></> },
          { k: 'stage', l: 'Stage', render: r => <Pill c={r.stage === 'Posted' || r.stage === 'Scheduled' ? 'good' : r.stage === 'Approval' ? 'warn' : ''}>{r.stage}</Pill> },
        ]} />
      </Section>
      <Section title="Brand proof ladder" sub="How &quot;No.1&quot; is earned" action={<Open page="settings">{can('settings') ? 'Edit' : 'Settings'}</Open>}>
        <div className="stack">{[['patients', 'Patients treated'], ['reviews', 'Google reviews'], ['rating', 'Average rating'], ['videos', 'Consented video stories'], ['media', 'Media features'], ['cases', 'Published case studies']].map(([k, label]) =>
          <div key={k} className="row od-between"><span>{label}</span><b>{proofValue(ops.proof[k])}</b></div>)}</div>
        <p className="sub od-caption">Proof is the evidence behind &quot;India's leading Neuro-Ayurveda clinic&quot;. Fill these in and every ad and page can cite real numbers.</p>
      </Section>
    </div>
  </>
}

export default function OwnerDashboard() {
  const { can, user } = useAuth()
  const { data: d, loading, error } = useApi('/leads/dashboard/sample')
  return <PageState loading={loading} error={error}>
    {d && <div className="owner-dashboard">
      <div className="note"><b>Sample data.</b> Every number on this page comes from the seed data, served read-only by the API. Nothing is written to the database.</div>
      <Metrics d={d} />
      <Health d={d} ops={d.ops} />
      {can('strategy') && <StrategyApproval compact />}
      {can('score') && ['owner', 'head'].includes(user.role) && <Team rows={d.team} />}
      <Leads d={d} />
      <Channels d={d} />
      <Operations ops={d.ops} />
    </div>}
  </PageState>
}
