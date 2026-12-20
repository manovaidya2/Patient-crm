import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import {
  Bar,
  tone,
  usePendingRows,
  act,
  addDays,
  Card,
  fmtD,
  inr,
  Modal,
  num,
  PageState,
  pct,
  Pill,
  Table,
  Tabs,
  todayIST,
  useApi,
} from '../components/ui.jsx'

const F = [
  ['spend', 'Spend ₹'],
  ['leads', 'Leads'],
  ['qualified', 'Qualified'],
  ['fake', 'Fake / wrong'],
  ['appointments', 'Appointments'],
  ['patients', 'Patients'],
]

const colors = { meta: 3, google: 2, seo: 1, social: 4, ref: 5, events: 6 }
function Channel({ channel, name }) {
  return (
    <>
      <i className="dot" style={{ background: 'var(--c' + colors[channel] + ')' }} /> {name}
    </>
  )
}

function EntryForm({ data, onSaved, edit }) {
  const today = todayIST()
  const [date, setDate] = useState(addDays(today, -1))
  const [saving, setSaving] = useState(false)
  const [values, setValues] = useState({})
  const outside = date && (date < data.from || date > data.to)
  const history = useApi(outside ? '/leads/daily?from=' + date + '&to=' + date : null)
  const rows = (outside ? history.data?.items || [] : data.items).filter((r) => r.date === date)
  const existing = Object.fromEntries(rows.map((r) => [r.channel, r]))
  const get = (ch, f) => values[ch]?.[f] ?? existing[ch]?.[f] ?? ''
  const select = (d) => {
    setDate(d)
    setValues({})
  }
  const save = async (e) => {
    e.preventDefault()
    if (!edit || saving || !date) return
    const channels = Object.fromEntries(
      Object.keys(values).map((ch) => [ch, Object.fromEntries(F.map(([f]) => [f, Number(get(ch, f))]))]),
    )
    setSaving(true)
    await act(
      async () => {
        if (!Object.keys(channels).some((ch) => existing[ch] || Object.values(channels[ch]).some(Boolean)))
          throw new Error('Enter at least one number')
        await api.put('/leads/daily/' + date, { channels })
        await onSaved()
        select(date < today ? addDays(date, 1) : date)
      },
      'Saved ' + fmtD(date),
    )
    setSaving(false)
  }
  return (
    <Card
      title="Enter the day's numbers"
      actions={
        <label className="sel">
          Date{' '}
          <input
            type="date"
            aria-label="Date"
            value={date}
            max={today}
            disabled={saving}
            onChange={(e) => select(e.target.value)}
          />
        </label>
      }
    >
      <PageState loading={outside && history.loading} error={outside && history.error}>
        <form onSubmit={save}>
          <div className="tw">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Channel</th>
                  {F.map(([f, l]) => (
                    <th key={f} className="n">
                      {f === 'appointments' ? 'Appts' : l}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.channels.map(([ch, name]) => (
                  <tr key={ch}>
                    <td>
                      <Channel channel={ch} name={name} />
                    </td>
                    {F.map(([f, l]) => (
                      <td key={f} className="n">
                        <input
                          type="number"
                          min="0"
                          step={f === 'spend' ? '0.01' : '1'}
                          aria-label={name + ' ' + l}
                          disabled={!edit || !date || saving}
                          value={get(ch, f)}
                          onChange={(e) => {
                            const v = e.target.value
                            setValues((prev) => ({ ...prev, [ch]: { ...prev[ch], [f]: v } }))
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            {edit && (
              <button className="btn pri" disabled={!date || date > today || saving}>
                {saving
                  ? 'Saving…'
                  : 'Save ' +
                    (date
                      ? new Date(date + 'T00:00:00').toLocaleDateString('en-IN', {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                        })
                      : '')}
              </button>
            )}
            {rows.some((r) => r.sample) && <Pill c="acc">This day shows sample data</Pill>}
            <span className="sub">
              Qualified = reached a parent, child in range, real concern, wants help (see Lead quality tab).
            </span>
          </div>
          <p className="sub" style={{ marginTop: 8 }}>
            Spend and leads come from Meta and Google. Qualified, fake, appointments and patients come from the sales
            team tags in the CRM. Later these will fill automatically.
          </p>
        </form>
      </PageState>
    </Card>
  )
}
function Recent({ days }) {
  return (
    <Card title="Recent days">
      <Table
        rows={days.slice(0, 10)}
        rowKey={(r) => r.date}
        cols={[
          {
            l: 'Date',
            render: (r) => (
              <>
                {fmtD(r.date)} {r.sample && <Pill c="acc">S</Pill>}
              </>
            ),
          },
          { k: 'leads', l: 'Leads', n: 1 },
          { k: 'qualified', l: 'Qual.', n: 1 },
          { l: '₹ / qual.', n: 1, render: (r) => (r.qualified ? inr(r.spend / r.qualified) : '—') },
        ]}
      />
    </Card>
  )
}

const definitions = [
  [
    'Qualified',
    'Parent or patient reached, real concern, child or patient in our age range, wants guidance, can be served (Noida or online).',
    'good',
  ],
  ['Not interested', 'Reached, concern is real, but declines now. Goes to Long-term nurturing with a date.', 'info'],
  ['Fake / did not enquire', 'Says they never enquired, wrong person, or form misuse.', 'bad'],
  ['Wrong number', 'Number does not belong to the enquirer or is invalid.', 'bad'],
  ['Out of area / out of scope', 'Needs something we do not treat.', 'warn'],
]
const tips = [
  ['Use click-to-WhatsApp', 'Parents who start a chat are more intentional than form fills.'],
  ['Add 2 qualifying questions', 'Child age and main concern, before the lead reaches sales.'],
  ['Confirm automatically', 'An instant WhatsApp message: "Did you enquire about your child\'s development?"'],
  ['Tag every first call', 'Qualified, fake, wrong number, not interested. This trains Meta through Conversions API.'],
  ['Pause low-quality ad sets fast', 'Pause when fake rate is above 25% for 2 days.'],
  ['Review weekly with sales', 'Show the counsellors the ads their best leads came from.'],
]
const connectors = [
  ['Meta Ads API', 'Daily spend, leads, creative performance fill in automatically.'],
  [
    'CRM leads (TeleCRM now, Operations OS later)',
    'Lead stage, source, ad and creative tags, qualified and patient events.',
  ],
  ['Google Ads, Analytics, Search Console', 'Spend, rankings, clicks and indexing fill in automatically.'],
]
const ratio = (a, b) => (b ? Math.round((a / b) * 100) : 0)
function Advice({ rows }) {
  return rows.map(([title, body, color = 'info']) => (
    <div key={title} className={'sev ' + color}>
      <div>
        <b>{title}</b>
        <span className="sm">{body}</span>
      </div>
    </div>
  ))
}
const stageLabels = {
  unreached: 'Not yet reached',
  talking: 'Talking, no appointment',
  appointment: 'Appointment stage',
  purchased: 'Package purchased',
  declined: 'Package not purchased',
  nurturing: 'Long-term nurturing',
  lost: 'Lost',
}
export function Funnel({ funnel }) {
  if (!funnel?.total)
    return (
      <Card title="Where leads end up">
        <p className="sub">No lead data for the last 30 days.</p>
      </Card>
    )
  const { counts, total, unknown } = funnel
  const stages = Object.entries(stageLabels).map(([key, label]) => [label, counts[key]])
  if (unknown) stages.push(['Stage not recorded', unknown])
  return (
    <Card title="Where leads end up" actions={<span className="sub">Last 30 days</span>}>
      <div className="stack">
        {stages.map(([label, count]) => (
          <div key={label}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="sm">{label}</span>
              <span className="sm">
                <b>{num(count)}</b> <span className="mut">{ratio(count, total)}%</span>
              </span>
            </div>
            <Bar p={(count / total) * 100} />
          </div>
        ))}
      </div>
      <p className="sub" style={{ marginTop: 10 }}>
        {num(total)} leads in total.{' '}
        {total > unknown && (
          <>{ratio(counts.purchased, total - unknown)}% of leads with a recorded stage purchased a package.</>
        )}
      </p>
    </Card>
  )
}
function useTrackingRefresh(reload, paused = false) {
  useEffect(() => {
    if (paused) return
    const refresh = () => {
      if (!document.hidden) reload()
    }
    const timer = setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [paused, reload])
}
function LeadQuality({ data, edit }) {
  const quality = useApi('/leads/quality')
  const [manage, setManage] = useState(false)
  const campaigns = useApi(manage ? null : '/leads/campaigns')
  useTrackingRefresh(campaigns.reload, manage)
  useTrackingRefresh(quality.reload)
  const rows = campaigns.data?.items || []
  return (
    <>
      <div className="grid g2">
        <Card title="What counts as a Qualified Lead">
          <p className="sm mut" style={{ marginBottom: 8 }}>
            Everyone tags the first call with one of these. Without one shared definition, lead quality cannot be
            compared.
          </p>
          <div className="stack">
            <Advice rows={definitions} />
          </div>
        </Card>
        <Card title="Fake and wrong leads by channel" actions={<span className="sub">Last 30 days</span>}>
          {data.channels.map(([ch, name]) => {
            const channel = data.items.filter((r) => r.channel === ch)
            const sum = (k) => channel.reduce((n, r) => n + r[k], 0)
            const leads = sum('leads'),
              q = ratio(sum('qualified'), leads)
            return (
              <div key={ch} style={{ marginBottom: 12 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="sm">
                    <Channel channel={ch} name={name} />
                  </span>
                  <span className="sm">
                    {leads} leads · <b>{q}% qualified</b> · {ratio(sum('fake'), leads)}% fake
                  </span>
                </div>
                <Bar p={q} c={tone(q, 55, 40)} />
              </div>
            )
          })}
        </Card>
      </div>
      <div className="grid g2">
        <Card
          title="Quality by campaign"
          actions={
            <>
              {rows.some((r) => r.extId?.startsWith('demo-first-visit-')) && <Pill c="acc">Sample data</Pill>}
              <button className="btn sm" onClick={() => setManage(true)}>
                Campaigns
              </button>
            </>
          }
        >
          <PageState loading={campaigns.loading} error={campaigns.error}>
            <Table
              rows={rows}
              cols={[
                { k: 'name', l: 'Campaign' },
                { l: 'Qual. %', n: 1, render: (r) => ratio(r.qualified, r.leads) + '%' },
                { l: 'Appt %', n: 1, render: (r) => ratio(r.appointments, r.qualified) + '%' },
                { k: 'patients', l: 'Patients', n: 1 },
              ]}
            />
          </PageState>
        </Card>
        <Funnel funnel={data.funnel} />
      </div>
      <Card title="How to cut fake and wrong leads">
        <div className="grid g3" style={{ margin: 0 }}>
          <Advice rows={tips} />
        </div>
      </Card>
      <div style={{ marginTop: 14 }}>
        <PageState loading={quality.loading} error={quality.error}>
          <Card
            title="Data-quality list"
            sub="Check at 08:30: unattributed leads, spend with no leads, leads with no spend, jumps over 50% day on day."
          >
            <Table
              rows={quality.data?.issues}
              rowKey={(r, i) => i}
              cols={[
                { k: 'date', l: 'Date', render: (r) => fmtD(r.date) },
                { k: 'channel', l: 'Channel' },
                { k: 'text', l: 'Issue' },
              ]}
              empty="No data-quality issues."
            />
          </Card>
        </PageState>
      </div>
      {manage && (
        <Modal wide title="Campaigns" onClose={() => setManage(false)}>
          <CrudList
            title="Campaigns"
            sub="Structure syncs daily from Meta and Google Ads in production. Leads with no UTM match show as Unattributed."
            path="/leads/campaigns"
            canEdit={edit}
            cols={[
              { k: 'name', l: 'Name' },
              { k: 'platform', l: 'Platform' },
              { k: 'segment', l: 'Segment' },
              { k: 'status', l: 'Status' },
              { k: 'dailyBudget', l: '₹/day', n: 1 },
              { k: 'spend', l: 'Spend', n: 1, render: (r) => inr(r.spend) },
              { k: 'qualified', l: 'Qualified', n: 1 },
              { k: 'cpql', l: 'CPQL', n: 1, render: (r) => (r.qualified ? inr(r.spend / r.qualified) : '–') },
            ]}
            defaults={{ platform: 'meta', status: 'Active' }}
            fields={[
              { k: 'name', l: 'Campaign name (naming rule)', full: 1 },
              {
                k: 'platform',
                l: 'Platform',
                t: 'sel',
                req: 1,
                o: [
                  ['meta', 'Meta'],
                  ['google', 'Google'],
                ],
              },
              { k: 'objective', l: 'Objective' },
              { k: 'status', l: 'Status' },
              { k: 'dailyBudget', l: 'Daily budget ₹', t: 'number' },
              { k: 'funnel', l: 'Funnel stage' },
              { k: 'segment', l: 'Segment', t: 'sel', o: ['S1', 'S2', 'S3', 'S4', 'S5'] },
              { k: 'spend', l: 'Spend', t: 'number' },
              { k: 'impressions', l: 'Impressions', t: 'number' },
              { k: 'clicks', l: 'Clicks', t: 'number' },
              { k: 'leads', l: 'Leads', t: 'number' },
              { k: 'qualified', l: 'Qualified', t: 'number' },
              { k: 'appointments', l: 'Appointments', t: 'number' },
              { k: 'patients', l: 'Patients', t: 'number' },
            ]}
          />
        </Modal>
      )}
    </>
  )
}
function Setup({ edit }) {
  const { data, loading, error, reload } = useApi('/admin/tracking')
  const { pending, save } = usePendingRows()
  const [draft, setDraft] = useState(null)
  useTrackingRefresh(reload, !!draft || pending.size > 0)
  const [saving, setSaving] = useState(false)
  const items = data?.items || []
  const status = (item) => pending.get(item._id) ?? (item.done ? 'done' : item.inProgress ? 'progress' : 'todo')
  const done = items.filter((r) => status(r) === 'done').length
  const change = (row, value) =>
    save(row._id, value, async () => {
      await act(() =>
        api.patch('/admin/tracking/' + row._id, { done: value === 'done', inProgress: value === 'progress' }),
      )
      await reload()
    })
  const submit = async () => {
    setSaving(true)
    if (await act(() => api.put('/admin/tracking', draft), 'Saved')) {
      await reload()
      setDraft(null)
    }
    setSaving(false)
  }
  return (
    <PageState loading={loading} error={error}>
      <div style={{ marginBottom: 14 }}>
        <Card
          title="Tracking stack"
          actions={
            <>
              <span className="sub">
                {done} of {items.length} complete
              </span>
              {edit && (
                <button
                  className="btn sm"
                  disabled={!!pending.size}
                  onClick={() =>
                    setDraft({
                      version: data.version,
                      lines: items.map((r) => r.text + ' | ' + (r.why || '')).join('\n'),
                    })
                  }
                >
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="m4 16 13-13 4 4-13 13-5 1zM14 6l4 4" />
                  </svg>
                  Edit items
                </button>
              )}
            </>
          }
        >
          <Bar p={items.length ? (done / items.length) * 100 : 0} c="good" />
          <div style={{ marginTop: 10 }}>
            <Table
              rows={items}
              cols={[
                { l: 'Setup item', render: (r) => <b>{r.text}</b> },
                { l: 'Why it matters', render: (r) => <span className="sm mut">{r.why}</span> },
                {
                  l: 'Status',
                  render: (r) => (
                    <select
                      aria-label={'Status for ' + r.text}
                      disabled={!edit || pending.has(r._id)}
                      value={status(r)}
                      onChange={(e) => change(r, e.target.value)}
                    >
                      <option value="todo">Not started</option>
                      <option value="progress">In progress</option>
                      <option value="done">Done</option>
                    </select>
                  ),
                },
              ]}
            />
          </div>
        </Card>
      </div>
      <div className="grid g3">
        {connectors.map(([name, text]) => (
          <div className="card flat" key={name}>
            <b>{name}</b>
            <p className="sm mut" style={{ marginTop: 4 }}>
              {text}
            </p>
            <div style={{ marginTop: 8 }}>
              <Pill c="info">Planned for the developer build</Pill>
            </div>
          </div>
        ))}
      </div>
      {draft && (
        <Modal title="Tracking setup items" wide onClose={() => setDraft(null)}>
          <label>
            One per line: Item | Why it matters
            <textarea
              style={{ minHeight: 260, width: '100%' }}
              value={draft.lines}
              onChange={(e) => setDraft({ ...draft, lines: e.target.value })}
            />
          </label>
          <div className="row end">
            <button className="btn pri" disabled={saving} onClick={submit}>
              Save
            </button>
          </div>
        </Modal>
      )}
    </PageState>
  )
}

export default function Tracking() {
  const { user, can } = useAuth()
  const edit = can('track', 'e')
  const [tab, setTab] = useState('entry')
  const { data, loading, error, reload } = useApi(
    tab === 'setup' ? null : '/leads/daily?recent=1&funnel=1&to=' + todayIST(),
  )
  useTrackingRefresh(reload, tab === 'setup')
  const [csv, setCsv] = useState(false)
  const [fix, setFix] = useState(null)
  const days = data ? [...new Set(data.items.map((r) => r.date))] : []
  const dayRow = (d) => {
    const rs = data.items.filter((r) => r.date === d)
    const s = (k) => rs.reduce((a, r) => a + (r[k] || 0), 0)
    return {
      date: d,
      sample: rs.some((r) => r.sample),
      spend: s('spend'),
      leads: s('leads'),
      qualified: s('qualified'),
      fake: s('fake'),
      appointments: s('appointments'),
      patients: s('patients'),
      confirmed: rs.every((r) => r.confirmedAt),
      corrected: rs.some((r) => r.corrections?.length),
      settling: d >= data.settlingFrom,
    }
  }

  const totals = days.map(dayRow)
  return (
    <>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          ['entry', 'Daily entry'],
          ['quality', 'Lead quality'],
          ['setup', 'Tracking setup'],
        ]}
      />
      {tab === 'setup' ? (
        <Setup edit={edit} />
      ) : (
        <PageState loading={loading} error={error}>
          {data?.funnel?.sampleLeads > 0 && (
            <div className="note info" style={{ marginBottom: 14 }}>
              <b>Sample data</b> · {num(data.funnel.sampleLeads)} of {num(data.funnel.total)} leads in the last 30 days
              are demo entries.
            </div>
          )}
          {data && tab === 'entry' && (
            <>
              <div className="grid g21">
                <EntryForm data={data} onSaved={reload} edit={edit} />
                <Recent days={totals.concat(data.older || [])} />
              </div>
              <div className="row" style={{ marginBottom: 14 }}>
                {edit && (
                  <button className="btn" onClick={() => setCsv(true)}>
                    Paste CSV
                  </button>
                )}
              </div>
              <div className="grid g4">
                {[
                  ['Spend (30 days)', inr(data.totals.spend)],
                  ['Qualified', num(data.totals.qualified)],
                  ['CPQL', inr(data.totals.cpql)],
                  ['Fake rate', pct(data.totals.fakeRate)],
                ].map(([l, v]) => (
                  <div key={l} className="card kpi">
                    <div className="l">{l}</div>
                    <div className="v">{v}</div>
                  </div>
                ))}
              </div>
              <Card
                title="Daily funnel (all channels)"
                sub="CPL = spend ÷ leads; CPQL = spend ÷ qualified. A lead counts on the day it was created, so the last 3 days are still settling."
              >
                <Table
                  rows={totals}
                  rowKey={(r) => r.date}
                  cols={[
                    {
                      k: 'date',
                      l: 'Date',
                      render: (r) => (
                        <>
                          {fmtD(r.date)} {r.settling && <Pill c="warn">settling</Pill>}{' '}
                          {r.corrected && <Pill c="info">corrected</Pill>}
                        </>
                      ),
                    },
                    ...F.map(([k, l]) => ({ k, l, n: 1, render: (r) => (k === 'spend' ? inr(r[k]) : num(r[k])) })),
                    { k: 'cpql', l: 'CPQL', n: 1, render: (r) => (r.qualified ? inr(r.spend / r.qualified) : '–') },
                    {
                      k: 'confirmed',
                      l: '',
                      render: (r) =>
                        r.confirmed ? (
                          <Pill c="good">Confirmed</Pill>
                        ) : can('track', 'e') ? (
                          <button
                            className="btn sm"
                            onClick={async () =>
                              (await act(() => api.post(`/leads/daily/${r.date}/confirm`), 'Confirmed')) && reload()
                            }
                          >
                            Confirm
                          </button>
                        ) : (
                          <Pill c="warn">Unconfirmed</Pill>
                        ),
                    },
                  ]}
                />
              </Card>
              {user.role === 'analyst' && can('track', 'e') && (
                <Card
                  title="Correct a number"
                  sub="Analyst only. Needs a reason; writes an audit row and shows a marker."
                >
                  <Table
                    rows={data.items.slice(0, 60)}
                    cols={[
                      { k: 'date', l: 'Date', render: (r) => fmtD(r.date) },
                      { k: 'channel', l: 'Channel' },
                      ...F.map(([k, l]) => ({ k, l, n: 1 })),
                      {
                        k: 'x',
                        l: '',
                        render: (r) => (
                          <button className="btn sm" onClick={() => setFix(r)}>
                            Correct
                          </button>
                        ),
                      },
                    ]}
                  />
                </Card>
              )}
            </>
          )}
          {data && tab === 'quality' && <LeadQuality data={data} edit={edit} />}
        </PageState>
      )}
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
      <p className="sub">
        date, channel (meta, google, seo, social, ref, events), spend, leads, qualified, fake, appointments, patients.
        Re-importing the same date and channel replaces it.
      </p>
      <textarea style={{ minHeight: 160 }} value={text} onChange={(e) => setText(e.target.value)} />
      {res && (
        <div className="note info">
          {res.written} rows saved. {res.errors.join(' ')}
        </div>
      )}
      <div className="row end">
        <button
          className="btn pri"
          onClick={async () => {
            const r = await act(() => api.post('/leads/daily/csv', { csv: text }))
            if (r) {
              setRes(r)
              onDone()
            }
          }}
        >
          Import
        </button>
      </div>
    </Modal>
  )
}

function FixModal({ row, onClose, onDone }) {
  const [v, setV] = useState({ field: 'leads', value: row.leads, reason: '' })
  return (
    <Modal title={`Correct ${row.channel} on ${fmtD(row.date)}`} onClose={onClose}>
      <div className="fgrid">
        <label>
          Field
          <select value={v.field} onChange={(e) => setV({ ...v, field: e.target.value, value: row[e.target.value] })}>
            {F.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          New value
          <input type="number" value={v.value} onChange={(e) => setV({ ...v, value: e.target.value })} />
        </label>
        <label className="full">
          Reason (at least 10 characters)
          <textarea value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
        </label>
      </div>
      <div className="row end">
        <button
          className="btn pri"
          onClick={async () => {
            if (await act(() => api.post(`/leads/daily/${row.date}/${row.channel}/correct`, v), 'Corrected')) {
              onDone()
              onClose()
            }
          }}
        >
          Save correction
        </button>
      </div>
    </Modal>
  )
}
