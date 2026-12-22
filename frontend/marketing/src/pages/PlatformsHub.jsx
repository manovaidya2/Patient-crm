import { useState } from 'react'
import { api } from '../api/client.js'
import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Bar, Card, fmtD, FormModal, go, PageState, Pill, Ring, ROLE_LABEL, Table, Tabs, todayIST, useApi, useRoute } from '../components/ui.jsx'
import { ProofModal } from './MyDay.jsx'
import './PlatformsHub.css'

const path = '/tasks/platforms'
const freq = { d: 'Daily', w: 'Weekly', m: 'Monthly' }
const roles = Object.entries(ROLE_LABEL)
const proofs = [['tick', 'Tick only'], ['number', 'Number'], ['link', 'Link'], ['note', 'Short note'], ['keywords', 'Keywords or list']]
const tabs = [['tasks', 'Daily · weekly · monthly'], ['strategies', 'Strategy'], ['kpis', 'KPIs'], ['audit', 'Audit'], ['updates', 'Updates log']]
const percent = ({ done, total }) => total ? Math.round(done / total * 100) : 0
const select = (k, l, o) => ({ k, l, o, t: 'sel', req: true, required: true })
const area = (k, l) => ({ k, l, t: 'area', required: true })
const platformFields = [
  { k: 'name', l: 'Platform name', required: true, full: true },
  select('owner', 'Owner', roles),
  select('color', 'Colour', ['Teal','Amber','Blue','Pink','Olive','Purple'].map((label,i) => ['--c' + (i+1), label])),
  area('goal', 'Goal'),
]
const taskFields = owners => [
  area('text', 'Task'), select('frequency', 'How often', Object.entries(freq)),
  select('ownerRole', 'Who does it', owners), select('proof', 'Proof required when ticking', proofs),
  { k: 'group', l: 'Group or platform label' },
]

function PlatformName({ p }) {
  return <><i className="dot" style={{ background: 'var(' + p.color + ')' }} /> {p.name}</>
}

function PlatformCard({ p }) {
  return <button className="card hub-card" onClick={() => go('platforms', { platform: p.key })}>
    <div className="hd"><h3><PlatformName p={p} /></h3><Pill>{ROLE_LABEL[p.owner]}</Pill></div>
    <p className="sm mut">{p.goal}</p>
    <div className="row hub-scores">
      {Object.entries({ d: 'Today', w: 'Week', m: 'Month' }).map(([f, label]) =>
        <div key={f}><Ring p={percent(p.scores[f])} size={46} col={'var(' + p.color + ')'} /><div className="sub">{label}</div></div>)}
      <div className="sub hub-counts">{p.strategies.filter(s => s.status === 'Active').length} active strategies<br />
        {p.updates.length} updates logged<br />{p.kpis.filter(k => k.actual != null).length}/{p.kpis.length} KPIs filled</div>
    </div>
  </button>
}

export default function PlatformsHub() {
  const { user, can } = useAuth()
  const { params } = useRoute()
  const { data, loading, error, reload } = useApi(path)
  const [form, setForm] = useState(null)
  const p = data?.platforms.find(item => item.key === params.platform)
  const edit = can('platforms', 'e')
  const boss = ['owner', 'head'].includes(user.role)
  const owners = boss ? roles : [[user.role, ROLE_LABEL[user.role]]]
  const back = <button className="btn sm" onClick={() => go('platforms')}>← All platforms</button>
  const save = async action => { await action; await reload() }
  const change = patch => save(api.patch(path + '/' + p.key, { ...patch, __v: p.__v }))
  const platformForm = item => setForm({
    title: item ? 'Edit platform' : 'Add platform', fields: platformFields,
    initial: item ? { name: item.name, goal: item.goal, owner: item.owner, color: item.color } : { owner: user.role, color: '--c1' },
    onSubmit: item ? change : values => save(api.post(path, values)),
  })
  if (params.platform === 'recurring') return <div className="stack">
    <div>{back}</div>
    <CrudList title="Recurring role tasks" path="/tasks/templates?source=recurring" canEdit={edit}
      defaults={{ frequency: 'd', proof: 'tick', ownerRole: user.role === 'owner' ? 'head' : user.role, source: 'recurring', group: 'Recurring task', active: true }}
      filterRows={rows => rows.filter(r => r.active)} fields={taskFields(owners)} addLabel="Add task"
      cols={[{ k: 'frequency', l: 'How often', render: r => freq[r.frequency] }, { k: 'text', l: 'Task' },
        { k: 'ownerRole', l: 'Who', render: r => ROLE_LABEL[r.ownerRole] }, { k: 'group', l: 'Group' },
        { k: 'proof', l: 'Proof', render: r => r.autoRule || proofs.find(([v]) => v === r.proof)?.[1] }]} />
  </div>
  return <div className="platform-hub"><PageState loading={loading} error={error}>
    {p ? <PlatformDetail key={p.key} {...{ p, edit, change, setForm, back, platformForm, owners, boss, save }} /> : <>
      <div className="row hub-actions">
        {edit && <button className="btn sm pri" onClick={() => platformForm()}>＋ Add platform</button>}
        <button className="btn sm" onClick={() => go('platforms', { platform: 'recurring' })}>Recurring role tasks</button>
      </div>
      <div className="note info">One page per platform: its strategy, daily, weekly and monthly tasks, KPIs, audit checklist and updates log. Tick tasks as they are done. The scorecard here and on the Owner Dashboard updates automatically.</div>
      <div className="grid g3">{data?.platforms.map(item => <PlatformCard key={item.key} p={item} />)}</div>
    </>}
    {form && <FormModal {...form} onClose={() => setForm(null)} />}
  </PageState></div>
}

