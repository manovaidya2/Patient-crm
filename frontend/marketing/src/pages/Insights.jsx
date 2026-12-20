import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import {
  Card,
  Table,
  Tabs,
  Kpi,
  Pill,
  PageState,
  FormModal,
  ROLE_LABEL,
  todayIST,
  fmtD,
  num,
  inr,
  useApi,
  act,
} from '../components/ui.jsx'

const base = '/leads/insights'
const metrics = [
  ['Reach and impressions', 'People or views delivered', 'Platform insights'],
  ['CTR (click-through rate)', 'Link clicks ÷ impressions', 'Creatives tab'],
  ['CPC', 'Spend ÷ link clicks', 'Creatives tab'],
  ['CPM', 'Spend ÷ impressions × 1000', 'Creatives tab'],
  ['Hook rate', '3-second views ÷ impressions', 'Creatives tab'],
  ['CPL', 'Spend ÷ leads', 'Tracking, Ads Hub'],
  ['CPQL', 'Spend ÷ qualified leads', 'Tracking, Owner Dashboard'],
  ['Qualified rate', 'Qualified ÷ leads', 'Tracking'],
  ['Fake or wrong rate', 'Fake ÷ leads', 'Tracking'],
  ['Contact rate', 'Contacted ÷ leads (speed to lead)', 'Sales Bridge'],
  ['Connect rate', 'Connected ÷ contacted', 'Sales Bridge'],
  ['Appointment rate', 'Appointments ÷ connected', 'Sales Bridge'],
  ['Show rate', 'Attended ÷ appointments', 'Sales Bridge'],
  ['Package conversion', 'Patients ÷ attended', 'Sales Bridge'],
  ['Cost per appointment', 'Spend ÷ appointments', 'Sales Bridge'],
  ['CAC', 'Spend (or all marketing cost) ÷ new patients', 'Budget & ROI'],
  ['ROAS', 'Patient revenue ÷ ad spend', 'Budget & ROI'],
  ['ROI', '(Revenue − total cost) ÷ total cost', 'Budget & ROI'],
  ['Break-even patients', 'Total cost ÷ average package', 'Budget & ROI'],
  ['Follower growth %', '(Now − start) ÷ start', 'Social Growth'],
  ['Organic vs paid share', 'Organic new ÷ all new followers', 'Social Growth'],
  ['Engagement rate', 'Engagements ÷ reach', 'Social Growth'],
  ['Cost per paid follower', 'Growth spend ÷ paid followers', 'Social Growth'],
  ['Pages indexed', 'Indexed ÷ pages in sitemap', 'SEO Command'],
  ['Keywords in top 10', 'Count of tracked keywords on page one', 'SEO Command'],
  ['Review velocity', 'New reviews per month', 'Reputation'],
  ['Reply time', 'Hours from review to reply', 'Reputation'],
  ['Lead consistency', '1 − (standard deviation ÷ average) of daily qualified leads', 'Owner Dashboard'],
  ['Checklist completion', 'Tasks done ÷ tasks due', 'Scorecards'],
]
const results = [
  ['leads', 'Leads'],
  ['qualified', 'Qualified leads'],
  ['fake', 'Fake or wrong leads', num, true],
  ['spend', 'Ad and marketing spend', inr],
  ['cpql', 'Cost per qualified lead', inr, true],
  ['appointments', 'Appointments'],
  ['patients', 'New patients'],
  ['cpp', 'Cost per patient (ad spend)', inr, true],
  ['revenue', 'New-patient revenue', inr],
  ['romc', 'Return on marketing cost', (x) => x.toFixed(1) + 'x'],
]
function change(current, last, lower) {
  if (current == null || !last) return '—'
  const d = Math.round(((current - last) / last) * 100)
  return (
    <Pill c={d === 0 ? '' : (lower ? d < 0 : d > 0) ? 'good' : 'bad'}>
      {d >= 0 ? '+' : ''}
      {d}%
    </Pill>
  )
}
function Outcomes() {
  const { data, error, loading, reload } = useApi(base + '/outcomes')
  const { can } = useAuth()
  const [editing, setEditing] = useState(false)
  if (!data) return <PageState error={error} loading={loading} />
  const { months, budget, sample } = data
  const costs = budget.fixed.map((f, i) => ({ k: 'fixed' + i, l: f.n + ' ₹', t: 'number', required: true }))
  return (
    <>
      {sample && (
        <div className="note" style={{ marginBottom: 14 }}>
          <b>Sample data.</b> The lead, spend and campaign numbers you see are examples so you can test how the system
          works.
        </div>
      )}
      <Card
        title="Outcomes, month by month"
        actions={<span className="sub">Is the system producing results? Change vs previous month.</span>}
      >
        <Table
          rows={results}
          rowKey={(r) => r[0]}
          cols={[
            { l: 'Outcome', render: (r) => r[1] },
            ...months.map((m) => ({
              l: m.month,
              n: 1,
              render: ([key, , format = num]) => (m[key] == null ? '—' : format(m[key])),
            })),
            { l: 'Change', render: ([key, , , lower]) => change(months[2][key], months[1][key], lower) },
          ]}
        />
        <p className="sub" style={{ marginTop: 8 }}>
          The current month is partial. Return on marketing cost uses fixed monthly costs from{' '}
          {can('settings', 'e') && can('insights', 'e') ? (
            <button
              type="button"
              style={{
                font: 'inherit',
                color: 'inherit',
                background: 'none',
                border: 0,
                padding: 0,
                textDecoration: 'underline',
                cursor: 'pointer',
              }}
              onClick={() => setEditing(true)}
            >
              Budget &amp; ROI
            </button>
          ) : (
            'Budget & ROI'
          )}
          . Revenue is estimated at {inr(budget.avgPkg)} per new patient.
        </p>
      </Card>
      {editing && (
        <FormModal
          title="Budget & ROI"
          fields={[{ k: 'avgPkg', l: 'Average package ₹', t: 'number', required: true }, ...costs]}
          initial={{ avgPkg: budget.avgPkg, ...Object.fromEntries(costs.map((f, i) => [f.k, budget.fixed[i].v])) }}
          onClose={() => setEditing(false)}
          onSubmit={async (v) => {
            await api.put(base + '/budget', { avgPkg: v.avgPkg, fixed: costs.map((f) => v[f.k]) })
            await reload()
          }}
        />
      )}
    </>
  )
}
const fields = [
  { k: 'ins', l: 'Insight (what we learned)', required: true },
  { k: 'ev', l: 'Evidence or metric' },
  { k: 'pl', l: 'Area or platform' },
  {
    k: 'dt',
    l: 'Decision',
    t: 'sel',
    o: ['Add', 'Update', 'Stop or delete', 'Test', 'Keep'],
    req: true,
    required: true,
  },
  { k: 'act', l: 'What we change' },
  { k: 'ow', l: 'Owner', t: 'sel', o: Object.entries(ROLE_LABEL), req: true, required: true },
  { k: 'due', l: 'Due', t: 'date' },
  { k: 'st', l: 'Status', t: 'sel', o: ['Planned', 'Done', 'Dropped'], req: true, required: true },
  { k: 'out', l: 'Outcome after' },
  { k: 'd', l: 'Logged', t: 'date', required: true },
]
const defaults = () => ({ d: todayIST(), ow: 'head', dt: 'Test', st: 'Planned' })
function Suggestions({ reload }) {
  const [list, setList] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const find = async () => {
    setBusy(true)
    setError('')
    setList(null)
    try {
      setList(await api.post(base + '/suggest'))
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const add = async (i) => {
    const x = list[i]
    setList((prev) => prev.map((item, j) => (i === j ? { ...item, saving: true } : item)))
    const result = await act(() => api.post(base + '/log', { ...defaults(), ...x }), 'Added to the insights log')
    setList((prev) => prev.map((item, j) => (i === j ? { ...item, saving: false, added: !!result } : item)))
    if (result) await reload()
  }
  return (
    <div style={{ marginTop: 14 }}>
      <Card
        title="Ask Claude for insights from the last 30 days"
        actions={
          <button className="btn ai" disabled={busy || list?.some((x) => x.saving)} onClick={find}>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              stroke="currentColor"
              fill="none"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
            </svg>{' '}
            Find insights
          </button>
        }
      >
        {busy && <p className="mut">Claude is reading the numbers…</p>}
        {error && <div className="note bad">{error}</div>}
        {list?.length === 0 && <p className="mut">No insights returned.</p>}
        {list?.map((x, i) => (
          <div key={i} className="sev info" style={{ margin: '8px 0' }}>
            <div>
              <b>{x.ins}</b>
              <div className="sm">
                <b>Evidence:</b> {x.ev}
              </div>
              <div className="sm">
                <b>{x.dt}:</b> {x.act}
              </div>
              <button className="btn sm" disabled={x.saving || x.added} onClick={() => add(i)}>
                {x.added ? 'Added' : 'Add to log'}
              </button>
            </div>
          </div>
        ))}
      </Card>
    </div>
  )
}
function Decisions() {
  const { can, user } = useAuth()
  const create = can('insights', 'e')
  const edit = create && !['perf', 'partner'].includes(user.role)
  const path = base + '/log'
  const { data, loading, error, reload } = useApi(path)
  const [row, setRow] = useState(null)
  const items = data?.items || []
  return (
    <PageState loading={loading} error={error}>
      <div className="grid g4">
        <Kpi label="Insights logged" value={items.length} sub="All time" />
        <Kpi label="Decisions pending" value={items.filter((x) => x.st === 'Planned').length} sub="Planned, not done" />
        <Kpi label="Done" value={items.filter((x) => x.st === 'Done').length} sub="Strategy changes made" />
        <Kpi label="Outcome recorded" value={items.filter((x) => x.out).length} sub="Results written back" />
      </div>
      <div className="note info" style={{ marginBottom: 14 }}>
        The loop: <b>Insight</b> from the numbers, <b>Decision</b> (add, update, stop, test or keep), <b>Action</b> with
        an owner, then <b>Outcome</b>. Every strategy change should have a row here.
      </div>
      <Card
        title="Insights and decisions"
        actions={
          create && (
            <button className="btn pri" onClick={() => setRow(defaults())}>
              ＋ Log an insight
            </button>
          )
        }
      >
        <Table
          rows={items}
          empty="Nothing here yet. Log an insight to start."
          cols={fields.map(({ k, l, t }) => ({
            k,
            l,
            render: (r) => {
              if (k === 'ins')
                return edit ? (
                  <button
                    style={{
                      background: 'none',
                      border: 0,
                      padding: 0,
                      font: 'inherit',
                      color: 'var(--accent)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      overflowWrap: 'anywhere',
                    }}
                    onClick={() => setRow(r)}
                  >
                    {r.ins}
                  </button>
                ) : (
                  <b>{r.ins}</b>
                )
              if (t === 'date') return fmtD(r[k])
              if (k === 'ow') return ROLE_LABEL[r.ow]
              if (t === 'sel') return <Pill c={r[k] === 'Done' ? 'good' : ''}>{r[k]}</Pill>
              return r[k] || '—'
            },
          }))}
        />
      </Card>
      {create && <Suggestions reload={reload} />}
      {row && (
        <FormModal
          title={row._id ? 'Edit insight' : 'Log an insight'}
          fields={fields}
          initial={row}
          onClose={() => setRow(null)}
          onSubmit={async (v) => {
            if (row._id) await api.patch(path + '/' + row._id, v)
            else await api.post(path, v)
            await reload()
          }}
          onDelete={
            row._id
              ? async () => {
                  if (!window.confirm('Delete this insight?')) return null
                  await api.del(path + '/' + row._id)
                  await reload()
                }
              : undefined
          }
        />
      )}
    </PageState>
  )
}
export default function Insights() {
  const [tab, setTab] = useState('res')
  return (
    <>
      <Tabs
        tabs={[
          ['res', 'Outcomes'],
          ['log', 'Insights & decisions'],
          ['met', 'Metrics library'],
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'res' ? (
        <Outcomes />
      ) : tab === 'log' ? (
        <Decisions />
      ) : (
        <Card
          title="Metrics library"
          actions={<span className="sub">What each number means and where it is tracked</span>}
        >
          <Table
            rows={metrics}
            rowKey={(r) => r[0]}
            cols={[
              { l: 'Metric', render: (m) => <b>{m[0]}</b> },
              { l: 'How it is calculated', render: (m) => m[1] },
              { l: 'Where', render: (m) => m[2] },
            ]}
          />
        </Card>
      )}
    </>
  )
}
