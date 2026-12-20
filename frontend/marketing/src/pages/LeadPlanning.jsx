import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import {
  act,
  Card,
  Kpi,
  Bar,
  Pill,
  LineChart,
  Table,
  Tabs,
  PageState,
  ROLE_LABEL,
  fmtD,
  inr,
  num,
  todayIST,
  useApi,
} from '../components/ui.jsx'
import CrudList from '../components/CrudList.jsx'
import { Funnel } from './Tracking.jsx'
import { base, col, sum, rate, times, fields } from './leadHelpers.js'
const colors = [3, 2, 1, 4, 5, 6]
export function Workspace({ page, children }) {
  const path = base + 'plan/' + page
  const { data, loading, error, reload } = useApi(path)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const { can } = useAuth()
  if (!data) return <PageState loading={loading} error={error} />
  const plan = draft || data.plan
  const edit = can(page, 'e') && !saving
  const change = (key, value) => setDraft((prev) => ({ ...(prev || data.plan), [key]: value }))
  const input = (key, label, options = {}) => (
    <input
      aria-label={label}
      type="number"
      min="0"
      disabled={!edit}
      value={plan[key]}
      onChange={(e) => change(key, e.target.value === '' ? '' : Number(e.target.value))}
      {...options}
    />
  )
  const save = async () => {
    setSaving(true)
    if (await act(() => api.put(path, plan), 'Saved')) {
      await reload()
      setDraft(null)
    }
    setSaving(false)
  }
  const rows = data.rows?.filter((r) => r.date >= data.from) || []
  const channels = data.channels?.map(([key, label], i) => {
    const list = rows.filter((r) => r.channel === key)
    return {
      key,
      label,
      name: (
        <>
          <i className="dot" style={{ background: 'var(--c' + colors[i] + ')' }} /> {label}
        </>
      ),
      spend: sum(list, 'spend'),
      q: sum(list, 'qualified'),
      pat: sum(list, 'patients'),
      actual: sum(
        data.rows.filter((r) => r.channel === key && r.date.startsWith(data.today.slice(0, 7))),
        'spend',
      ),
    }
  })
  const avg = sum(data.days?.slice(-7) || [], 'qualified') / Math.max(1, Math.min(7, data.days?.length || 0))
  return (
    <>
      {draft && (
        <div className="row end" style={{ position: 'sticky', top: 4, zIndex: 5, marginBottom: 8 }}>
          <button disabled={saving} className="btn sm" onClick={() => setDraft(null)}>
            Cancel
          </button>
          <button className="btn pri sm" disabled={saving} onClick={save}>
            Save changes
          </button>
        </div>
      )}
      {rows.some((r) => r.sample) && (
        <div className="note" style={{ marginBottom: 14 }}>
          <b>Sample data.</b> Includes demo lead and spend records from the database.
        </div>
      )}
      {children({ data, rows, edit, p: plan, change, input, channels, avg, reload })}
    </>
  )
}
const phases = [
  [
    'Phase 1: Stabilise',
    'Months 1 to 2',
    'Tracking live, content system running, Meta pacing steady, SEO indexing fixed',
  ],
  ['Phase 2: Diversify', 'Months 3 to 4', 'Google Ads, SEO and YouTube growing; partners active; Meta below 60%'],
  ['Phase 3: Scale', 'Months 5 to 6', 'All channels at target; second segment live; events every month'],
]
const assumptions = [
  ['target', 'Final goal (qualified per day)'],
  ['qualRate', '% of leads that qualify'],
  ['cpql', 'Target cost per qualified lead ₹'],
  ['appt', '% qualified who book appointment'],
  ['show', '% of bookings who attend'],
  ['buy', '% of attendees who buy a package'],
  ['capacity', 'New leads one counsellor can handle per day'],
  ['counsellors', 'Counsellors on the floor'],
  ['metaMax', 'Max share of leads from Meta %'],
]
const need = (avg, p) => Math.ceil((avg * 100) / Math.max(1, p.qualRate) / Math.max(1, p.capacity))
export function LeadEngine() {
  return (
    <Workspace page="engine">
      {({ data, p, edit, change, input, channels, avg }) => {
        const targets = [60, 120, Number(p.target)]
        const byPhase = (render) => targets.map((q, i) => col(phases[i][0], (r) => render(r, q, i)))
        const costs = [
          ['Qualified leads per day', (q) => num(q)],
          ['Leads needed per day', (q) => num((q * 100) / Math.max(1, p.qualRate))],
          ['Ad and marketing spend per day', (q) => inr(q * p.cpql)],
          ['Spend per month', (q) => inr(q * p.cpql * 30)],
          ['Appointments booked per day', (q) => ((q * p.appt) / 100).toFixed(1)],
          ['Consultations attended per day', (q) => ((q * p.appt * p.show) / 10000).toFixed(1)],
          ['New patients per day', (q) => ((q * p.appt * p.show * p.buy) / 1e6).toFixed(1)],
          ['New patients per month', (q) => num((q * p.appt * p.show * p.buy * 30) / 1e6)],
          ['Cost per patient', () => (p.appt * p.show * p.buy ? inr((p.cpql * 1e6) / (p.appt * p.show * p.buy)) : '—')],
          ['Counsellors needed for new leads', (q) => need(q, p)],
        ]
        const sample = data.days.slice(-14).map((d) => d.qualified)
        const mean = sample.reduce((n, v) => n + v, 0) / (sample.length || 1)
        const sd = Math.sqrt(sample.reduce((n, v) => n + (v - mean) ** 2, 0) / (sample.length || 1))
        const channel = col('Channel', (r) => r.name, 0)
        return (
          <>
            <div className="grid g3">
              {phases.map(([title, when, desc], i) => (
                <div key={title} className="card" style={{ borderColor: i === p.phase ? 'var(--accent)' : undefined }}>
                  <div className="hd">
                    <h3>{title}</h3>
                    {p.phase === i ? (
                      <Pill c="acc">Current</Pill>
                    ) : (
                      edit && (
                        <button className="btn sm" onClick={() => change('phase', i)}>
                          Set current
                        </button>
                      )
                    )}
                  </div>
                  <div className="kpi">
                    <div className="v">
                      {targets[i]} <span className="sub">qualified per day</span>
                    </div>
                  </div>
                  <p className="sub">{when}</p>
                  <p className="sm">{desc}</p>
                </div>
              ))}
            </div>
            <div className="grid g21">
              <Card
                title="What it takes to reach each target"
                actions={<span className="sub">Change the assumptions to see the effect</span>}
              >
                <Table
                  rows={costs}
                  cols={[col('Per day unless stated', (r) => r[0], 0), ...byPhase((r, q) => r[1](q))]}
                />
                <p className="sub">
                  Cost per patient = cost per qualified lead ÷ (appointment rate × show rate × purchase rate).
                </p>
              </Card>
              <Card title="Assumptions">
                <div className="stack">
                  {assumptions.map(([k, label]) => (
                    <label key={k} className="row sm" style={{ justifyContent: 'space-between' }}>
                      {label}
                      {input(k, label)}
                    </label>
                  ))}
                </div>
              </Card>
            </div>
            <div className="grid g2">
              <Card title="Consistency and forecast">
                <div className="grid g3">
                  {[
                    ['Lowest day (14d)', sample.length ? Math.min(...sample) : '—'],
                    ['Highest day (14d)', sample.length ? Math.max(...sample) : '—'],
                    ['Consistency', mean ? Math.max(0, Math.round(100 - (sd / mean) * 100)) + '%' : '—'],
                  ].map(([l, v]) => (
                    <div key={l}>
                      <div className="sub">{l}</div>
                      <b style={{ fontSize: 24 }}>{v}</b>
                    </div>
                  ))}
                </div>
                <p className="sm">
                  <b>Forecast for tomorrow:</b> about {Math.round(avg)} qualified leads (likely range{' '}
                  {Math.max(0, Math.round(avg - sd))} to {Math.round(avg + sd)}). Counsellors needed: {need(avg, p)} of{' '}
                  {p.counsellors}.
                </p>
                <LineChart
                  labels={data.days.map((r) => fmtD(r.date))}
                  h={190}
                  series={[{ n: 'Qualified', c: 'var(--c1)', v: data.days.map((d) => d.qualified) }]}
                  target={targets[p.phase]}
                />
              </Card>
              <Card title="Channel mix plan" actions={<span className="sub">% of qualified leads by phase</span>}>
                <Table
                  rows={[...channels, { name: <b>Total</b> }]}
                  cols={[
                    channel,
                    col('Now', (r) => (r.key ? rate(r.q, sum(channels, 'q')) : '')),
                    ...byPhase((r, q, i) => {
                      if (!r.key) {
                        const total = channels.reduce((a, c) => a + p.mix[c.key][i], 0)
                        return <Pill c={total === 100 ? 'good' : 'bad'}>{total}%</Pill>
                      }
                      return (
                        <input
                          type="number"
                          min="0"
                          max="100"
                          style={{ width: 65 }}
                          disabled={!edit}
                          aria-label={r.label + ' phase ' + (i + 1)}
                          value={p.mix[r.key][i]}
                          onChange={(e) =>
                            change('mix', {
                              ...p.mix,
                              [r.key]: p.mix[r.key].map((x, j) => (j === i ? Number(e.target.value) : x)),
                            })
                          }
                        />
                      )
                    }),
                  ]}
                />
                <p className="sub">Goal: no single channel above {p.metaMax}% after Phase 2.</p>
              </Card>
            </div>
            <Card title="Leads per day by channel at each phase target">
              <Table rows={channels} cols={[channel, ...byPhase((r, q, i) => num((q * p.mix[r.key][i]) / 100))]} />
            </Card>
          </>
        )
      }}
    </Workspace>
  )
}
export function Budget() {
  return (
    <Workspace page="budget">
      {({ channels, p, edit, change, input }) => {
        const spend = sum(channels, 'spend'),
          fixed = sum(p.fixed, 'v'),
          total = spend + fixed,
          patients = sum(channels, 'pat'),
          revenue = patients * p.avgPkg
        const plan = Object.values(p.plan).reduce((n, v) => n + v, 0)
        const setCost = (i, key, value) =>
          change(
            'fixed',
            p.fixed.map((f, j) => (j === i ? { ...f, [key]: value } : f)),
          )
        return (
          <>
            <div className="grid g4">
              <Kpi label="Ad spend (30 days)" value={inr(spend)} sub="Meta, Google and other channels" />
              <Kpi label="Other marketing cost / month" value={inr(fixed)} sub="Team, production and tools" />
              <Kpi
                label="New-patient revenue (30 days)"
                value={inr(revenue)}
                sub={patients + ' patients × ' + inr(p.avgPkg)}
              />
              <Kpi label="Return on marketing" value={times(revenue, total)} sub="Revenue ÷ total cost" />
            </div>
            <div className="grid g2">
              <Card title="Budget plan vs spend this month" actions={<span className="sub">Month to date</span>}>
                <Table
                  rows={[...channels, { name: <b>Total</b>, actual: sum(channels, 'actual') }]}
                  cols={[
                    col('Channel', (r) => r.name, 0),
                    col('Plan ₹', (r) =>
                      r.key ? (
                        <input
                          aria-label={r.label + ' budget'}
                          type="number"
                          min="0"
                          disabled={!edit}
                          value={p.plan[r.key]}
                          onChange={(e) => change('plan', { ...p.plan, [r.key]: Number(e.target.value) })}
                        />
                      ) : (
                        inr(plan)
                      ),
                    ),
                    col('Spent', (r) => inr(r.actual)),
                    col('Used', (r) => {
                      const v = r.key ? p.plan[r.key] : plan
                      return (
                        <>
                          <span className="sm">{rate(r.actual, v)}</span>
                          <Bar p={v ? (r.actual / v) * 100 : 0} c={r.actual > v ? 'bad' : 'good'} />
                        </>
                      )
                    }),
                    col('Left', (r) => inr((r.key ? p.plan[r.key] : plan) - r.actual)),
                  ]}
                />
              </Card>
              <Card
                title="Other marketing costs per month"
                actions={
                  edit && (
                    <button className="btn sm pri" onClick={() => change('fixed', [...p.fixed, { n: '', v: 0 }])}>
                      ＋ Add cost
                    </button>
                  )
                }
              >
                <div className="stack">
                  {p.fixed.map((f, i) => (
                    <div key={i} className="row">
                      <input
                        disabled={!edit}
                        aria-label={'Cost name ' + (i + 1)}
                        style={{ flex: 1 }}
                        value={f.n}
                        onChange={(e) => setCost(i, 'n', e.target.value)}
                      />
                      <input
                        disabled={!edit}
                        aria-label={'Cost amount ' + (i + 1)}
                        type="number"
                        min="0"
                        value={f.v}
                        onChange={(e) => setCost(i, 'v', Number(e.target.value))}
                      />
                      {edit && (
                        <button
                          className="btn sm"
                          aria-label={'Delete ' + f.n}
                          onClick={() =>
                            change(
                              'fixed',
                              p.fixed.filter((_, j) => i !== j),
                            )
                          }
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                  <b>Total {inr(fixed)}</b>
                  <label className="row sm">Average package value ₹ {input('avgPkg', 'Average package value')}</label>
                </div>
              </Card>
            </div>
            <Card title="Cost per patient, fully loaded">
              <div className="grid g3" style={{ margin: 0 }}>
                {[
                  ['Ad spend only', patients ? inr(spend / patients) : '—'],
                  ['Including team and tools', patients ? inr(total / patients) : '—'],
                  ['Break-even patients per month', p.avgPkg ? Math.ceil(total / p.avgPkg) : '—'],
                ].map(([l, v]) => (
                  <div key={l}>
                    <div className="sub">{l}</div>
                    <b style={{ fontSize: 24 }}>{v}</b>
                  </div>
                ))}
              </div>
            </Card>
            <div style={{ marginTop: 14 }}>
              <Card
                title="Return by channel (30 days)"
                actions={<span className="sub">ROAS = patient revenue ÷ spend</span>}
              >
                <Table
                  rows={channels}
                  cols={[
                    col('Channel', (r) => r.name, 0),
                    col('Spend ₹', (r) => num(r.spend)),
                    col('Qualified', (r) => num(r.q)),
                    col('Patients', (r) => num(r.pat)),
                    col('Revenue ₹', (r) => num(r.pat * p.avgPkg)),
                    col('ROAS', (r) => times(r.pat * p.avgPkg, r.spend)),
                    col('CAC', (r) => (r.pat ? inr(r.spend / r.pat) : '—')),
                  ]}
                />
              </Card>
            </div>
          </>
        )
      }}
    </Workspace>
  )
}
const agreements = [
  ['Speed to lead', 'First call within 5 minutes in working hours', 'Sales Head'],
  ['Lead tagging', 'Every first call tagged: Qualified, Fake, Wrong number, Not interested, Out of area', 'Counsellor'],
  ['Lost reason', 'A reason is mandatory when a lead is marked Lost', 'Counsellor'],
  [
    'Daily numbers',
    "Sales sends contacted, connected, appointments and packages by 10 AM; Marketing sends yesterday's lead count and sources",
    'Analyst',
  ],
  ['Ad context', 'Marketing shares what each campaign promised before it goes live', 'Performance marketer'],
  ['Weekly sync', '30 minutes: quality by source, objections heard, creative requests', 'Marketing Head'],
]
const lists = {
  sources: [
    'Source funnel',
    'Add source',
    [
      ['source', 'Source'],
      ['spend', 'Spend ₹', 'number'],
      ['leads', 'Leads', 'number'],
      ['contacted', 'Contacted', 'number'],
      ['connected', 'Connected', 'number'],
      ['appointments', 'Appointments', 'number'],
      ['attended', 'Attended', 'number'],
      ['patients', 'Patients', 'number'],
    ],
  ],
  context: [
    'Ad context for counsellors',
    'Add campaign context',
    [
      ['campaign', 'Campaign or ad'],
      ['message', 'What the ad promised'],
      ['offer', 'Offer or next step'],
      ['opening', 'Suggested opening line'],
      ['faq', 'Likely questions'],
      ['date', 'Updated', 'date'],
    ],
  ],
  log: [
    'Sales and marketing log',
    'Add entry',
    [
      ['date', 'Date', 'date'],
      ['from', 'From', 'sel', ['Sales', 'Marketing']],
      ['topic', 'Topic'],
      ['decision', 'Decision or ask'],
      ['owner', 'Owner', 'sel', Object.entries(ROLE_LABEL)],
    ],
  ],
}
export function SalesBridge() {
  const [tab, set] = useState('flow')
  const { can } = useAuth()
  const [title, addLabel, columns] = lists[tab] || []
  return (
    <>
      <Tabs
        value={tab}
        onChange={set}
        tabs={[
          ['flow', 'Lead flow & agreements'],
          ['sources', 'Quality feedback to Marketing'],
          ['context', 'Ad context for counsellors'],
          ['log', 'Communication log'],
        ]}
      />
      {tab === 'flow' ? (
        <Workspace page="bridge">
          {({ data, channels, p, avg }) => (
            <>
              <div className="note info" style={{ marginBottom: 14 }}>
                What Sales needs from Marketing: <b>lead flow</b>, quality and the context of each ad.
              </div>
              <div className="grid g2">
                <Card title="Lead flow into Sales" actions={<span className="sub">Last 30 days</span>}>
                  <div className="stack">
                    {channels.map((r) => (
                      <div key={r.key}>
                        <div className="row sm" style={{ justifyContent: 'space-between' }}>
                          {r.name}
                          <b>{r.q} qualified</b>
                        </div>
                        <Bar p={(r.q / Math.max(1, sum(channels, 'q'))) * 100} />
                      </div>
                    ))}
                  </div>
                  <p className="sm" style={{ marginTop: 10 }}>
                    Expected next day: about <b>{Math.round(avg)}</b> qualified leads. Counsellors needed:{' '}
                    <b>{need(avg, p)}</b> of {p.counsellors} on the floor.
                  </p>
                </Card>
                <Funnel funnel={data.funnel} />
              </div>
              <Card title="Agreements between Marketing and Sales">
                <Table
                  rows={agreements}
                  cols={['Topic', 'Agreement', 'Owner'].map((l, i) => col(l, (r) => (i ? r[i] : <b>{r[i]}</b>), 0))}
                />
              </Card>
            </>
          )}
        </Workspace>
      ) : (
        <>
          {tab !== 'log' && (
            <div className="note info" style={{ marginBottom: 14 }}>
              {tab === 'sources'
                ? 'What Marketing needs from Sales: for every source, how many leads were contacted, connected, booked, attended and became patients.'
                : 'Counsellors should know what the lead saw before making the first call.'}
            </div>
          )}
          <CrudList
            key={tab}
            title={title}
            addLabel={addLabel}
            path={base + tab}
            canEdit={can('bridge', 'e')}
            defaults={{ date: todayIST(), from: 'Sales', owner: 'head' }}
            fields={fields(columns)}
            cols={[
              ...columns.map(([k, l, t], i) => ({
                k,
                l,
                n: t === 'number',
                render: (r) => (
                  <>
                    {k === 'owner' ? ROLE_LABEL[r[k]] : t === 'date' ? fmtD(r[k]) : r[k]}{' '}
                    {!i && r.sample && <Pill c="acc">Sample</Pill>}
                  </>
                ),
              })),
              ...(tab === 'sources'
                ? [
                    col('Contact %', (r) => rate(r.contacted, r.leads)),
                    col('Patient %', (r) => rate(r.patients, r.leads)),
                    col('CAC', (r) => (r.patients ? inr(r.spend / r.patients) : '—')),
                  ]
                : []),
            ]}
          />
        </>
      )}
    </>
  )
}
