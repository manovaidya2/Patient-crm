import { useState } from 'react'
import {
  addDays,
  Card,
  fmtD,
  fmtDT,
  inr,
  num,
  PageState,
  pct,
  Pill,
  ROLE_LABEL,
  Table,
  Tabs,
  toast,
  todayIST,
  useApi,
} from '../components/ui.jsx'

import { api } from '../api/client.js'
import './Reports.css'

const periods = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' }

function ReportIcon({ spark = false }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        d={
          spark
            ? 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z'
            : 'M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2z M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'
        }
      />
    </svg>
  )
}

export default function Reports() {
  const [period, setPeriod] = useState('daily')
  const [views, setViews] = useState({})
  const { data, loading, error } = useApi('/leads/reports')
  const report = data?.[period]
  const view = views[period]
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report)
      toast('Copied')
    } catch {
      const range = document.createRange()
      range.selectNodeContents(document.getElementById('rpt'))
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      toast('Report selected. Use Copy on your device.')
    }
  }
  const analyze = async () => {
    const update = (value) => setViews((previous) => ({ ...previous, [period]: value }))
    update({ busy: true })
    try {
      const { analysis } = await api.post('/leads/reports/' + period + '/analysis')
      update({ analysis })
    } catch (err) {
      update({ error: err.message || 'Could not get a reply. Try again.' })
    }
  }
  return (
    <div className="marketing-reports">
      <Tabs value={period} onChange={setPeriod} tabs={Object.entries(periods)} />
      <div className="grid g21">
        <Card
          title={periods[period] + ' report'}
          actions={
            <>
              <button className="btn sm" disabled={!report} onClick={copy}>
                <ReportIcon /> Copy
              </button>
              <button className="btn sm ai" disabled={!report || data?.empty || view?.busy} onClick={analyze}>
                <ReportIcon spark /> Add Claude's view
              </button>
            </>
          }
        >
          <PageState loading={loading} error={error}>
            <pre id="rpt">{report}</pre>
            <div className="report-analysis" aria-live="polite">
              {view?.busy && <p className="mut">Claude is reading the numbers…</p>}
              {view?.error && <div className="note bad">{view.error}</div>}
              {view?.analysis && (
                <div className="note info">
                  <b>Claude's view</b>
                  <div>{view.analysis}</div>
                </div>
              )}
            </div>
          </PageState>
        </Card>
        <div className="card">
          <h3>How reports work</h3>
          <p className="sm mut">
            Reports are built from the numbers entered in Tracking &amp; Lead Quality and the task completion in the
            Platforms Hub. Copy the text into WhatsApp or email. Later, the developer can send the daily report
            automatically at 10:30 AM.
          </p>
          <div className="stack">
            {Object.entries({
              Daily: 'Marketing Head receives by 10:30 AM',
              Weekly: 'Reviewed in the Monday meeting',
              Monthly: 'Owner strategy review',
            }).map(([name, detail]) => (
              <div key={name} className="sev info">
                <div>
                  <b>{name}</b>
                  <span className="sm">{detail}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <ReportDetails tab="weekly" title="Weekly numbers" />
      <ReportDetails tab="eod" title="End-of-day reports" />
    </div>
  )
}

function ReportDetails({ tab, title }) {
  const [open, setOpen] = useState(false)
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{title}</summary>
      {open && <ReportTable tab={tab} />}
    </details>
  )
}

function ReportTable({ tab }) {
  const [date, setDate] = useState(addDays(todayIST(), -1))
  const to = addDays(todayIST(), -1)
  const w = useApi(tab === 'weekly' ? `/leads/daily?from=${addDays(to, -6)}&to=${to}` : null)
  const p = useApi(tab === 'weekly' ? `/leads/daily?from=${addDays(to, -13)}&to=${addDays(to, -7)}` : null)
  const eod = useApi(tab === 'eod' ? `/tasks/eod?date=${date}` : null)
  const t = w.data?.totals
  const pt = p.data?.totals
  const delta = (a, b) =>
    a !== null && a !== undefined && b ? `${a >= b ? '▲' : '▼'} ${Math.abs(((a - b) / b) * 100).toFixed(0)}%` : ''
  return (
    <>
      {tab === 'weekly' && (
        <PageState loading={w.loading} error={w.error}>
          {t && (
            <Card
              title={`Last 7 days (${fmtD(addDays(to, -6))} – ${fmtD(to)}) vs the 7 before`}
              sub="Every number traces to the daily channel table"
            >
              <Table
                rowKey={(r) => r.l}
                rows={[
                  { l: 'Spend', a: inr(t.spend), b: inr(pt?.spend), d: delta(t.spend, pt?.spend) },
                  { l: 'Leads', a: num(t.leads), b: num(pt?.leads), d: delta(t.leads, pt?.leads) },
                  { l: 'Qualified', a: num(t.qualified), b: num(pt?.qualified), d: delta(t.qualified, pt?.qualified) },
                  { l: 'CPQL', a: inr(t.cpql), b: inr(pt?.cpql), d: delta(t.cpql, pt?.cpql) },
                  { l: 'Qualified rate', a: pct(t.qualRate), b: pct(pt?.qualRate), d: '' },
                  { l: 'Fake / wrong rate', a: pct(t.fakeRate), b: pct(pt?.fakeRate), d: '' },
                  {
                    l: 'Appointments',
                    a: num(t.appointments),
                    b: num(pt?.appointments),
                    d: delta(t.appointments, pt?.appointments),
                  },
                  { l: 'Patients', a: num(t.patients), b: num(pt?.patients), d: delta(t.patients, pt?.patients) },
                  { l: 'Cost per patient', a: inr(t.cpp), b: inr(pt?.cpp), d: '' },
                ]}
                cols={[
                  { k: 'l', l: 'Metric' },
                  { k: 'a', l: 'This week', n: 1 },
                  { k: 'b', l: 'Previous', n: 1 },
                  { k: 'd', l: 'Change', n: 1 },
                ]}
              />
            </Card>
          )}
        </PageState>
      )}
      {tab === 'eod' && (
        <Card
          title="End-of-day reports"
          actions={<input type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        >
          <PageState loading={eod.loading} error={eod.error}>
            <Table
              rows={eod.data?.items}
              cols={[
                { k: 'u', l: 'Person', render: (r) => `${r.user?.name} · ${ROLE_LABEL[r.role]}` },
                { k: 'done', l: 'Done' },
                { k: 'blockers', l: 'Blocking' },
                { k: 'plan', l: 'Tomorrow' },
                {
                  k: 'at',
                  l: 'Submitted',
                  render: (r) => (
                    <>
                      {fmtDT(r.submittedAt)} {r.late && <Pill c="warn">late</Pill>}
                    </>
                  ),
                },
              ]}
              empty="No reports for this date."
            />
          </PageState>
        </Card>
      )}
    </>
  )
}
