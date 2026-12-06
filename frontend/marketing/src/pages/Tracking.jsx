import { useState } from 'react'
import { api } from '../api/client.js'
import { useQueuedChecks } from '../api/checkSaves.js'
import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { act, addDays, Card, fmtD, inr, Modal, num, PageState, pct, Pill, Table, Tabs, todayIST, useApi } from '../components/ui.jsx'

const F = [['spend', 'Spend ₹'], ['leads', 'Leads'], ['qualified', 'Qualified'], ['fake', 'Fake / wrong'], ['appointments', 'Appointments'], ['patients', 'Patients']]

function EntryForm({ channels, rows, onSaved }) {
  const [date, setDate] = useState(addDays(todayIST(), -1))
  const existing = Object.fromEntries(rows.filter((r) => r.date === date).map((r) => [r.channel, r]))
  const [vals, setVals] = useState({})
  const get = (ch, f) => vals[`${date}|${ch}|${f}`] ?? existing[ch]?.[f] ?? ''
  const set = (ch, f, v) => setVals((o) => ({ ...o, [`${date}|${ch}|${f}`]: v }))
  const save = async () => {
    const body = { channels: Object.fromEntries(channels.map(([ch]) => [ch, Object.fromEntries(F.map(([f]) => [f, Number(get(ch, f)) || 0]))])) }
    if (await act(() => api.put(`/leads/daily/${date}`, body), 'Numbers saved')) onSaved()
  }
  return (
    <Card title="Enter a day's numbers" sub="Fallback until the Meta, Google and CRM jobs run. Lead counts only, never names or phone numbers." actions={<input type="date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value)} />}>
      <div className="tw">
        <table className="tbl">
          <thead><tr><th>Channel</th>{F.map(([, l]) => <th key={l} className="n">{l}</th>)}</tr></thead>
          <tbody>{channels.map(([ch, name]) => <tr key={ch}><td>{name}</td>{F.map(([f]) => <td key={f} className="n"><input type="number" min="0" value={get(ch, f)} onChange={(e) => set(ch, f, e.target.value)} /></td>)}</tr>)}</tbody>
        </table>
      </div>
      <div className="row end" style={{ marginTop: 10 }}><button className="btn pri" onClick={save}>Save {fmtD(date)}</button></div>
    </Card>
  )
}

export default function Tracking() {
  const { user, can } = useAuth()
  const [tab, setTab] = useState('daily')
  const { data, loading, error, reload } = useApi(tab === 'daily' || tab === 'enter' ? '/leads/daily' : null)
  const quality = useApi(tab === 'quality' ? '/leads/quality' : null)
  const checklist = useApi(tab === 'setup' ? '/admin/tracking' : null)
  const checks = useQueuedChecks('/admin/tracking')
  const [csv, setCsv] = useState(false)
  const [fix, setFix] = useState(null)
  const setTrackingCheck = (row, done) => checks.save(row, done, async (checked) => {
    const { item } = await api.patch(`/admin/tracking/${row._id}`, { done: checked })
    return (current) => ({ ...current, items: current.items.map((r) => r._id === row._id ? item : r) })
  })
  const days = data ? [...new Set(data.items.map((r) => r.date))] : []
  const dayRow = (d) => {
    const rs = data.items.filter((r) => r.date === d)
    const s = (k) => rs.reduce((a, r) => a + (r[k] || 0), 0)
    return { date: d, spend: s('spend'), leads: s('leads'), qualified: s('qualified'), fake: s('fake'), appointments: s('appointments'), patients: s('patients'), confirmed: rs.every((r) => r.confirmedAt), corrected: rs.some((r) => r.corrections?.length), settling: d >= data.settlingFrom }
  }
  return (
    <>
      <Tabs value={!can('track', 'e') && tab === 'enter' ? 'daily' : tab} onChange={setTab} tabs={[['daily', 'Daily numbers'], ...(can('track', 'e') ? [['enter', 'Enter / import']] : []), ['quality', 'Data quality'], ['campaigns', 'Campaigns'], ['setup', 'Tracking setup']]} />
      <PageState loading={loading} error={error}>
        {data && (tab === 'daily' || (tab === 'enter' && !can('track', 'e'))) && (
          <>
            <div className="grid g4">
              {[['Spend (30 days)', inr(data.totals.spend)], ['Qualified', num(data.totals.qualified)], ['CPQL', inr(data.totals.cpql)], ['Fake rate', pct(data.totals.fakeRate)]].map(([l, v]) => <div key={l} className="card kpi"><div className="l">{l}</div><div className="v">{v}</div></div>)}
            </div>
            <Card title="Daily funnel (all channels)" sub="CPL = spend ÷ leads; CPQL = spend ÷ qualified. A lead counts on the day it was created, so the last 3 days are still settling.">
              <Table rows={days.map(dayRow)} rowKey={(r) => r.date} cols={[
                { k: 'date', l: 'Date', render: (r) => <>{fmtD(r.date)} {r.settling && <Pill c="warn">settling</Pill>} {r.corrected && <Pill c="info">corrected</Pill>}</> },
                ...F.map(([k, l]) => ({ k, l, n: 1, render: (r) => (k === 'spend' ? inr(r[k]) : num(r[k])) })),
                { k: 'cpql', l: 'CPQL', n: 1, render: (r) => (r.qualified ? inr(r.spend / r.qualified) : '–') },
                { k: 'confirmed', l: '', render: (r) => (r.confirmed ? <Pill c="good">Confirmed</Pill> : can('track', 'e') ? <button className="btn sm" onClick={async () => (await act(() => api.post(`/leads/daily/${r.date}/confirm`), 'Confirmed')) && reload()}>Confirm</button> : <Pill c="warn">Unconfirmed</Pill>) },
              ]} />
            </Card>
            {user.role === 'analyst' && can('track', 'e') && (
              <Card title="Correct a number" sub="Analyst only. Needs a reason; writes an audit row and shows a marker.">
                <Table rows={data.items.slice(0, 60)} cols={[{ k: 'date', l: 'Date', render: (r) => fmtD(r.date) }, { k: 'channel', l: 'Channel' }, ...F.map(([k, l]) => ({ k, l, n: 1 })), { k: 'x', l: '', render: (r) => <button className="btn sm" onClick={() => setFix(r)}>Correct</button> }]} />
              </Card>
            )}
          </>
        )}
        {data && tab === 'enter' && can('track', 'e') && (
          <>
            <EntryForm channels={data.channels} rows={data.items} onSaved={reload} />
            <div className="row"><button className="btn" onClick={() => setCsv(true)}>Paste CSV</button></div>
          </>
        )}
        {tab === 'quality' && <Card title="Data-quality list" sub="Check at 08:30: unattributed leads, spend with no leads, leads with no spend, jumps over 50% day on day."><Table rows={quality.data?.issues} rowKey={(r, i) => i} cols={[{ k: 'date', l: 'Date', render: (r) => fmtD(r.date) }, { k: 'channel', l: 'Channel' }, { k: 'text', l: 'Issue' }]} empty="No data-quality issues." /></Card>}
        {tab === 'campaigns' && (
          <CrudList title="Campaigns" sub="Structure syncs daily from Meta and Google Ads in production. Leads with no UTM match show as Unattributed." path="/leads/campaigns" canEdit={can('track', 'e')}
            cols={[{ k: 'name', l: 'Name' }, { k: 'platform', l: 'Platform' }, { k: 'segment', l: 'Segment' }, { k: 'status', l: 'Status' }, { k: 'dailyBudget', l: '₹/day', n: 1 }, { k: 'spend', l: 'Spend', n: 1, render: (r) => inr(r.spend) }, { k: 'qualified', l: 'Qualified', n: 1 }, { k: 'cpql', l: 'CPQL', n: 1, render: (r) => (r.qualified ? inr(r.spend / r.qualified) : '–') }]}
            defaults={{ platform: 'meta', status: 'Active' }}
            fields={[{ k: 'name', l: 'Campaign name (naming rule)', full: 1 }, { k: 'platform', l: 'Platform', t: 'sel', req: 1, o: [['meta', 'Meta'], ['google', 'Google']] }, { k: 'objective', l: 'Objective' }, { k: 'status', l: 'Status' }, { k: 'dailyBudget', l: 'Daily budget ₹', t: 'number' }, { k: 'funnel', l: 'Funnel stage' }, { k: 'segment', l: 'Segment', t: 'sel', o: ['S1', 'S2', 'S3', 'S4', 'S5'] }, { k: 'spend', l: 'Spend', t: 'number' }, { k: 'impressions', l: 'Impressions', t: 'number' }, { k: 'clicks', l: 'Clicks', t: 'number' }, { k: 'leads', l: 'Leads', t: 'number' }, { k: 'qualified', l: 'Qualified', t: 'number' }]} />
        )}
        {tab === 'setup' && (
          <Card title="Tracking setup checklist" sub="UTM on every ad and link: utm_source, utm_medium, utm_campaign, utm_content. Without it a lead cannot be tied to a patient.">
            <PageState loading={checklist.loading} error={checklist.error}>
              {(checklist.data?.items || []).map((item) => {
                const done = checks.value(item)
                const saving = checks.saving(item._id)
                return (
                  <label key={item._id} className={`chk ${done ? 'done' : ''}`} aria-busy={saving}>
                    <input type="checkbox" checked={done} disabled={!can('track', 'e')} onChange={(e) => setTrackingCheck(item, e.target.checked)} />
                    <div className="t">{item.text} {saving && <Pill>Saving…</Pill>}</div>
                  </label>
                )
              })}
            </PageState>
          </Card>
        )}
      </PageState>
      {csv && <CsvDaily onClose={() => setCsv(false)} onDone={reload} />}
      {fix && <FixModal row={fix} onClose={() => setFix(null)} onDone={reload} />}
    </>
  )
}

function CsvDaily({ onClose, onDone }) {
  const [text, setText] = useState('')
  const [res, setRes] = useState(null)
  return (
    <Modal title="Paste daily numbers" onClose={onClose}>
      <p className="sub">date, channel (meta, google, seo, social, ref, events), spend, leads, qualified, fake, appointments, patients. Re-importing the same date and channel replaces it.</p>
      <textarea style={{ minHeight: 160 }} value={text} onChange={(e) => setText(e.target.value)} />
      {res && <div className="note info">{res.written} rows saved. {res.errors.join(' ')}</div>}
      <div className="row end"><button className="btn pri" onClick={async () => { const r = await act(() => api.post('/leads/daily/csv', { csv: text })); if (r) { setRes(r); onDone() } }}>Import</button></div>
    </Modal>
  )
}

function FixModal({ row, onClose, onDone }) {
  const [v, setV] = useState({ field: 'leads', value: row.leads, reason: '' })
  return (
    <Modal title={`Correct ${row.channel} on ${fmtD(row.date)}`} onClose={onClose}>
      <div className="fgrid">
        <label>Field<select value={v.field} onChange={(e) => setV({ ...v, field: e.target.value, value: row[e.target.value] })}>{F.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>New value<input type="number" value={v.value} onChange={(e) => setV({ ...v, value: e.target.value })} /></label>
        <label className="full">Reason (at least 10 characters)<textarea value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></label>
      </div>
      <div className="row end"><button className="btn pri" onClick={async () => { if (await act(() => api.post(`/leads/daily/${row.date}/${row.channel}/correct`, v), 'Corrected')) { onDone(); onClose() } }}>Save correction</button></div>
    </Modal>
  )
}
