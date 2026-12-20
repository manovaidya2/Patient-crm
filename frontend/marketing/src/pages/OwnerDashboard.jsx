import { useAuth } from '../context/AuthContext.jsx'
import { Bar, fmtD, go, inr, Kpi, Legend, LineChart, num, PageState, pct, Pill, PLATFORM_LABEL, Ring, ROLE_LABEL, Table, tone, useApi } from '../components/ui.jsx'
import './OwnerDashboard.css'

const share = (n, total) => total > 0 && n != null ? Math.round(100 * n / total) : null
const band = n => tone(n, 85, 65)
const color = i => 'var(--c' + (i % 6 + 1) + ')'
const score = n => n == null ? null : Math.max(0, Math.min(100, Math.round(n)))
const display = n => n == null || n === '' ? '–' : num(n, 1)

function Section({ title, sub, action, children, className = '' }) {
  return <section className={'card ' + className}>
    <div className="hd"><h3>{title}</h3>{sub && <span className="sub">{sub}</span>}{action}</div>
    {children}
  </section>
}

function Open({ page, params, children = 'Open' }) {
  const { can } = useAuth()
  return can(page) ? <button className="btn sm" onClick={() => go(page, params)}>{children}</button> : null
}

function Metrics({ d }) {
  const { last30: m, latest, targets: t, consistency: c, range } = d
  const pace = share(latest?.qualified, t.qualPerDay)
  const goal = share(d.last7.qualAvg, t.goal)
  const latestDay = latest && new Date(latest.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
  return <div className="grid g4 od-metrics">
    <Kpi label="Qualified leads, latest day" value={num(latest?.qualified)} sub={latest ? latestDay + ' · phase target ' + t.qualPerDay : 'No data in the last 30 days'} tone={pace != null && [pace + '% of target', tone(pace, 100, 60)]} />
    <Kpi label="7-day average qualified" value={num(d.last7.qualAvg)} sub={d.last7.days ? 'Goal ' + t.goal + ' per day' : 'No entries in the last 7 days'} tone={goal != null && [goal + '% of goal', tone(goal, 80, 40)]} />
    <Kpi label="Lead consistency" value={pct(c)} sub={c == null ? 'Needs 3 days of data in the last 14 days' : 'Range ' + Math.min(...range) + ' to ' + Math.max(...range) + ' per day (14 days)'} tone={c != null && [c > 80 ? 'Steady' : c > 65 ? 'Uneven' : 'Unpredictable', tone(c, 81, 66)]} />
    <Kpi label="Cost per qualified lead" value={inr(m.cpql)} sub={'Target ' + inr(t.cpql) + ' (30 days)'} tone={m.cpql != null && (m.cpql <= t.cpql ? ['On target', 'good'] : ['Above target', 'warn'])} />
    <Kpi label="Cost per patient" value={inr(m.cpp)} sub={num(m.patients) + ' patients from marketing (30 days)'} />
    <Kpi label="Dependence on Meta" value={pct(m.leads ? d.metaShare : null)} sub={'Limit ' + t.metaCap + '%'} tone={!!m.leads && (d.metaShare <= t.metaCap ? ['Safe', 'good'] : ['Too high', 'bad'])} />
    <Kpi label="Fake or wrong leads" value={pct(m.fakeRate)} sub={num(m.fake) + ' of ' + num(m.leads) + ' leads'} tone={m.fakeRate != null && [m.fakeRate <= 10 ? 'Healthy' : m.fakeRate <= 15 ? 'Watch' : 'High', tone(m.fakeRate, 10, 15, true)]} />
    <Kpi label="Marketing spend (30 days)" value={inr(m.days ? m.spend : null)} sub={num(m.leads) + ' leads · ' + num(m.qualified) + ' qualified'} />
  </div>
}

function Health({ d, ops }) {
  const { targets: t, last30: m } = d
  const parts = [
    ['Lead delivery', share(d.last7.qualAvg, t.qualPerDay), num(d.last7.qualAvg) + ' of ' + t.qualPerDay + ' per day'],
    ['Consistency', d.consistency, pct(d.consistency)],
    ['Lead quality', m.fakeRate == null ? null : 100 - m.fakeRate * 4, pct(m.fakeRate) + ' fake or wrong'],
    ['Cost efficiency', m.cpql == null ? null : m.cpql <= t.cpql ? 100 : share(t.cpql, m.cpql), inr(m.cpql) + ' per qualified lead'],
    ['Channel spread', !m.leads ? null : d.metaShare <= t.metaCap ? 100 : share(t.metaCap, d.metaShare), pct(d.metaShare) + ' from Meta'],
    ['Tracking', share(ops.completed, ops.tracking), 'Setup items done'],
    ['Content readiness', share(ops.ready, 7), 'Posts ready for 7 days'],
    ['Team discipline', ops.discipline, 'Checklist completion this week'],
    ['SEO visibility', share(ops.indexedPages, ops.sitemapPages), ops.indexedPages ? ops.indexedPages + ' of ' + ops.sitemapPages + ' indexed' : 'Indexing not confirmed'],
  ].map(([name, n, hint]) => [name, score(n), hint])
  const known = parts.filter(([, n]) => n != null)
  const overall = known.length ? Math.round(known.reduce((sum, [, n]) => sum + n, 0) / known.length) : null
  return <Section title="Marketing health score" sub={known.length === 9 ? 'Nine things that decide whether lead flow stays steady' : known.length + ' of 9 measures available'}>
    <div className="od-health">
      <div>{overall != null && <Ring p={overall} size={96} col={'var(--' + band(overall) + ')'} />}
        <div className="sub">{overall == null ? 'No data' : overall >= 85 ? 'On track' : overall >= 65 ? 'Watch' : 'Behind'}</div>
      </div>
      <div className="grid g3">
        {parts.map(([name, n, hint]) => <div key={name}>
          <div className="row od-between sm"><span>{name}</span><b>{num(n)}</b></div>
          <Bar p={n} c={band(n)} /><div className="sub">{n == null ? 'No data' : hint}</div>
        </div>)}
      </div>
    </div>
  </Section>
}

function Team() {
  const { can } = useAuth()
  const result = useApi('/work/scorecards/team?period=m&compare=true')
  return <Section title="Team performance" sub="This month vs last month" action={<div className="row"><Open page="perfos">Performance OS</Open><Open page="score">Open scorecards</Open></div>}>
    <PageState loading={result.loading} error={result.error}>
      <Table rows={result.data?.cards} rowKey={r => r.user._id} cols={[
        { k: 'user', l: 'Person', render: r => <><b>{r.user.name}</b><div className="sub">{ROLE_LABEL[r.user.role]}</div></> },
        { k: 'score', l: 'Score', n: 1, render: r => <Pill c={band(r.score)}>{num(r.score)}</Pill> },
        { k: 'checklist', l: 'Checklist', n: 1, render: r => pct(r.checklist) },
        { k: 'kpis', l: 'KPIs', n: 1, render: r => {
          const values = r.kpis.filter(k => k.key !== 'chk' && k.attainment != null)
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
    </PageState>
  </Section>
}

function Leads({ d, ops }) {
  const flags = [...d.flags]
  if (ops) {
    if (ops.completed < ops.tracking) flags.push({ t: 'Tracking setup ' + ops.completed + ' of ' + ops.tracking + ' done', d: 'Complete the remaining tracking checks.', go: 'track', s: 'warn' })
    if (!ops.indexedPages) flags.push({ t: 'Indexing not confirmed', d: 'Check coverage in Search Console.', go: 'seo', s: 'warn' })
    if (ops.ready < 7) flags.push({ t: ops.ready + ' posts ready for the next 7 days', d: 'Review upcoming posts and approval deadlines.', go: 'cprod', s: 'warn' })
    if (ops.consent) flags.push({ t: ops.consent + ' testimonials need consent verification', d: 'Check consent before using these stories.', go: 'trust', s: 'warn' })
  }
  const legend = [{ n: 'Qualified leads', c: 'var(--c3)' }, { n: 'All leads', c: 'var(--c1)' }]
  return <div className="grid g21">
    <Section title="Qualified leads per day" sub={'Phase target ' + d.targets.qualPerDay + ' · final goal ' + d.targets.goal}>
      {d.last30.days ? <><LineChart labels={d.trend.map(t => fmtD(t.date))} series={[
        { ...legend[0], v: d.trend.map(t => t.qualified), area: true }, { ...legend[1], v: d.trend.map(t => t.leads) },
      ]} target={d.targets.qualPerDay} targetLabel="Phase target" aria="Qualified leads per day" />
      <Legend items={legend} />
      {d.last30.days < 30 && <p className="sub">{30 - d.last30.days} missing days plotted as zero.</p>}</> : <p className="empty">No entries for the past 30 days.</p>}
    </Section>
    <Section title="Needs attention" action={<Pill c={flags.some(f => f.s === 'bad') ? 'bad' : flags.length ? 'warn' : 'good'}>{flags.length} flags</Pill>}>
      <div className="stack od-flags">
        {!flags.length && <p className="sm">No open flags.</p>}
        {flags.map(f => <div key={f.t} className={'sev ' + f.s}><div><b>{f.t}</b><span className="sm mut">{f.d}</span> <Open page={f.go} /></div></div>)}
      </div>
    </Section>
  </div>
}

function Channels({ d }) {
  const m = d.last30
  const boundary = index => m.qualified ? 100 * d.mix.slice(0, index).reduce((sum, r) => sum + r.qualified, 0) / m.qualified : 0
  const slices = d.mix.map((r, i) => {
    return color(i) + ' ' + boundary(i) + '% ' + boundary(i + 1) + '%'
  })
  return <div className="grid g2">
    <Section title="Where qualified leads come from" sub="Last 30 days vs plan">
      <div className="od-channels">
        <div className="od-donut" style={{ background: m.qualified ? 'conic-gradient(' + slices.join(',') + ')' : 'var(--surface2)' }}><b>{num(m.qualified)}</b></div>
        <div className="stack">{d.mix.map((r, i) => <div className="row sm od-between" key={r.key}>
          <span><i style={{ background: color(i) }} /> {r.name}</span>
          <span><b>{pct(share(r.qualified, m.qualified))}</b> <span className="sub">plan {pct(d.targets.mix?.[r.key])}</span></span>
        </div>)}</div>
      </div>
    </Section>
    <Section title="Where leads end up" sub="Marketing tracking · last 30 days">
      <div className="stack">
        {[['All leads', m.leads], ['Qualified', m.qualified], ['Appointments', m.appointments], ['Patients', m.patients], ['Fake or wrong', m.fake]].map(([key, value]) =>
          <div key={key}><div className="row sm od-between"><span>{key}</span><span><b>{num(value)}</b> {pct(share(value, m.leads))}</span></div>
            <Bar p={share(value, m.leads)} c={key === 'Fake or wrong' ? 'bad' : ''} /></div>)}
      </div>
      <p className="sub od-caption">Each percentage uses total leads. A lead can appear in more than one stage.</p>
    </Section>
  </div>
}

function Operations({ ops }) {
  const { can } = useAuth()
  return <>
    <Section title="Platform scorecard" sub="Tasks done today and this week" action={<Open page="platforms">Open Platforms Hub</Open>}>
      <div className="grid g4 od-platforms">{ops.platforms.map(({ key, name, day, week }, i) => {
        const rate = share(day.done, day.total)
        return <button key={key} className="card flat" disabled={!can('platforms')} onClick={() => go('platforms', { platform: key })}>
          {rate == null ? <span className="od-no-day">–</span> : <Ring p={rate} size={52} col={color(i)} />}
          <span><b>{name}</b><span className="sub">Today {day.done}/{day.total} · Week {week.done}/{week.total}</span></span>
        </button>
      })}</div>
    </Section>
    <div className="grid g2">
      {can('cprod') && <Section title="Next in the content calendar" action={<Open page="cprod" params={{ tab: 'cal' }}>Open Calendar</Open>}>
        <Table rows={ops.calendar} empty="No upcoming content." onRow={r => go('cprod', { item: r._id })} cols={[
          { k: 'postDate', l: 'Date', render: r => fmtD(r.postDate) },
          { k: 'title', l: 'Piece', render: r => <><b>{r.title || 'Untitled'}</b><div className="sub">{PLATFORM_LABEL[r.platform]} · {r.format}</div></> },
          { k: 'stage', l: 'Stage', render: r => <Pill>{r.stage}</Pill> },
        ]} />
      </Section>}
      <Section title="Brand proof ladder" action={<Open page="settings">{can('settings', 'e') ? 'Edit proof' : 'Settings'}</Open>}>
        <div className="stack">{Object.entries({ patients: 'Patients treated', reviews: 'Google reviews', rating: 'Average rating', videos: 'Consented video stories', media: 'Media features', cases: 'Published case studies' }).map(([k, label]) =>
          <div key={k} className="row od-between"><span>{label}</span><b>{display(ops.proof[k])}</b></div>)}</div>
        <p className="sub od-caption">Video counts include only testimonials with verified consent.</p>
      </Section>
    </div>
  </>
}

export default function OwnerDashboard() {
  const { can, user } = useAuth()
  const { data: d, loading, error } = useApi('/leads/dashboard')
  const { data: ops, loading: pending, error: opsError } = useApi('/leads/dashboard/operations')
  return <PageState loading={loading} error={error}>
    {d && <div className="owner-dashboard">
      {ops?.demo && <div className="note"><b>Sample data.</b> The First Visit demo was imported into this workspace. Lead, spend and campaign figures may include examples. Verify the numbers before reporting. <Open page="track">Tracking & Lead Quality</Open></div>}
      <Metrics d={d} />
      <PageState loading={pending} error={opsError}>{ops && <Health d={d} ops={ops} />}</PageState>
      {can('score') && ['owner', 'head'].includes(user.role) && <Team />}
      <Leads d={d} ops={ops} />
      <Channels d={d} />
      {ops && <Operations ops={ops} />}
      <details className="card">
        <summary>Daily numbers, channel costs and hand-offs</summary>
        <div className="stack od-caption">
          <div className="row sm"><b>Yesterday · {fmtD(d.yesterday.date)}</b>
            {d.yesterday.days ? <><Pill>Spend {inr(d.yesterday.spend)}</Pill><Pill>Leads {num(d.yesterday.leads)}</Pill><Pill>Qualified {num(d.yesterday.qualified)}</Pill><Pill>Fake {num(d.yesterday.fake)}</Pill><Pill>Appointments {num(d.yesterday.appointments)}</Pill><Pill>Patients {num(d.yesterday.patients)}</Pill></> : <Pill c="warn">Not entered</Pill>}
          </div>
          <Table rows={d.mix} rowKey={r => r.key} cols={[
            { k: 'name', l: 'Channel' }, { k: 'leads', l: 'Leads' }, { k: 'qualified', l: 'Qualified' },
            { k: 'spend', l: 'Spend', render: r => inr(r.spend) }, { k: 'cpql', l: 'CPQL', render: r => inr(r.qualified ? r.spend / r.qualified : null) },
          ]} />
          <div className="row sm"><b>Next month ready to post</b>{d.contentReady.ready} of {d.contentReady.total} · {pct(d.contentReady.pct)}<Pill>{d.waiting} waiting for approval</Pill><Open page="approve">Open approvals</Open></div>
          <Table rows={d.overdue} empty="Nothing overdue." onRow={can('cprod') ? r => go('cprod', { item: r._id }) : undefined} cols={[
            { k: 'title', l: 'Piece' }, { k: 'stage', l: 'Step' }, { k: 'owner', l: 'Owner' }, { k: 'deadline', l: 'Due', render: r => fmtD(r.deadline) },
          ]} />
        </div>
      </details>
    </div>}
  </PageState>
}