function TaskColumns({ p, edit, owners, boss, save, setForm }) {
  const { user, can } = useAuth()
  const [proof, setProof] = useState(null)
  const [busy, setBusy] = useState(false)
  const open = (frequency, task) => setForm({
    title: task ? 'Edit task' : 'Add task', fields: taskFields(owners),
    initial: task || { frequency, group: p.name, proof: 'tick', ownerRole: boss ? p.owner : user.role, source: 'platform', platform: p.key },
    onSubmit: v => save(task ? api.patch('/tasks/templates/' + task._id, v) : api.post('/tasks/templates', v)),
    onDelete: task && (() => save(api.del('/tasks/templates/' + task._id))),
  })
  async function tick(t, value) {
    setBusy(true)
    const url = '/tasks/check/' + t._id
    try { await save(t.done ? api.del(url) : api.post(url, { value })) }
    finally { setBusy(false) }
  }
  return <>
    <div className="grid g3">{Object.entries(freq).map(([f, label]) => {
      const score = p.scores[f]
      return <Card key={f} title={label} actions={<><span className="sub">{score.done} of {score.total}</span>
        {edit && <button className="btn sm" aria-label={'Add ' + label + ' task'} onClick={() => open(f)}>＋</button>}</>}>
        <Bar p={percent(score)} c="good" />
        {p.tasks.filter(t => t.frequency === f).map(t =>
          <div className={'chk' + (t.done ? ' done' : '')} key={t._id}>
            <input id={'hub-' + t._id} type="checkbox" checked={t.done}
              disabled={busy || !can('myday','e') || t.ownerRole !== user.role || !!t.autoRule || (t.done && !t.mine)}
              onChange={() => !t.done && t.proof !== 'tick' ? setProof(t) : act(() => tick(t))} />
            <label className="t" htmlFor={'hub-' + t._id}>{t.text}<span className="sub">{ROLE_LABEL[t.ownerRole]}{t.autoRule ? ' · Automatic' : ''}</span></label>
            {edit && <button className="btn sm ghost" aria-label="Edit task" onClick={() => open(f,t)}>✎</button>}
          </div>)}
      </Card>
    })}</div>
    <p className="sub">Daily tasks reset each morning, weekly on Monday, monthly on the 1st. Scores cover the whole team. {boss ? 'Only the assigned role can tick a task.' : 'Only tasks for your role are shown.'}</p>
    {proof && <ProofModal task={proof} busy={busy} onClose={() => setProof(null)} onSubmit={v => tick(proof,v)} />}
  </>
}

function kpiStatus({ label, target, actual }) {
  if (actual == null) return <Pill>Not entered</Pill>
  const lower = /cost|fake|time|load|seconds/i.test(label)
  if (lower ? actual <= target : actual >= target) return <Pill c="good">On target</Pill>
  return (lower ? target / actual : actual / target) >= 0.7 ? <Pill c="warn">Close</Pill> : <Pill c="bad">Behind</Pill>
}

