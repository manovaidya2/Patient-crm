import { useState } from 'react'
import { api } from '../api/client.js'
import ContentItemDrawer from '../components/ContentItemDrawer.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { addDays, Card, fmtD, FORMAT_LABEL, FormModal, go, PageState, Pill, PLATFORM_LABEL, PROD_LABEL, ROLE_LABEL, Table, Tabs, toast, todayIST, useApi, useRoute } from '../components/ui.jsx'

const STEP_ORDER = ['topic', 'kw', 'script', 'sappr', 'shoot', 'make', 'design', 'edit', 'final', 'sched', 'posted']
const STEP_LABEL = { topic: 'Topic', kw: 'Keywords', script: 'Script', sappr: 'Script approval', shoot: 'Shoot', make: 'Make video', design: 'Design', edit: 'Edit', final: 'Final approval', sched: 'Schedule', posted: 'Posted', done: 'Posted ✓' }

export const queueCols = [
  { k: 'title', l: 'Piece', render: (r) => <span className={r.lane === 'fast' ? 'lane-fast' : ''} style={{ paddingLeft: r.lane === 'fast' ? 6 : 0 }}>{r.lane === 'fast' && '⚡ '}{r.title || <i className="mut">(topic not filled)</i>}</span> },
  { k: 'platform', l: 'Where', render: (r) => `${PLATFORM_LABEL[r.platform] || r.platform} · ${FORMAT_LABEL[r.format] || r.format}` },
  { k: 'stageLabel', l: 'Step', render: (r) => STEP_LABEL[r.stage] },
  { k: 'deadline', l: 'Due', render: (r) => <span style={{ color: r.overdue ? 'var(--bad)' : undefined, fontWeight: r.overdue ? 700 : 400 }}>{fmtD(r.deadline)}{r.overdue ? ' · overdue' : ''}</span> },
  { k: 'postDate', l: 'Posts', render: (r) => fmtD(r.postDate) },
]

