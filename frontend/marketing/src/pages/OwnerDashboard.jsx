import { Bar, Card, fmtD, go, inr, Kpi, Legend, LineChart, num, PageState, pct, Pill, Table, tone, useApi } from '../components/ui.jsx'

export default function OwnerDashboard() {
  const { data: d, loading, error } = useApi('/leads/dashboard')
  return (
    <PageState loading={loading} error={error}>
      {d && (
        <>
          <div className="grid g4">
            <Kpi label="Qualified leads / day (7-day avg)" value={num(d.last7.qualAvg, 1)} sub={`Target ${d.targets.qualPerDay} · prev 7 days ${num(d.prev7.qualAvg, 1)}`} tone={d.last7.qualAvg !== null ? [`${Math.round(((d.last7.qualAvg || 0) / d.targets.qualPerDay) * 100)}% of target`, tone(d.last7.qualAvg, d.targets.qualPerDay, d.targets.qualPerDay * 0.7)] : null} />
            <Kpi label="Cost per qualified lead (30 days)" value={inr(d.last30.cpql)} sub={`Target ${inr(d.targets.cpql)}`} tone={d.last30.cpql ? ['', tone(d.last30.cpql, d.targets.cpql, d.targets.cpql * 1.3, true)] : null} />
            <Kpi label="Cost per patient (30 days)" value={inr(d.last30.cpp)} sub={`${num(d.last30.patients)} patients · ${num(d.last30.appointments)} appointments`} />
            <Kpi label="Lead consistency (14 days)" value={pct(d.consistency)} sub={`Fake / wrong ${pct(d.last30.fakeRate)} · Meta share ${pct(d.metaShare)}`} />
          </div>
          <div className="grid g21">
            <Card title="Qualified leads, last 30 days" sub="Last 3 days are still settling: leads can qualify later.">
              <LineChart labels={d.trend.map((t) => fmtD(t.date))} series={[{ n: 'Qualified', c: 'var(--c1)', v: d.trend.map((t) => t.qualified), area: true }, { n: 'Leads', c: 'var(--c3)', v: d.trend.map((t) => t.leads) }]} target={d.targets.qualPerDay} aria="Qualified leads per day" />
              <Legend items={[{ n: 'Qualified', c: 'var(--c1)' }, { n: 'Leads', c: 'var(--c3)' }]} />
            </Card>
            <Card title="Red flags" sub="Turn each flag into a delegated task for its owner (My Day).">
              <div className="stack">
                {!d.flags.length && <div className="sev good"><div><b>No red flags</b>Numbers and hand-offs are on track.</div></div>}
                {d.flags.map((f, i) => (
                  <div key={i} className={`sev ${f.s}`} style={{ cursor: 'pointer' }} onClick={() => go(f.go)}>
                    <div><b>{f.t}</b><span className="sm">{f.d}</span></div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
          <div className="grid g2">
            <Card title="Channel mix (30 days)">
              <Table
                rows={d.mix}
                rowKey={(r) => r.key}
                cols={[
                  { k: 'name', l: 'Channel' },
                  { k: 'leads', l: 'Leads', n: 1, render: (r) => num(r.leads) },
                  { k: 'qualified', l: 'Qualified', n: 1, render: (r) => num(r.qualified) },
                  { k: 'spend', l: 'Spend', n: 1, render: (r) => inr(r.spend) },
                  { k: 'cpql', l: 'CPQL', n: 1, render: (r) => (r.qualified && r.spend ? inr(r.spend / r.qualified) : '–') },
                ]}
              />
            </Card>
            <Card title="Content readiness and hand-offs">
              <div className="stack">
                <div>
                  <div className="row" style={{ justifyContent: 'space-between' }}><b>Next month ready to post</b><span>{d.contentReady.ready} of {d.contentReady.total} · {d.contentReady.pct}%</span></div>
                  <Bar p={d.contentReady.pct} c={tone(d.contentReady.pct, d.targets.readyPct, 60)} />
                </div>
                <div className="row"><Pill c={d.waiting ? 'warn' : 'good'}>{d.waiting} waiting for approval</Pill><Pill c={d.overdue.length ? 'bad' : 'good'}>{d.overdue.length} overdue hand-offs</Pill><button className="btn sm" onClick={() => go('approve')}>Open approvals</button></div>
                <Table rows={d.overdue} empty="Nothing overdue." onRow={(r) => go('cprod', { item: r._id })} cols={[{ k: 'title', l: 'Piece' }, { k: 'stage', l: 'Step' }, { k: 'owner', l: 'Owner' }, { k: 'deadline', l: 'Due', render: (r) => fmtD(r.deadline) }]} />
              </div>
            </Card>
          </div>
          <Card title={`Yesterday (${fmtD(d.yesterday.date)})`}>
            <div className="row sm">
              <Pill>Spend {inr(d.yesterday.spend)}</Pill><Pill>Leads {num(d.yesterday.leads)}</Pill><Pill c="good">Qualified {num(d.yesterday.qualified)}</Pill>
              <Pill c="bad">Fake {num(d.yesterday.fake)}</Pill><Pill>Appointments {num(d.yesterday.appointments)}</Pill><Pill c="acc">Patients {num(d.yesterday.patients)}</Pill>
              {!d.yesterday.days && <Pill c="bad">Not entered</Pill>}
            </div>
          </Card>
        </>
      )}
    </PageState>
  )
}
