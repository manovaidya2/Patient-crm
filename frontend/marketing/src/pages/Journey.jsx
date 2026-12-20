import { useState } from 'react'
import { api } from '../api/client.js'
import { Workspace } from './LeadPlanning.jsx'
import { base, col, sum, rate, times, fields } from './leadHelpers.js'
import { act, addDays, Bar, Card, FormModal, Kpi, Table, Tabs, fmtD, inr, num } from '../components/ui.jsx'
const tabs = [
  ['ov', 'Overview'],
  ['coh', 'Daily cohorts'],
  ['camp', 'By campaign and source'],
  ['speed', 'Speed and steps'],
  ['sync', 'Send to Meta and Google'],
]
const dims = [
  ['campaign', 'Campaign'],
  ['source', 'Lead source'],
  ['disease', 'Disease'],
  ['concern', 'Main concern'],
  ['city', 'City'],
  ['ad', 'Ad'],
]
const events = [
  ['qualified', 'Qualified lead', 'QualifiedLead', 'Lead qualified'],
  ['appointments', 'Appointment booked', 'Schedule', 'Consultation booked'],
  ['consulted', 'Consultation done', 'ConsultationDone', 'Consultation attended'],
  ['patients', 'Package purchased', 'Purchase', 'Treatment purchased'],
]
const cost = (s, n) => (n ? inr(s / n) : '—')
const known = (rows, k) => (rows.some((r) => r[k] != null) ? sum(rows, k) : null)
function aggregate(rows, label) {
  const totals = Object.fromEntries(
    ['spend', 'leads', 'qualified', 'appointments', 'patients', 'revenue'].map((k) => [k, sum(rows, k)]),
  )
  return {
    ...totals,
    label,
    rows,
    contacted: known(rows, 'contacted'),
    consulted: known(rows, 'consulted'),
    open: known(rows, 'open'),
  }
}
function by(rows, k) {
  const groups = new Map()
  for (const r of rows) {
    const key = r[k] || 'Not recorded'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(r)
  }
  return [...groups].map(([label, list]) => aggregate(list, label)).sort((a, b) => b.leads - a.leads)
}
function CohortTable({ items, onRow, days }) {
  return (
    <Table
      rows={items}
      onRow={onRow}
      cols={[
        col(days ? 'Date' : 'Group', (r) => <b>{days ? fmtD(r.label) : r.label}</b>, 0),
        col('Spend', (r) => inr(r.spend)),
        col('Leads', (r) => num(r.leads)),
        col('CPL', (r) => cost(r.spend, r.leads)),
        ...['Contacted', 'Qualified', 'Booked', 'Consulted', 'Won'].map((l, i) =>
          col(l, (r) => num(r[['contacted', 'qualified', 'appointments', 'consulted', 'patients'][i]])),
        ),
        col('Cost per patient', (r) => cost(r.spend, r.patients)),
        col('Revenue', (r) => inr(r.revenue)),
        col('ROAS', (r) => times(r.revenue, r.spend)),
        col('Still open', (r) => num(r.open)),
      ]}
    />
  )
}
function Speed({ rows }) {
  const pairs = [
    ['Lead to first call', 'firstCall', 'contacted'],
    ['Lead to qualified', 'qualification', 'qualified'],
    ['Lead to consultation booked', 'booking', 'appointments'],
    ['Lead to consultation attended', 'consultation', 'consulted'],
    ['Lead to package purchased', 'purchase', 'patients'],
    ['Touches before purchase', 'touches', 'patients'],
  ]
  const timings = pairs.map(([label, k, weight]) => {
    const measured = rows.filter((r) => r[k] != null && r[weight]).sort((a, b) => a[k] - b[k])
    const count = sum(measured, weight)
    const format = (v) => (!count ? '—' : num(v, 1) + (k === 'firstCall' ? ' min' : k === 'touches' ? '' : ' days'))
    let cumulative = 0
    const median = measured.find((r) => (cumulative += r[weight]) >= count / 2)
    return {
      label,
      count,
      median: format(median?.[k]),
      avg: format(measured.reduce((n, r) => n + r[k] * r[weight], 0) / count),
    }
  })
  const won = sum(
    rows.filter((r) => r.purchase != null),
    'patients',
  )
  return (
    <>
      <div className="grid g2">
        <Card title="Time between steps">
          <Table
            rows={timings}
            cols={[
              { k: 'label', l: 'Step' },
              { k: 'median', l: 'Median' },
              { k: 'avg', l: 'Average' },
              { k: 'count', l: 'Leads measured' },
            ]}
          />
        </Card>
        <Card
          title="When conversions happen"
          actions={<span className="sub">{won} patients with recorded timing</span>}
        >
          <div className="stack">
            {[1, 3, 7, 14, 30, 60].map((n) => {
              const count = sum(
                rows.filter((r) => r.purchase != null && r.purchase <= n),
                'patients',
              )
              return (
                <div key={n}>
                  <div className="row sm" style={{ justifyContent: 'space-between' }}>
                    Within {n} day{n > 1 ? 's' : ''} of the lead{' '}
                    <b>
                      {count} · {rate(count, won)}
                    </b>
                  </div>
                  <Bar p={won ? (count / won) * 100 : 0} c="good" />
                </div>
              )
            })}
          </div>
        </Card>
      </div>
      <Card title="Conversion by disease">
        <CohortTable items={by(rows, 'disease')} />
      </Card>
    </>
  )
}
function Sync({ rows, edit, reload }) {
  const [busy, set] = useState(false)
  const exportRows = async (list, channel) => {
    set(true)
    await act(async () => {
      const lines = ['Demo cohort,Date,Event,Count,Value INR']
      for (const r of list)
        for (const ev of events)
          if (r[ev[0]])
            lines.push(
              [
                'DEMO-' + r._id,
                r.date,
                ev[channel === 'meta' ? 2 : 3],
                r[ev[0]],
                ev[0] === 'patients' ? r.revenue : 0,
              ].join(','),
            )
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv' }))
      a.download = channel + '-demo-conversions.csv'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      await api.post(base + 'export', { channel, ids: list.map((r) => r._id) })
      await reload()
    }, 'Demo CSV exported')
    set(false)
  }
  return (
    <>
      <div className="note info" style={{ marginBottom: 12 }}>
        Demo exports contain grouped counts only. No personal identifiers or events are sent to ad platforms.
      </div>
      <div className="grid g2">
        {['meta', 'google'].map((channel) => {
          const list = rows.filter((r) => r.channel === channel && r.sample && r.daily)
          const waiting = list.filter((r) => !r.exportedAt)
          const count = (arr) => events.reduce((n, [k]) => n + sum(arr, k), 0)
          return (
            <Card
              key={channel}
              title={
                channel === 'meta' ? 'Meta (Conversions API, CRM events)' : 'Google Ads (offline conversion import)'
              }
            >
              <div className="grid g2">
                <Kpi label="Waiting to send" value={count(waiting)} sub="events" />
                <Kpi label="Sent or exported" value={count(list) - count(waiting)} sub="events" />
              </div>
              {edit && (
                <button
                  className="btn sm pri"
                  disabled={busy || !count(list)}
                  onClick={() => exportRows(waiting.length ? waiting : list, channel)}
                >
                  {channel === 'meta' ? 'Export CRM events (CSV)' : 'Export offline conversions (CSV)'}
                </button>
              )}
            </Card>
          )
        })}
      </div>
      <Card title="Event mapping">
        <Table
          rows={events}
          cols={[col('CRM event', (r) => r[1], 0), col('Meta', (r) => r[2], 0), col('Google Ads', (r) => r[3], 0)]}
        />
      </Card>
    </>
  )
}
export default function Journey() {
  const [tab, set] = useState('ov'),
    [range, choose] = useState('30'),
    [day, focus] = useState(''),
    [dim, group] = useState('campaign'),
    [modal, show] = useState(false)
  return (
    <Workspace page="smx">
      {({ data, edit, reload, p }) => {
        const today = data.today,
          from = range === 'mtd' ? today.slice(0, 7) + '-01' : addDays(today, 1 - Number(range))
        const cohorts = new Map(data.cohorts.map((r) => [r.daily, r]))
        const channels = Object.fromEntries(data.channels)
        const rows = data.rows
          .filter((r) => r.date >= from)
          .map((r) => ({
            ...cohorts.get(r._id),
            ...r,
            source: channels[r.channel],
            platform: r.channel === 'meta' ? 'Meta' : r.channel === 'google' ? 'Google' : channels[r.channel],
            revenue: r.patients * p.avgPkg,
            open: r.stages ? Math.max(0, r.leads - r.patients - r.stages.lost - r.stages.declined) : null,
          }))
        const extra = data.spend.filter((r) => r.date >= from)
        const allRows = [...rows, ...extra.map((r) => ({ ...r, spend: r.amount }))]
        const total = aggregate(allRows, 'Total')
        const days = []
        for (let d = today; d >= from; d = addDays(d, -1))
          days.push(
            aggregate(
              allRows.filter((r) => r.date === d),
              d,
            ),
          )
        const steps = [
          ['Spend', inr(total.spend)],
          ['Leads', total.leads],
          ['Contacted', total.contacted],
          ['Qualified', total.qualified],
          ['Consultation booked', total.appointments],
          ['Consulted', total.consulted],
          ['Patients (package taken)', total.patients],
        ]
        const detail = days.find((r) => r.label === day)
        return (
          <>
            <Tabs
              tabs={tabs}
              value={tab}
              onChange={(v) => {
                set(v)
                focus('')
              }}
            />
            {!detail && tab !== 'sync' && (
              <div className="row" style={{ marginBottom: 12 }}>
                {[
                  ['7', '7 days'],
                  ['14', '14 days'],
                  ['30', '30 days'],
                  ['mtd', 'This month'],
                  ['90', '90 days'],
                ].map(([k, l]) => (
                  <button className={'btn sm ' + (k === range ? 'pri' : '')} key={k} onClick={() => choose(k)}>
                    {l}
                  </button>
                ))}
                <span className="sub">
                  Leads created {fmtD(from)} to {fmtD(today)}, followed to today
                </span>
              </div>
            )}
            {tab === 'ov' && (
              <>
                <div className="grid g4">
                  <Kpi label="Ad spend" value={inr(total.spend)} sub="All recorded channels" />
                  <Kpi
                    label="Revenue from these leads"
                    value={inr(total.revenue)}
                    sub={'Estimated at ' + inr(p.avgPkg) + ' per patient'}
                  />
                  <Kpi label="ROAS" value={times(total.revenue, total.spend)} sub="Package revenue ÷ spend" />
                  <Kpi
                    label="Lead to patient"
                    value={rate(total.patients, total.leads)}
                    sub={total.patients + ' patients'}
                  />
                </div>
                <div style={{ marginBottom: 14 }}>
                  <Card title="From rupee to patient">
                    <div className="stack">
                      {steps.map(([label, v], i) => (
                        <div key={label}>
                          <div className="row sm" style={{ justifyContent: 'space-between' }}>
                            <b>{label}</b>
                            <span>
                              {v ?? '—'} {i > 0 && v > 0 ? ' · ' + cost(total.spend, v) + ' each' : ''}
                            </span>
                          </div>
                          <Bar p={!i ? 100 : total.leads ? (v / total.leads) * 100 : 0} />
                        </div>
                      ))}
                    </div>
                  </Card>
                </div>
                <Card title="By platform">
                  <CohortTable items={[...by(allRows, 'platform'), total]} />
                </Card>
              </>
            )}
            {tab === 'coh' &&
              (detail ? (
                <>
                  <button className="btn sm" onClick={() => focus('')}>
                    ← All days
                  </button>
                  <Card title={'What happened to the ' + detail.leads + ' leads of ' + fmtD(day)}>
                    <CohortTable items={[...by(detail.rows, 'source'), detail]} />
                  </Card>
                </>
              ) : (
                <>
                  <div className="note info">
                    Each row follows the leads created on that day. Select a day to see the breakdown by source.
                  </div>
                  <Card>
                    <CohortTable days items={days} onRow={(r) => focus(r.label)} />
                  </Card>
                </>
              ))}
            {tab === 'camp' && (
              <>
                <div className="row" style={{ marginBottom: 12 }}>
                  <label className="sel">
                    Group by
                    <select value={dim} onChange={(e) => group(e.target.value)}>
                      {dims.map(([k, l]) => (
                        <option key={k} value={k}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </label>
                  {edit && (
                    <button className="btn pri sm" onClick={() => show(true)}>
                      ＋ Add spend
                    </button>
                  )}
                </div>
                <Card>
                  <CohortTable items={[...by(allRows, dim), total]} />
                </Card>
                {modal && (
                  <FormModal
                    title="Add spend"
                    fields={fields([
                      ['date', 'Date', 'date'],
                      ['platform', 'Platform', 'sel', ['Meta', 'Google']],
                      ['campaign', 'Campaign'],
                      ['amount', 'Spend ₹', 'number'],
                    ])}
                    initial={{ date: today, platform: 'Meta' }}
                    onClose={() => show(false)}
                    onSubmit={async (v) => {
                      if (!v.amount || v.amount < 0 || v.date > today || !v.campaign?.trim())
                        throw Error('Enter a valid date, campaign and positive amount.')
                      await api.post(base + 'spend', v)
                      await reload()
                    }}
                  />
                )}
              </>
            )}
            {tab === 'speed' && <Speed rows={rows} />}
            {tab === 'sync' && <Sync edit={edit} reload={reload} rows={rows} />}
            <p className="sub" style={{ marginTop: 10 }}>
              Stage, source and timing breakdowns use recorded data only. Demo cohorts use simulated timings.
            </p>
          </>
        )
      }}
    </Workspace>
  )
}
