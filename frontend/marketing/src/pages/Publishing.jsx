import { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/client.js'
import {
  useRoute,
  useApi,
  PageState,
  Card,
  Kpi,
  Table,
  Tabs,
  Pill,
  Bar,
  FormModal,
  act,
  go,
  PLATFORM_LABEL,
  FORMAT_LABEL,
  PROD_LABEL,
  todayIST,
  nextMonth,
  fmtD,
  addDays,
  toast,
} from '../components/ui.jsx'
import ContentItemDrawer from '../components/ContentItemDrawer.jsx'
import { Records } from './Outreach.jsx'
import WritersDesk from './WritersDesk.jsx'
import ContentPlan from './ContentPlan.jsx'
import { fields } from './leadHelpers.js'
import './publishing.css'

const pillars = [
  'Education',
  'Parent guidance',
  'Neuro-Ayurveda explained',
  'Patient stories',
  'Doctor authority',
  'Myths vs facts',
  'Behind the clinic',
]
const targets = [25, 20, 15, 15, 10, 10, 5]
const stages = ['Idea', 'Scripted', 'Shoot', 'Edit', 'Approval', 'Scheduled', 'Posted']
const stage = {
  topic: 0,
  kw: 0,
  script: 1,
  shoot: 2,
  make: 3,
  design: 3,
  edit: 3,
  sappr: 4,
  final: 4,
  sched: 5,
  posted: 5,
  done: 6,
}
const today = todayIST(),
  now = today.slice(0, 7)
const list = (names) => names.map((n, i) => [i, n])
function Mix({ items, settings, edit, save }) {
  const [open, set] = useState(false)
  const defaults = Object.fromEntries(targets.map((n, i) => ['mix' + i, settings['mix' + i] ?? n]))
  return (
    <Card
      title="Pillar mix this month"
      actions={
        edit && (
          <button className="btn sm" onClick={() => set(true)}>
            Edit targets
          </button>
        )
      }
    >
      {pillars.map((p, i) => {
        const n = items.filter((r) => r.pillar === p).length,
          percent = Math.round((n * 100) / (items.length || 1))
        return (
          <div key={p} style={{ marginBottom: 10 }}>
            <div className="row">
              {p}
              <span className="sp" />
              {n} · {percent}% <Pill>Target {defaults['mix' + i]}%</Pill>
            </div>
            <Bar p={percent} />
          </div>
        )
      })}
      {open && (
        <FormModal
          title="Pillar targets (%)"
          fields={pillars.map((l, i) => ({ k: 'mix' + i, l, t: 'number', required: true }))}
          initial={defaults}
          onClose={() => set(false)}
          onSubmit={async (v) => {
            if (Object.values(v).reduce((a, b) => a + b, 0) !== 100) throw Error('Targets must total 100%')
            await save(v)
          }}
        />
      )}
    </Card>
  )
}
function Studio({ settings, edit, save }) {
  const { can } = useAuth()
  const [tab, change] = useState(0),
    [month, setMonth] = useState(now),
    [adding, add] = useState(''),
    [id, select] = useState('')
  const start = month + '-01',
    end = nextMonth(month) + '-01',
    offset = (new Date(start).getUTCDay() + 6) % 7
  const { data, loading, error, reload } = useApi('/content/items?month=' + month)
  const items = (data?.items || []).filter((r) => r.title)
  const move = (n) => setMonth(n > 0 ? nextMonth(month) : addDays(start, -1).slice(0, 7))
  const create = edit && can('cprod', 'e')
  const form = fields([
    ['title', 'Topic'],
    ['postDate', 'Post date', 'date'],
    ['platform', 'Platform', 'sel', Object.entries(PLATFORM_LABEL)],
    ['format', 'Format', 'sel', Object.entries(FORMAT_LABEL)],
    ['productionType', 'Production type', 'sel', Object.entries(PROD_LABEL)],
    ['pillar', 'Pillar', 'sel', pillars],
    ['funnel', 'Funnel', 'sel', ['Awareness', 'Consideration', 'Engagement', 'Decision', 'Retention']],
    ['brief', 'Brief', 'area'],
  ])
  const chip = (r) => (
    <button key={r._id} onClick={() => select(r._id)} className={'pub-chip step' + stage[r.stage]}>
      <strong>
        {r.platform.toUpperCase()} · {FORMAT_LABEL[r.format] || r.format}
      </strong>{' '}
      {r.title}
    </button>
  )
  return (
    <>
      <Tabs
        tabs={list(['Calendar', 'Production pipeline', 'Mix & balance', ...(can('wdesk') ? ["Writers' desk"] : [])])}
        value={tab}
        onChange={change}
      />
      {tab === 3 ? (
        <WritersDesk />
      ) : (
        <>
          <div className="row">
            <button className="btn sm" onClick={() => move(-1)}>
              ‹
            </button>
            <b>{new Date(start).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</b>
            <button className="btn sm" onClick={() => move(1)}>
              ›
            </button>
            <button className="btn sm" onClick={() => setMonth(now)}>
              Today
            </button>
            <div className="sp" />
            {create && (
              <button className="btn pri" onClick={() => add(month === now ? today : start)}>
                Add content
              </button>
            )}
          </div>
          <PageState loading={loading} error={error}>
            {tab === 0 && (
              <div style={{ overflowX: 'auto' }}>
                <div className="pub-cal">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <b key={d}>{d}</b>
                  ))}
                  {Array.from(
                    { length: Math.ceil((offset + new Date(addDays(end, -1)).getUTCDate()) / 7) * 7 },
                    (_, i) => {
                      const d = addDays(start, i - offset)
                      return (
                        <div key={d} className={d === today ? 'current' : d < start || d >= end ? 'outside' : ''}>
                          <button disabled={!create} onClick={() => add(d)}>
                            {Number(d.slice(-2))}
                          </button>
                          {items.filter((r) => r.postDate === d).map(chip)}
                        </div>
                      )
                    },
                  )}
                </div>
              </div>
            )}
            {tab === 1 && (
              <div className="pub-board">
                {stages.map((s, i) => {
                  const rows = items.filter((r) => stage[r.stage] === i)
                  return (
                    <section key={s}>
                      <b>
                        {s} · {rows.length}
                      </b>
                      {rows.map(chip)}
                    </section>
                  )
                })}
              </div>
            )}
            {tab === 2 && (
              <div className="grid g2">
                <Mix {...{ items, settings, edit, save }} />
                <div className="stack">
                  {['platform', 'funnel'].map((k) => (
                    <Card key={k} title={k === 'platform' ? 'Platform mix' : 'Funnel balance'}>
                      {[...new Set(items.map((r) => r[k]))].map((s) => {
                        const n = items.filter((r) => r[k] === s).length
                        return (
                          <div key={s || '-'}>
                            {PLATFORM_LABEL[s] || s || 'Other'} · {n}
                            <Bar p={(100 * n) / items.length} />
                          </div>
                        )
                      })}
                    </Card>
                  ))}
                </div>
              </div>
            )}
          </PageState>
        </>
      )}
      {adding && (
        <FormModal
          title="Add content"
          fields={form}
          initial={{
            postDate: adding,
            platform: 'ig',
            format: 'reel',
            productionType: 'faceless',
            pillar: pillars[0],
            funnel: 'Awareness',
          }}
          onClose={() => add('')}
          onSubmit={async (v) => {
            await api.post('/content/items', v)
            setMonth(v.postDate.slice(0, 7))
            reload()
          }}
        />
      )}
      {id && <ContentItemDrawer id={id} onClose={() => select('')} onChanged={reload} />}
    </>
  )
}
function Auto({ settings, edit, save, boss }) {
  const { can } = useAuth()
  const [tab, change] = useState(0),
    [busy, setBusy] = useState(false)
  const queue = useApi(
      '/content/items?from=' + addDays(today, -30) + '&to=' + addDays(nextMonth(nextMonth(now)) + '-01', -1),
    ),
    studio = useApi('/studio')
  const rows = queue.data?.items || [],
    waiting = rows
      .filter((r) => r.lane !== 'ad' && r.stage === 'script' && r.title && !r.studioPiece)
      .sort((a, b) => (a.deadlines?.script || a.postDate).localeCompare(b.deadlines?.script || b.postDate)),
    written = (studio.data?.items || []).filter((p) => p.aiWritten),
    empty = rows.filter((r) => !r.title && r.stage === 'topic' && r.month === nextMonth(now))
  const due = waiting.filter((r) => (r.deadlines?.script || r.postDate) <= addDays(today, 7)).slice(0, 6)
  const modes = { writer_finishes: 'Writer finishes', no_writer: 'No writer' }
  const draft = async (batch) => {
    if (!settings.connected) return toast('Claude is not connected. Configure the server API key first.', 'error')
    setBusy(true)
    try {
      for (const r of batch) {
        const out = await act(async () => {
          const { item } = await api.post('/studio', { contentItem: r._id })
          return api.post('/studio/' + item._id + '/ai')
        }, 'Draft created')
        if (!out) break
      }
    } finally {
      await Promise.all([queue.reload(), studio.reload()])
      setBusy(false)
    }
  }
  const write = edit && can('wdesk', 'e')
  return (
    <PageState loading={queue.loading || studio.loading} error={queue.error || studio.error}>
      <div className="grid g4">
        <Kpi label="Scripts waiting" value={waiting.length} />
        <Kpi label="Written by Claude" value={written.length} />
        <Kpi label="Empty topic slots" value={empty.length} />
        <Kpi label="Mode" value={modes[settings.aiMode]} />
      </div>
      <Card
        title="How drafts move"
        sub={settings.aiMode === 'no_writer' ? 'Claude → claim checks → approval' : 'Claude → writer review → approval'}
      >
        <div className="row">
          {Object.entries(modes).map(([k, v]) => (
            <button
              key={k}
              disabled={!boss || !edit}
              className={'btn sm ' + (settings.aiMode === k ? 'pri' : '')}
              onClick={() => act(() => save({ aiMode: k }), 'Mode saved')}
            >
              {v}
            </button>
          ))}
        </div>
      </Card>
      <Tabs
        value={tab}
        onChange={change}
        tabs={list(['Scripts to write', 'Written by Claude', 'Fill topics', 'Format guide', 'Log'])}
      />
      {tab === 0 && (
        <Card
          title="Scripts to write"
          actions={
            write && (
              <button className="btn ai" disabled={busy || !due.length} onClick={() => draft(due)}>
                Write everything due this week ({due.length})
              </button>
            )
          }
        >
          <Table
            rows={waiting}
            cols={[
              { l: 'Topic', k: 'title' },
              { l: 'Format', render: (r) => FORMAT_LABEL[r.format] },
              { l: 'Due', render: (r) => fmtD(r.deadlines?.script || r.postDate) },
              {
                l: '',
                render: (r) =>
                  write && (
                    <button className="btn sm ai" disabled={busy} onClick={() => draft([r])}>
                      Write script
                    </button>
                  ),
              },
            ]}
          />
        </Card>
      )}
      {(tab === 1 || tab === 4) && (
        <Card title={tab === 1 ? 'Written by Claude' : 'Log'}>
          <Table
            rows={written}
            onRow={(r) => go('wdesk', { piece: r._id })}
            cols={[
              { l: 'Updated', render: (r) => fmtD(r.updatedAt) },
              { l: 'Topic', render: (r) => r.brief?.title },
              { l: 'Format', render: (r) => FORMAT_LABEL[r.brief?.format] },
              { l: 'Status', k: 'status' },
            ]}
          />
        </Card>
      )}
      {tab === 2 && <ContentPlan />}
      {tab === 3 && (
        <div className="grid g2">
          {Object.entries(studio.data?.formatWords || {}).map(([k, range]) => (
            <Card key={k} title={FORMAT_LABEL[k]} sub={range.join('–') + ' words'}>
              {
                [
                  'Hook → Problem → Insight → Action → CTA',
                  'Slide 1 hook → Slides 2–5 points → CTA',
                  'Hook → Promise → Chapters → Story → CTA',
                  'H1 → Intro → H2 sections → FAQ → CTA',
                  'Hook → Body → CTA',
                  'Greeting → One useful point → CTA',
                  'Frame 1 → Frame 2 → Poll',
                  'Headline → Body → Booking CTA',
                ][Object.keys(FORMAT_LABEL).indexOf(k)]
              }
            </Card>
          ))}
        </div>
      )}
    </PageState>
  )
}
const cadence = [
  ['reel', 2, 'day'],
  ['carousel', 3, 'week'],
  ['youtube', 1, 'week'],
  ['blog', 1, 'week'],
  ['whatsapp', 1, 'week'],
  ['post', 2, 'week'],
]
function Strategy({ settings: s, tables, save, edit, boss, reload }) {
  const [form, set] = useState(null)
  const month = s.month || now
  const items = useApi('/content/items?month=' + month),
    mix = useApi('/publishing/content')
  const open = (title, rows) =>
    set({
      title,
      fields: fields(rows),
      initial: Object.fromEntries(rows.map(([k]) => [k, s[k] ?? (k === 'month' ? month : '')])),
    })
  return (
    <>
      <Card
        title="Monthly content strategy"
        actions={
          <div className="row">
            <Pill>
              {s.status || 'Draft'} {s.approvedBy}
            </Pill>
            {edit && (
              <button
                className="btn sm"
                onClick={() =>
                  open('Monthly content strategy', [
                    ['month', 'Month (YYYY-MM)'],
                    ['theme', 'Theme'],
                    ['goals', 'Goals', 'area'],
                    ['segment', 'Target segment'],
                  ])
                }
              >
                Edit
              </button>
            )}
            {boss && edit && s.theme && s.status !== 'Approved' && (
              <button className="btn sm pri" onClick={() => act(() => save({ approve: true }), 'Approved')}>
                Approve
              </button>
            )}
          </div>
        }
      >
        <div className="sub">
          {month} · {s.segment}
        </div>
        <h3>{s.theme}</h3>
        {s.goals}
      </Card>
      <div className="grid g2">
        <div className="stack">
          <Card
            title="Publishing cadence"
            actions={
              edit && (
                <button
                  className="btn sm"
                  onClick={() =>
                    open(
                      'Publishing cadence',
                      cadence.flatMap(([k], i) => [
                        ['count' + i, FORMAT_LABEL[k], 'number'],
                        ['freq' + i, 'Frequency', 'sel', ['day', 'week', 'month']],
                      ]),
                    )
                  }
                >
                  Edit
                </button>
              )
            }
          >
            {cadence.map(([k, n, p], i) => (
              <div key={k} className="row">
                {FORMAT_LABEL[k]}
                <span className="sp" />
                <Pill>
                  {s['count' + i] ?? n} per {s['freq' + i] || p}
                </Pill>
              </div>
            ))}
          </Card>
          <Card
            title="Weekly research targets"
            actions={
              edit && (
                <button
                  className="btn sm"
                  onClick={() =>
                    open('Weekly research targets', [
                      ['hooks', 'Hooks', 'number'],
                      ['ideas', 'Ideas', 'number'],
                      ['swipe', 'Swipe files', 'number'],
                    ])
                  }
                >
                  Edit
                </button>
              )
            }
          >
            {s.hooks ?? 20} hooks · {s.ideas ?? 10} ideas · {s.swipe ?? 5} swipe files
          </Card>
        </div>
        <PageState loading={items.loading || mix.loading} error={items.error || mix.error}>
          <Mix items={items.data?.items || []} settings={mix.data?.settings || {}} />
        </PageState>
      </div>
      <Records kind="cwcamp" table={tables.cwcamp} edit={edit} reload={reload} />
      {form && <FormModal {...form} onClose={() => set(null)} onSubmit={save} />}
    </>
  )
}
export default function Publishing() {
  const { page } = useRoute(),
    { user, can } = useAuth(),
    path = '/publishing/' + page
  const { data, loading, error, reload } = useApi(path)
  const Component = page === 'content' ? Studio : page === 'cauto' ? Auto : Strategy
  return (
    <div className="stack">
      <PageState loading={loading} error={error}>
        {data && (
          <Component
            {...data}
            edit={can(page, 'e')}
            boss={['owner', 'head'].includes(user.role)}
            reload={reload}
            save={async (v) => {
              await api.patch(path, v)
              await reload()
            }}
          />
        )}
      </PageState>
    </div>
  )
}
