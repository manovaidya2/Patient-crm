import { useState } from 'react'
import { addDays, Card, fmtD, fmtDT, inr, num, PageState, pct, Pill, ROLE_LABEL, Table, Tabs, todayIST, useApi } from '../components/ui.jsx'

export default function Reports() {
  const [tab, setTab] = useState('weekly')
  const [date, setDate] = useState(addDays(todayIST(), -1))
  const to = addDays(todayIST(), -1)
  const w = useApi(tab === 'weekly' ? `/leads/daily?from=${addDays(to, -6)}&to=${to}` : null)
  const p = useApi(tab === 'weekly' ? `/leads/daily?from=${addDays(to, -13)}&to=${addDays(to, -7)}` : null)
  const eod = useApi(tab === 'eod' ? `/tasks/eod?date=${date}` : null)
  const t = w.data?.totals
  const pt = p.data?.totals
  const delta = (a, b) => (a !== null && a !== undefined && b ? `${a >= b ? '▲' : '▼'} ${Math.abs(((a - b) / b) * 100).toFixed(0)}%` : '')
  return (
    <>
      <Tabs value={tab} onChange={setTab} tabs={[['weekly', 'Weekly numbers'], ['eod', 'End-of-day reports']]} />
      {tab === 'weekly' && (
        <PageState loading={w.loading} error={w.error}>
          {t && (
            <Card title={`Last 7 days (${fmtD(addDays(to, -6))} – ${fmtD(to)}) vs the 7 before`} sub="Every number traces to the daily channel table">
              <Table rowKey={(r) => r.l} rows={[
                { l: 'Spend', a: inr(t.spend), b: inr(pt?.spend), d: delta(t.spend, pt?.spend) },
                { l: 'Leads', a: num(t.leads), b: num(pt?.leads), d: delta(t.leads, pt?.leads) },
                { l: 'Qualified', a: num(t.qualified), b: num(pt?.qualified), d: delta(t.qualified, pt?.qualified) },
                { l: 'CPQL', a: inr(t.cpql), b: inr(pt?.cpql), d: delta(t.cpql, pt?.cpql) },
                { l: 'Qualified rate', a: pct(t.qualRate), b: pct(pt?.qualRate), d: '' },
                { l: 'Fake / wrong rate', a: pct(t.fakeRate), b: pct(pt?.fakeRate), d: '' },
                { l: 'Appointments', a: num(t.appointments), b: num(pt?.appointments), d: delta(t.appointments, pt?.appointments) },
                { l: 'Patients', a: num(t.patients), b: num(pt?.patients), d: delta(t.patients, pt?.patients) },
                { l: 'Cost per patient', a: inr(t.cpp), b: inr(pt?.cpp), d: '' },
              ]} cols={[{ k: 'l', l: 'Metric' }, { k: 'a', l: 'This week', n: 1 }, { k: 'b', l: 'Previous', n: 1 }, { k: 'd', l: 'Change', n: 1 }]} />
            </Card>
          )}
        </PageState>
      )}
      {tab === 'eod' && (
        <Card title="End-of-day reports" actions={<input type="date" value={date} onChange={(e) => setDate(e.target.value)} />}>
          <PageState loading={eod.loading} error={eod.error}>
            <Table rows={eod.data?.items} cols={[{ k: 'u', l: 'Person', render: (r) => `${r.user?.name} · ${ROLE_LABEL[r.role]}` }, { k: 'done', l: 'Done' }, { k: 'blockers', l: 'Blocking' }, { k: 'plan', l: 'Tomorrow' }, { k: 'at', l: 'Submitted', render: (r) => <>{fmtDT(r.submittedAt)} {r.late && <Pill c="warn">late</Pill>}</> }]} empty="No reports for this date." />
          </PageState>
        </Card>
      )}
    </>
  )
}
