import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Card, Table, Tabs, Pill, PageState, FormModal, inr, num, useApi, toast } from '../components/ui.jsx'
import { Workspace } from './LeadPlanning.jsx'
import { base, col, fields, rate, sum } from './leadHelpers.js'

const stages = ['Awareness', 'Consideration', 'Engagement', 'Decision', 'Retention']
const platform = [
  'platform',
  'Platform',
  'sel',
  [
    ['meta', 'Meta'],
    ['google', 'Google'],
  ],
]
const nums = (rows) => rows.map((r) => [...r, 'number'])
const common = nums([
  ['spend', 'Spend ₹'],
  ['leads', 'Leads'],
  ['qualified', 'Qualified'],
  ['appointments', 'Appointments'],
  ['patients', 'Patients'],
])
const campaigns = fields([
  ['name', 'Campaign'],
  platform,
  ['objective', 'Objective'],
  ['funnel', 'Stage', 'sel', stages],
  ['audience', 'Segment'],
  ['status', 'Status', 'sel', ['Active', 'Paused', 'Learning', 'Stopped']],
  ['dailyBudget', 'Daily ₹', 'number'],
  ...common,
])
const creatives = fields([
  ['name', 'Creative'],
  platform,
  ['campaign', 'Campaign'],
  ['format', 'Format'],
  ...nums([
    ['impressions', 'Impressions'],
    ['clicks', 'Link clicks'],
    ['views', '3-second views'],
  ]),
  ...common,
])
const cost = (s, n) => (n ? inr(s / n) : '—')
function Metrics({ creative, edit, cpql, review, go, limits }) {
  const path = creative ? base + 'creatives' : '/leads/campaigns'
  const { data, error, loading, reload } = useApi(path)
  const [filter, set] = useState('all')
  const [row, show] = useState(null)
  const list = (data?.items || []).filter((r) => filter === 'all' || r.platform === filter)
  const total = Object.fromEntries(['spend', 'leads', 'qualified', 'patients', 'dailyBudget'].map((k) => [k, sum(list, k)]))
  const median = (k, n) => {
    const vals = list
      .filter((r) => r[n])
      .map((r) => r[k] / r[n])
      .sort((a, b) => a - b)
    return vals[Math.floor(vals.length / 2)] ?? 0
  }
  function verdict(r) {
    if (!r.spend || !r.leads) return <Pill>Not enough data</Pill>
    const good = r.qualified && r.spend / r.qualified <= median('spend', 'qualified')
    const quality = r.qualified / r.leads >= median('qualified', 'leads')
    if (good && quality) return <Pill c="good">Scale</Pill>
    if (r.impressions && r.clicks / r.impressions >= median('clicks', 'impressions') && !quality)
      return <Pill c="warn">Attracts the wrong audience: tighten the message</Pill>
    if (r.impressions && r.clicks / r.impressions < median('clicks', 'impressions') && quality)
      return <Pill c="info">Good leads, weak hook: improve the first 3 seconds</Pill>
    return <Pill c={good ? '' : 'bad'}>{good ? 'Keep testing' : 'Pause or replace'}</Pill>
  }
  const spend = col('Spend ₹', (r) => num(r.spend))
  const label = col(
    creative ? 'Creative' : 'Campaign',
    (r) =>
      r._id ? (
        <>
          <b>{r.name}</b>
          <div className="sub">
            {r.platform === 'meta' ? 'Meta Ads' : 'Google Ads'} ·{' '}
            {creative ? r.campaign : [r.audience || r.segment, r.objective].filter(Boolean).join(' · ')}
          </div>
        </>
      ) : (
        <b>Total</b>
      ),
    0,
  )
  return (
    <PageState loading={loading} error={error}>
      <Card
        title={creative ? 'Creative performance' : 'Campaigns, last 7 days'}
        actions={
          <>
            {list.some((r) => r.sample || r.extId?.startsWith('demo-')) && <Pill c="acc">Sample data</Pill>}
            <select aria-label="Platform filter" value={filter} onChange={(e) => set(e.target.value)}>
              <option value="all">All platforms</option>
              <option value="meta">Meta</option>
              <option value="google">Google</option>
            </select>
            {edit && (
              <>
                <button
                  className="btn pri sm"
                  onClick={() => show({ platform: filter === 'all' ? 'meta' : filter, status: 'Active', funnel: 'Consideration' })}
                >
                  ＋ Add {creative ? 'creative' : 'campaign'}
                </button>
                {creative ? (
                  <button className="btn sm" onClick={() => go('imp')}>
                    Import CSV
                  </button>
                ) : (
                  <button className="btn ai sm" onClick={review}>
                    ✦ Ask Claude to review
                  </button>
                )}
              </>
            )}
          </>
        }
      >
        {!creative &&
          sum(
            list.filter((r) => r.status === 'Active'),
            'dailyBudget',
          ) > limits.daily && <div className="note warn">Active campaign budgets exceed the daily limit of {inr(limits.daily)}.</div>}
        <Table
          rows={creative ? list : [...list, total]}
          onRow={edit ? (r) => r._id && show(r) : undefined}
          cols={
            creative
              ? [
                  label,
                  spend,
                  col('CTR', (r) => (r.impressions ? ((100 * r.clicks) / r.impressions).toFixed(2) + '%' : '—')),
                  col('CPC', (r) => cost(r.spend, r.clicks)),
                  col('CPM', (r) => cost(r.spend * 1000, r.impressions)),
                  col('Hook rate', (r) => rate(r.views, r.impressions)),
                  col('CPL', (r) => cost(r.spend, r.leads)),
                  col('CPQL', (r) => cost(r.spend, r.qualified)),
                  col('Qual. %', (r) => rate(r.qualified, r.leads)),
                  col('Appt %', (r) => rate(r.appointments, r.qualified)),
                  col('CAC', (r) => cost(r.spend, r.patients)),
                  col('Verdict', verdict, 0),
                ]
              : [
                  label,
                  col('Stage', (r) => r.funnel, 0),
                  col('Status', (r) => r.status && <Pill c={r.status === 'Active' ? 'good' : 'warn'}>{r.status}</Pill>, 0),
                  col('Daily ₹', (r) => num(r.dailyBudget)),
                  spend,
                  col('Leads', (r) => r.leads),
                  col('Qual.', (r) => r.qualified),
                  col('₹ / lead', (r) => cost(r.spend, r.leads)),
                  col('₹ / qual.', (r) =>
                    r.qualified ? (
                      <Pill c={r.spend / r.qualified <= cpql ? 'good' : r.spend / r.qualified <= cpql * limits.pauseX ? 'warn' : 'bad'}>
                        {cost(r.spend, r.qualified)}
                      </Pill>
                    ) : (
                      '—'
                    ),
                  ),
                  col('Patients', (r) => r.patients),
                  col('₹ / patient', (r) => cost(r.spend, r.patients)),
                ]
          }
        />
      </Card>
      {!creative && (
        <div className="grid g3" style={{ marginTop: 14 }}>
          {stages.slice(0, 4).map((stage) => {
            const subset = list.filter((r) => r.funnel === stage)
            return (
              <Card key={stage} title={stage}>
                <b>{inr(sum(subset, 'spend'))}</b>
                <p className="sub">
                  {subset.length} campaigns · {sum(subset, 'qualified')} qualified
                </p>
              </Card>
            )
          })}
        </div>
      )}
      {row && (
        <FormModal
          title={(row._id ? 'Edit ' : 'Add ') + (creative ? 'creative' : 'campaign')}
          initial={row}
          fields={creative ? creatives : campaigns}
          onClose={() => show(null)}
          onSubmit={async (v) => {
            const body = Object.fromEntries((creative ? creatives : campaigns).map((f) => [f.k, v[f.k]]))
            if (Object.values(body).some((x) => typeof x === 'number' && x < 0)) throw Error('Enter non-negative amounts.')
            if (row._id) await api.patch(path + '/' + row._id, body)
            else await api.post(path, body)
            await reload()
          }}
          onDelete={
            row._id
              ? async () => {
                  if (!confirm('Delete this row?')) return null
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
function parseCSV(txt) {
  const rows = []
  let row = [],
    cur = '',
    q = false
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i]
    if (q) {
      if (c === '"') {
        if (txt[i + 1] === '"') {
          cur += '"'
          i++
        } else q = false
      } else cur += c
    } else if (c === '"') q = true
    else if (c === ',' || c === '\t') {
      row.push(cur)
      cur = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && txt[i + 1] === '\n') i++
      row.push(cur)
      rows.push(row)
      row = []
      cur = ''
    } else cur += c
  }
  if (cur !== '' || row.length) {
    row.push(cur)
    rows.push(row)
  }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''))
}

const mapping = [
  ['date', 'Date', /^(day|date|reporting starts)/i],
  ['campaign', 'Campaign', /campaign( name)?$/i],
  ['name', 'Ad or creative', /^(ad name|ad$|creative)/i],
  ['spend', 'Amount spent', /amount spent|^cost|spend/i],
  ['impressions', 'Impressions', /impressions/i],
  ['clicks', 'Link clicks', /link clicks|^clicks/i],
  ['views', '3-second video plays', /3.second/i],
  ['leads', 'Leads or results', /results|leads|conversions/i],
]
function ImportData({ edit }) {
  const [file, set] = useState(null)
  const [busy, wait] = useState(false)
  const { can } = useAuth()
  const read = async (f) => {
    if (!f) return
    set(null)
    if (f.size > 3000000) throw Error('Choose a CSV smaller than 3 MB.')
    const [headers, ...rows] = parseCSV(await f.text())
    if (!rows.length) throw Error('No data rows found.')
    set({
      headers,
      rows,
      platform: 'meta',
      mode: can('track', 'e') ? 'daily' : 'campaign',
      map: Object.fromEntries(mapping.map(([k, , re]) => [k, headers.findIndex((h) => re.test(h.trim()))])),
    })
  }
  const run = async () => {
    wait(true)
    await act(async () => {
      const rows = file.rows.map((row) => {
        const out = {}
        for (const [i, [k]] of mapping.entries()) {
          const v = (row[file.map[k]] || '').trim()
          out[k] = i < 3 ? v : Number(v.replace(/[,₹$\s]/g, ''))
        }
        out.date = out.date.replace(
          /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/,
          (m, d, mm, y) => y + '-' + mm.padStart(2, '0') + '-' + d.padStart(2, '0'),
        )
        return out
      })
      if (file.map.spend < 0 && file.map.leads < 0) throw Error('Map spend or leads first.')
      const r = await api.post(base + 'import', { mode: file.mode, platform: file.platform, rows })
      toast('Imported ' + r.count + ' rows')
      set(null)
    })
    wait(false)
  }
  return (
    <>
      <div className="note info" style={{ marginBottom: 14 }}>
        In Meta Ads Manager (or Google Ads) export a report as CSV with a day breakdown for daily totals, or a campaign or ad level report
        for the tables.
      </div>
      <Card
        title="Import a CSV export"
        actions={
          edit && (
            <label className="btn">
              Choose CSV file
              <input
                hidden
                type="file"
                accept=".csv,.tsv"
                onChange={(e) => {
                  act(() => read(e.target.files[0]))
                  e.target.value = ''
                }}
              />
            </label>
          )
        }
      >
        {file ? (
          <>
            <p>{file.rows.length} rows found. Match the columns:</p>
            <div className="fgrid">
              {mapping.map(([k, l]) => (
                <label key={k}>
                  {l}
                  <select value={file.map[k]} onChange={(e) => set({ ...file, map: { ...file.map, [k]: Number(e.target.value) } })}>
                    <option value={-1}>— not in file —</option>
                    {file.headers.map((h, i) => (
                      <option value={i} key={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label>
                Platform
                <select value={file.platform} onChange={(e) => set({ ...file, platform: e.target.value })}>
                  <option value="meta">Meta</option>
                  <option value="google">Google</option>
                </select>
              </label>
              <label>
                Import as
                <select value={file.mode} onChange={(e) => set({ ...file, mode: e.target.value })}>
                  {can('track', 'e') && <option value="daily">Daily totals (needs a date column)</option>}
                  <option value="creative">Creatives table</option>
                  <option value="campaign">Campaigns table</option>
                </select>
              </label>
            </div>
            {file.mode === 'daily' && (
              <p className="sub">Replaces spend and leads for the selected platform and dates. Demo values for these rows are cleared.</p>
            )}
            <button disabled={busy || !edit} className="btn pri" onClick={run}>
              Import
            </button>
          </>
        ) : (
          <p className="sub">No file selected.</p>
        )}
      </Card>
    </>
  )
}
export default function PaidAds() {
  const [tab, set] = useState('camps')
  const { can, user } = useAuth()
  const [busy, wait] = useState(false)
  return (
    <Workspace page="ads">
      {({ data, edit, p, input, change, reload }) => {
        const pending = data.proposals.filter((r) => r.status === 'pending').length
        const review = async () => {
          if (busy) return
          wait(true)
          if (await act(() => api.post(base + 'review'))) {
            await reload()
            set('inbox')
          }
          wait(false)
        }
        const decide = async (r, approve) => {
          if (
            await act(
              () => (approve === null ? api.post(base + 'undo/' + r._id) : api.post('/work/proposals/' + r._id + '/decide', { approve })),
              'Decision saved',
            )
          )
            await reload()
        }
        return (
          <>
            <Tabs
              value={tab}
              onChange={set}
              tabs={[
                ['camps', 'Campaigns'],
                ['creat', 'Creatives'],
                ['imp', 'Import data'],
                ['inbox', 'Agent inbox' + (pending ? ' (' + pending + ')' : '')],
                ['guard', 'Guardrails'],
              ]}
            />
            {busy && <p>Reviewing campaigns…</p>}
            {['camps', 'creat'].includes(tab) && (
              <Metrics key={tab} edit={edit} cpql={data.cpql} limits={p} creative={tab === 'creat'} go={set} review={review} />
            )}
            {tab === 'imp' && <ImportData edit={edit} />}
            {tab === 'inbox' && (
              <div className="stack">
                <div className="note info">
                  Claude proposes changes to ads. Approval records a decision here. No changes are pushed to Meta or Google.
                </div>
                {!data.proposals.length && <p>No proposals yet.</p>}
                {data.proposals.map((r) => (
                  <Card
                    key={r._id}
                    title={r.title}
                    actions={
                      <>
                        {r.ref?.id?.startsWith('demo-') && <Pill c="acc">Example</Pill>}
                        <Pill c={r.risk === 'Low' ? 'good' : 'warn'}>Risk: {r.risk || '—'}</Pill>
                        <Pill>{r.status}</Pill>
                      </>
                    }
                  >
                    <p>
                      <b>Why:</b> {r.reason}
                    </p>
                    <p>
                      <b>Expected effect:</b> {r.impact}
                    </p>
                    {can('approve', 'a') &&
                      edit &&
                      ['owner', 'head'].includes(user.role) &&
                      (!r.needsOwner || user.role === 'owner') &&
                      r.createdBy !== user._id &&
                      (r.status === 'pending' ? (
                        <div className="row">
                          <button className="btn pri sm" onClick={() => decide(r, true)}>
                            Approve
                          </button>
                          <button className="btn sm" onClick={() => decide(r, false)}>
                            Reject
                          </button>
                        </div>
                      ) : (
                        r.ref?.id?.startsWith('demo-') &&
                        r.decidedBy === user._id && (
                          <button className="btn sm" onClick={() => decide(r, null)}>
                            Undo
                          </button>
                        )
                      ))}
                  </Card>
                ))}
              </div>
            )}
            {tab === 'guard' && (
              <>
                <div className="grid g2">
                  <Card title="Spending and change limits">
                    <div className="stack">
                      {[
                        ['daily', 'Maximum daily spend across all ads ₹'],
                        ['change', 'Maximum budget change per day %'],
                        ['pauseX', 'Pause a campaign when cost per qualified lead is above (x target)'],
                        ['fake', 'Pause when fake-lead rate is above %'],
                      ].map(([k, l]) => (
                        <label key={k} className="row sm" style={{ justifyContent: 'space-between' }}>
                          {l}
                          {input(k, l)}
                        </label>
                      ))}
                      <label className="row">
                        <input
                          type="checkbox"
                          disabled={!edit}
                          checked={p.needApproval}
                          onChange={(e) => change('needApproval', e.target.checked)}
                        />
                        Require human approval for changes
                      </label>
                    </div>
                  </Card>
                  <Card title="Who decides what">
                    <div className="stack">
                      {[
                        ['good', 'Automatic', 'Collect numbers and flag exceptions.'],
                        ['warn', 'Human approval', 'Review budget, targeting and creative changes.'],
                        ['bad', 'Never automatic', 'Publish ads or change live spend.'],
                      ].map(([c, l, t]) => (
                        <div key={l} className={'sev ' + c}>
                          <div>
                            <b>{l}</b>
                            {t}
                          </div>
                        </div>
                      ))}
                    </div>
                  </Card>
                </div>
                <Card title="Weekly Meta optimisation SOP">
                  <ol>
                    {[
                      'Check tracking, spend and lead quality.',
                      'Review cost per qualified lead against target.',
                      'Compare hooks, conversion rates and fatigue.',
                      'Review proposed changes with the Head.',
                      'Record the decision and learning.',
                    ].map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ol>
                </Card>
              </>
            )}
          </>
        )
      }}
    </Workspace>
  )
}