function PlatformDetail(props) {
  const { p, edit, change, setForm, back, platformForm } = props
  const [tab, setTab] = useState('tasks')
  const [busy, setBusy] = useState(false)
  const complete = p.audit.filter(a => a.done).length
  const update = async patch => {
    setBusy(true)
    try { await act(() => change(patch)) }
    finally { setBusy(false) }
  }
  const modify = (field, item, patch) => update({ [field]: p[field].map(row => row === item ? { ...row, ...patch } : row), audited: field === 'audit' })
  const remove = (field, item) => edit && <button className="btn sm ghost" disabled={busy} aria-label="Delete" onClick={() => {
    if (window.confirm('Delete this entry?')) update({ [field]: p[field].filter(row => row !== item) })
  }}>×</button>
  const add = (title, fields, initial, field) => edit && <button className="btn sm pri" disabled={busy}
    onClick={() => setForm({ title, fields, initial, onSubmit: v => change({ [field]: [v, ...p[field]] }) })}>＋ {title}</button>
  const editList = (title, field) => {
    const kpi = field === 'kpis'
    const name = kpi ? 'label' : 'text'
    setForm({
      title, fields: [{ k: 'lines', t: 'area', l: kpi ? 'One KPI per line (name | target)' : 'One check per line' }],
      initial: { lines: p[field].map(row => kpi ? row.label + ' | ' + row.target : row.text).join('\n') },
      onSubmit: ({ lines }) => {
        const seen = new Set()
        const rows = lines.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
          const [label, target, extra] = kpi ? line.split('|').map(x => x.trim()) : [line]
          if (!label || seen.has(label)) throw new Error('Use a unique name on each line.')
          if (kpi && (!target || extra !== undefined || !Number.isFinite(Number(target)))) throw new Error('Enter each KPI as name | target.')
          seen.add(label)
          return { ...p[field].find(row => row[name] === label), [name]: label, ...(kpi && { target: Number(target) }) }
        })
        return change({ [field]: rows })
      },
    })
  }
  const listButton = (title, field) => edit && <button className="btn sm" disabled={busy} onClick={() => editList(title, field)}>✎ {title}</button>
  const number = field => row => <input type="number" step="any" aria-label={row.label + ' ' + field}
    key={row.label + field + row[field]} defaultValue={row[field] ?? ''} disabled={!edit || busy}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
    onBlur={e => {
      const input = e.currentTarget
      const value = input.value === '' ? null : input.valueAsNumber
      input.value = row[field] ?? ''
      if (value !== (row[field] ?? null) && (value != null || field === 'actual')) modify('kpis', row, { [field]: value })
    }} />
  return <>
    <div className="row hub-actions">{back}<h2><PlatformName p={p} /></h2><Pill>Owner: {ROLE_LABEL[p.owner]}</Pill>
      {edit && <button className="btn sm" onClick={() => platformForm(p)}>✎ Edit platform</button>}
      <Ring p={percent(p.scores.d)} size={44} col={'var(' + p.color + ')'} /><span className="sub">today</span>
    </div>
    <p className="sm hub-actions">{p.goal}</p>
    <Tabs tabs={tabs} value={tab} onChange={setTab} />
    {tab === 'tasks' && <TaskColumns {...props} />}
    {tab === 'strategies' && <Card title="Current strategies" actions={add('Add strategy', [area('text','Strategy')], { status: 'Active' }, 'strategies')}>
      <p className="sub">When a platform changes or a test finishes, decide which strategies to keep, test or retire.</p>
      {p.strategies.map((s,i) => <div key={s._id || i} className="chk"><div className="t">{s.text}</div>
        <select aria-label="Strategy status" disabled={!edit || busy} value={s.status} onChange={e => modify('strategies',s,{ status: e.target.value })}>
          {['Active','Testing','Retired'].map(status => <option key={status}>{status}</option>)}
        </select>{remove('strategies',s)}</div>)}
    </Card>}
    {tab === 'kpis' && <Card title="KPIs: target vs actual" sub="Starter targets. Edit them to match your plan." actions={listButton('Edit KPI list','kpis')}>
      <Table rows={p.kpis} cols={[{ k:'label', l:'KPI' }, { k:'target', l:'Target', n:true, render:number('target') },
        { k:'actual', l:'Actual (this period)', n:true, render:number('actual') }, { l:'Status', render:kpiStatus }]} />
    </Card>}
    {tab === 'audit' && <Card title="Audit checklist" actions={listButton('Edit checks','audit')}
      sub={complete + ' of ' + p.audit.length + ' · ' + (p.audited ? 'last audited ' + fmtD(p.audited) : 'never audited')}>
      <Bar p={percent({ done: complete, total: p.audit.length })} c="good" />
      {p.audit.map(a => <label className={'chk' + (a.done ? ' done' : '')} key={a.text}>
        <input type="checkbox" checked={!!a.done} disabled={!edit || busy} onChange={() => modify('audit',a,{ done: !a.done })} />
        <span className="t">{a.text}</span></label>)}
    </Card>}
    {tab === 'updates' && <Card title="Platform updates and decisions" actions={add('Log an update', [
      { k:'date', l:'Date', t:'date', required:true }, select('relevance','Relevance',['High','Medium','Low']),
      area('text','What changed'), { k:'decision', l:'Decision' }, select('owner','Owner',roles), { k:'outcome', l:'Outcome', t:'area' },
    ], { date:todayIST(), relevance:'Medium', owner:p.owner }, 'updates')}>
      <Table rows={p.updates} empty="Nothing logged yet. The weekly platform scan adds entries here." cols={[
        { k:'date', l:'Date', render:u => fmtD(u.date) }, { k:'text', l:'What changed' },
        { k:'relevance', l:'Relevance', render:u => <Pill c={u.relevance === 'High' ? 'bad' : u.relevance === 'Medium' ? 'warn' : ''}>{u.relevance}</Pill> },
        { k:'decision', l:'Decision' }, { k:'owner', l:'Owner', render:u => ROLE_LABEL[u.owner] },
        { k:'outcome', l:'Outcome' }, { k:'actions', l:'', render:u => remove('updates',u) },
      ]} />
    </Card>}
  </>
}