export default function ContentProduction() {
  const { user, can } = useAuth()
  const { params } = useRoute()
  const boss = ['owner', 'head'].includes(user.role)
  const [tab, setTab] = useState(params.tab === 'cal' ? 'cal' : 'queue')
  const [fast, setFast] = useState(false)
  const month = todayIST().slice(0, 7)
  const queue = useApi(`/content/queue${boss ? '?all=true' : ''}`)
  const items = useApi(tab === 'board' || tab === 'cal' ? `/content/items?from=${addDays(todayIST(), -14)}&to=${addDays(todayIST(), 60)}` : null)
  const roles = useApi(tab === 'roles' ? '/content/by-role' : null)
  const close = () => go('cprod')
  const reload = () => {
    queue.reload()
    items.reload()
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
        <p className="sub">A step cannot be skipped: the next owner sees the work only after the previous step is saved with its required fields.</p>
        {can('cprod', 'e') && ['head', 'owner', 'writer', 'seo', 'social'].includes(user.role) && <button className="btn pri" onClick={() => setFast(true)}>⚡ Fast-lane piece</button>}
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[['queue', boss ? 'All open steps' : 'My queue'], ['board', 'Board by step'], ['roles', 'Targets by role'], ['cal', 'Calendar']]} />
      {tab === 'queue' && (
        <PageState loading={queue.loading} error={queue.error}>
          <Card title={boss ? 'Every open step, fast lane first, then by deadline' : 'My queue: fast lane first, then by deadline'}>
            <Table rows={queue.data?.items} cols={boss ? [...queueCols, { k: 'owner', l: 'Owner', render: (r) => ROLE_LABEL[r.owner] }] : queueCols} onRow={(r) => go('cprod', { item: r._id })} empty="Nothing waiting for you." />
          </Card>
        </PageState>
      )}
      {tab === 'board' && (
        <PageState loading={items.loading} error={items.error}>
          <div className="kan">
            {[...STEP_ORDER, 'done'].map((s) => {
              const list = (items.data?.items || []).filter((i) => i.stage === s)
              return (
                <div key={s} className="col">
                  <h4>{STEP_LABEL[s]} <Pill>{list.length}</Pill></h4>
                  {list.slice(0, 40).map((i) => (
                    <div key={i._id} className={`kc ${i.lane === 'fast' ? 'lane-fast' : ''}`}>
                      <b onClick={() => go('cprod', { item: i._id })}>{i.lane === 'fast' && '⚡ '}{i.title || '(no topic)'}</b>
                      <span className="sub">{PLATFORM_LABEL[i.platform]} · posts {fmtD(i.postDate)}</span>
                      {i.overdue && <Pill c="bad">Overdue</Pill>}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </PageState>
      )}
      {tab === 'roles' && (
        <PageState loading={roles.loading} error={roles.error}>
          <Card title="Who is overdue">
            <Table rows={roles.data?.roles} rowKey={(r) => r.role} cols={[{ k: 'role', l: 'Role', render: (r) => ROLE_LABEL[r.role] }, { k: 'open', l: 'Open steps', n: 1 }, { k: 'overdue', l: 'Overdue', n: 1, render: (r) => <Pill c={r.overdue ? 'bad' : 'good'}>{r.overdue}</Pill> }, { k: 'fast', l: 'Fast lane', n: 1 }]} />
          </Card>
        </PageState>
      )}
      {tab === 'cal' && <Calendar items={items.data?.items || []} month={month} />}
      {params.item && <ContentItemDrawer id={params.item} onClose={close} onChanged={reload} />}
      {fast && (
        <FormModal
          title="Fast-lane piece"
          note="Skips planning; every step is due within 1 to 2 days and the piece goes to the top of each queue."
          initial={{ platform: 'ig', format: 'reel', productionType: 'faceless', postDate: addDays(todayIST(), 3), lane: 'fast' }}
          onClose={() => setFast(false)}
          onSubmit={async (v) => {
            const r = await api.post('/content/items', { ...v, lane: 'fast' })
            toast('Fast-lane piece created')
            reload()
            go('cprod', { item: r.item._id })
          }}
          fields={[
            { k: 'title', l: 'Topic', full: 1 },
            { k: 'fastReason', l: 'Reason or trend link', full: 1 },
            { k: 'platform', l: 'Platform', t: 'sel', req: 1, o: Object.entries(PLATFORM_LABEL).slice(0, 6) },
            { k: 'format', l: 'Format', t: 'sel', req: 1, o: Object.entries(FORMAT_LABEL) },
            { k: 'productionType', l: 'Production type', t: 'sel', req: 1, o: Object.entries(PROD_LABEL) },
            { k: 'postDate', l: 'Post by', t: 'date' },
            { k: 'pillar', l: 'Pillar', t: 'sel', o: ['Education', 'Parent guidance', 'Neuro-Ayurveda explained', 'Patient stories', 'Doctor authority', 'Myths vs facts', 'Behind the clinic'] },
            { k: 'funnel', l: 'Funnel stage', t: 'sel', o: ['Awareness', 'Consideration', 'Engagement', 'Decision', 'Retention'] },
            { k: 'brief', l: 'Brief', t: 'area' },
            { k: 'doctorReview', l: 'Doctor must review the script', t: 'check' },
          ]}
        />
      )}
    </>
  )
}

function Calendar({ items, month: m0 }) {
  const [month, setMonth] = useState(m0)
  const [y, mm] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, mm - 1, 1))
  const start = new Date(first)
  start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7))
  const days = Array.from({ length: 42 }, (_, i) => new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10))
  const today = todayIST()
  const shift = (n) => {
    const d = new Date(Date.UTC(y, mm - 1 + n, 1))
    setMonth(d.toISOString().slice(0, 7))
  }
  return (
    <Card title={first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })} actions={<><button className="btn sm" onClick={() => shift(-1)}>‹</button><button className="btn sm" onClick={() => shift(1)}>›</button></>}>
      <div className="cal">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="dh">{d}</div>)}
        {days.map((d) => (
          <div key={d} className={`${d.slice(0, 7) !== month ? 'oth' : ''} ${d === today ? 'today' : ''}`}>
            <div className="dn"><b>{Number(d.slice(8))}</b></div>
            {items.filter((i) => i.postDate === d).map((i) => (
              <span key={i._id} className="chip" title={`${i.title} · ${STEP_LABEL[i.stage]}`} onClick={() => go('cprod', { item: i._id })} style={{ borderLeftColor: i.stage === 'done' ? 'var(--good)' : i.overdue ? 'var(--bad)' : 'var(--c1)' }}>
                {i.title || '(slot)'}
              </span>
            ))}
          </div>
        ))}
      </div>
    </Card>
  )
}
