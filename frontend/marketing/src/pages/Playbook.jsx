import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, addDays, Card, Kpi, nextMonth, PROD_LABEL, ROLE_LABEL, Table, Tabs, todayIST, FORMAT_LABEL, FormModal, go, PageState, PLATFORM_LABEL, toast, useApi, useRoute } from '../components/ui.jsx'
import './Playbook.css'

import { goals, platforms, responsibilities, rules as base, slots, stages, targets, team, workflow } from './playbookReference.js'

const steps = Object.fromEntries(Object.entries(stages).map(([k, [label]]) => [k, label]))
const types = ['platform change', 'trend', 'competitor', 'audience', 'keyword', 'editing style', 'thumbnail', 'hook']
const formats = Object.entries({ ...FORMAT_LABEL, page: 'Website page' })
const rulesPath = '/work/playbook'
const researchPath = '/work/library/research'
const isLive = r => r.active && r.status === 'approved'
const title = s => s[0].toUpperCase() + s.slice(1)
const platformName = key => platforms[key] || PLATFORM_LABEL[key] || key || 'Unspecified'
const formatNames = r => r.formats?.length ? r.formats.map(k => FORMAT_LABEL[k] || k).join(', ') : 'All formats'
const researchFields = [
  { k: 'type', l: 'Finding type', t: 'sel', req: true, o: types.map(t => [t, title(t)]) },
  { k: 'platform', l: 'Platform', t: 'sel', req: true, o: [...Object.entries(platforms), ['rep', PLATFORM_LABEL.rep]] },
  { k: 'text', l: 'Finding', t: 'area' },
  { k: 'link', l: 'Source link', t: 'url', full: true, ph: 'https://' },
  { k: 'why', l: 'How we can use it', t: 'area' },
  { k: 'action', l: 'Next action', full: true },
]
const ruleFields = [
  { k: 'platform', l: 'Platform', t: 'sel', req: true, o: Object.entries(platforms) },
  { k: 'step', l: 'Production step', t: 'sel', req: true, o: Object.entries(steps) },
  { k: 'formats', l: 'Formats (leave empty for all)', t: 'checks', o: formats },
  { k: 'text', l: 'Checklist rule', t: 'area' },
  { k: 'source', l: 'Source or reference link', full: true },
  { k: 'required', l: 'Required to complete the step', t: 'check' },
  { k: 'active', l: 'Active after approval', t: 'check' },
]
function Reference({ value }) {
  if (!value) return null
  return /^https?:\/\//i.test(value)
    ? <a href={value} target="_blank" rel="noopener noreferrer">View source ↗</a>
    : <span>{value}</span>
}

const tabs = [['book', 'Playbook by platform'], ['research', 'Research & updates'], ['roles', 'Roles & checklists'], ['flow', 'Workflow']]
const labels = { Reel: 'reel', Short: 'reel', Carousel: 'carousel', Post: 'post', 'Long video': 'youtube', Blog: 'blog', 'Website page': 'page' }
const templates = base.map(([platform, fmt, step, text, required]) => ({
  platform, step, text, required: !!required, active: true, template: true,
  formats: fmt === '*' ? [] : [...new Set(fmt.split('|').map(k => labels[k]))],
  caption: fmt === '*' ? 'all formats' : fmt.replaceAll('|', ', '),
}))
const weekdays = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
const owners = ['Strategist', 'Strategist', 'Strategist + Performance', 'Social Manager', 'SEO']
const dateIST = value => new Date(new Date(value).getTime() + 330 * 60000).toISOString().slice(0, 10)

function Choices({ items, value, change }) {
  return <div className="row pb-choices">{items.map(([key, label]) =>
    <button key={key} aria-pressed={key === value} className={'btn sm' + (key === value ? ' pri' : '')} onClick={() => change(key)}>{label}</button>)}</div>
}

function Goals({ platform, plan }) {
  const { can } = useAuth()
  const lines = plan?.slotTemplate?.length
    ? plan.slotTemplate.map(s => [s.platform, FORMAT_LABEL[s.format] || s.format, PROD_LABEL[s.productionType] || s.productionType, (s.weekdays || []).map(i => weekdays[i]).join(' ')])
    : slots
  const selected = lines.filter(([key]) => key === platform)
  if (!goals[platform] && !selected.length) return null
  return <div className="grid g2">
    <Card title={platformName(platform) + ': role and goal'}><p className="sm">{goals[platform]}</p></Card>
    <Card title="Weekly targets from the plan" actions={can('cplan') && <button className="btn sm" onClick={() => go('cplan', { tab: 'template' })}>Slot template</button>}>
      {selected.map(([, format, production, days], i) => <div key={i} className="sm pb-slot"><b>{days.split(/\s+/).filter(Boolean).length} × {format}</b> a week · {production} · {days}</div>)}
      {!selected.length && <p className="mut">Not in the slot template.</p>}
      {!plan?.slotTemplate?.length && selected.length > 0 && <small className="sub pb-suggested">Suggested template</small>}
    </Card>
  </div>
}

function RoleView({ rules, seeAll }) {
  const { user, can } = useAuth()
  const [role, setRole] = useState(team.includes(user.role) ? user.role : 'writer')
  const queue = useApi(can('cprod') ? '/content/by-role' : null)
  const work = queue.data?.roles?.find(r => r.role === role)
  const assigned = Object.keys(stages).filter(k => k !== 'plan' && (stages[k][1] === role || (k === 'sappr' && role === 'med')))
  return <>
    <Choices items={team.map(r => [r, ROLE_LABEL[r]])} value={role} change={setRole} />
    <div className="grid g2">
      <Card title="Responsibilities">
        {responsibilities[role].map(x => <div key={x} className="sm pb-line">• {x}</div>)}
        {can('cprod') && <>
          <div className="hd pb-gap"><h3>Open work</h3><button className="btn sm" onClick={() => go('cprod')}>Queue</button></div>
          <PageState loading={queue.loading} error={queue.error}><p className="sm">{work?.open || 0} steps waiting · {work?.overdue || 0} overdue</p></PageState>
        </>}
      </Card>
      <Card title="Checklists this role follows">
        {assigned.map(step => {
          const group = rules.filter(r => r.step === step)
          return <div className="pb-stage" key={step}><b className="sm">{steps[step]}</b> <span className="sub">{group.length} rules across {new Set(group.map(r => r.platform)).size} platforms</span>
            {group.slice(0, 4).map(r => <div className="sub" key={r._id || r.text}>• {platformName(r.platform)}: {r.text}</div>)}
          </div>
        })}
        <button className="btn sm" onClick={seeAll}>See the full playbook</button>
      </Card>
    </div>
  </>
}

function Workflow() {
  const { can } = useAuth()
  return <Card title="How content moves">
    {workflow.map(([heading, text, route], i) => <div key={heading} className="row pb-flow">
      <b>{i + 1}</b><div><b className="sm">{heading}</b><div className="sm mut">{text}</div></div>
      {can(route) && <button className="btn sm ghost" onClick={() => go(route, route === 'pplay' ? { tab: 'research' } : undefined)}>Open</button>}
    </div>)}
    <p className="sub">Ads follow the same steps on a weekly cycle.</p>
  </Card>
}

function Research({ findings, edit, open, promote, added, canChange }) {
  const [type, setType] = useState('all')
  const today = todayIST()
  const monday = addDays(today, -((new Date(today).getUTCDay() + 6) % 7))
  const rows = findings.data?.items || []
  const shown = rows.filter(r => type === 'all' || type === r.type?.toLowerCase())
  const candidates = shown.filter(r => !added.has(r._id) && !['Added to playbook', 'Ignore'].includes(r.action)).slice(0, 8)
  return <PageState loading={findings.loading} error={findings.error}>
    <div className="note info">Every week the strategist checks what changed on each platform, what is trending, what competitors are doing, and what parents ask. Findings that work become playbook rules or topics.</div>
    <div className="grid g4">{Object.entries(targets).map(([name, target], i) => {
      const count = rows.filter(r => r.type?.toLowerCase() === name.toLowerCase() && r.createdAt && dateIST(r.createdAt) >= monday).length
      return <Kpi key={name} label={name} value={count + ' / ' + target} sub={'this week · ' + owners[i]} tone={count >= target ? ['Done', 'good'] : ['Open', 'warn']} />
    })}</div>
    {findings.data?.progress?.length > 0 && <p className="sub pb-line">My week · {findings.data.progress.map(t => title(t.type) + ' ' + t.count + '/' + t.target).join(' · ')}</p>}
    <Choices items={['all', ...types].map(t => [t, title(t)])} value={type} change={setType} />
    <Card title="Research & updates" actions={edit && <button className="btn sm pri" onClick={() => open({ type: type === 'all' ? 'trend' : type, platform: 'all' })}>+ Add finding</button>}>
      <Table rows={shown} cols={[
        { k: 'createdAt', l: 'Date', render: r => dateIST(r.createdAt) },
        { k: 'type', l: 'Type' }, { k: 'platform', l: 'Platform', render: r => platformName(r.platform) },
        { k: 'text', l: 'Finding' }, { k: 'link', l: 'Link', render: r => <Reference value={r.link} /> },
        { k: 'why', l: 'How we can use it' }, { k: 'action', l: 'Action', render: r => added.has(r._id) ? 'Added to playbook' : r.action },
        { k: 'by', l: 'By', render: r => r.createdBy?.name },
        { k: 'edit', l: '', render: r => canChange(r) && <button className="btn sm" onClick={() => open(r)}>Edit</button> },
      ]} />
    </Card>
    {promote && <Card title="Turn a finding into a rule" className="pb-gap">
      {candidates.map(r => <div key={r._id} className="row pb-promote"><span className="sm">{r.text}</span><button className="btn sm" onClick={() => promote(r)}>Add to playbook</button></div>)}
      {!candidates.length && <p className="mut">Nothing waiting.</p>}
    </Card>}
  </PageState>
}

export default function Playbook() {
  const { user, can } = useAuth()
  const { params } = useRoute()
  const tab = params.tab === 'log' ? 'research' : tabs.find(([key]) => key === params.tab)?.[0] || 'book'
  const [platform, setPlatform] = useState('ig')
  const [draft, setDraft] = useState(null)
  const [query, setQuery] = useState('')
  const [format, setFormat] = useState('')
  const [step, setStep] = useState('')
  const [busy, setBusy] = useState(false)
  const rules = useApi(rulesPath)
  const findings = useApi(tab === 'research' ? researchPath : null)
  const plan = useApi(can('cplan') && tab === 'book' ? '/content/plan/' + nextMonth(todayIST().slice(0,7)) : null)
  const boss = ['owner', 'head'].includes(user.role)
  const edit = can('pplay', 'e')
  const review = can('pplay', 'a') || (boss && can('approve', 'a') && edit)
  const logEdit = edit || can('lab', 'e') || can('rdesk', 'e')
  const own = r => r.createdBy?._id === user._id
  const saved = rules.data?.items || []
  const imported = new Set(saved.map(r => r.templateIndex).filter(Number.isInteger))
  const starters = templates.map((r, templateIndex) => ({ ...r, templateIndex })).filter(r =>
    !imported.has(r.templateIndex) && !saved.some(s => s.platform === r.platform && s.step === r.step && s.text === r.text))
  const all = [...starters, ...saved]
  const visible = all.filter(r => platform === 'ALL' || r.platform === platform)
  const pending = saved.filter(r => r.status === 'pending')
  const options = [...Object.entries(platforms)]
  if (saved.some(r => r.platform === 'rep')) options.push(['rep', PLATFORM_LABEL.rep])
  const selected = visible.filter(r => (!format || !r.formats?.length || r.formats.includes(format)) &&
    (!step || r.step === step) && [r.text, r.source, r.status].join(' ').toLowerCase().includes(query.toLowerCase()))
  const research = draft?.kind === 'research'
  const fields = research ? researchFields : review && draft?._id
    ? [...ruleFields, { k: 'status', l: 'Review status', t: 'sel', req: true, o: ['approved', 'pending', 'rejected'] }]
    : ruleFields
  const path = research ? researchPath : rulesPath
  const reload = research ? findings.reload : rules.reload
  function choose(key) {
    setPlatform(key)
    setQuery('')
    setFormat('')
    setStep('')
  }
  function addRule(finding) {
    const from = options.find(([k, label]) => [k, label.toLowerCase()].includes(finding?.platform?.toLowerCase()))
    setDraft({ platform: from?.[0] || (platform === 'ALL' ? 'all' : platform), step: step || 'script',
      formats: format ? [format] : [], active: true, required: false, text: finding?.text,
      source: finding?.link || (finding ? 'Research log' : ''), finding: finding?._id })
  }
  async function save(values) {
    if (!values.text?.trim()) throw new Error(research ? 'Enter a finding.' : 'Enter a rule.')
    const body = Object.fromEntries(fields.map(f => [f.k, values[f.k]]))
    body.text = body.text.trim()
    if (!draft._id && !research) {
      body.finding = draft.finding
      body.templateIndex = draft.templateIndex
    }
    const result = draft._id ? await api.patch(path + '/' + draft._id, body) : await api.post(path, body)
    await reload()
    if (!research) choose(body.platform)
    toast(result.item?.status === 'pending' ? 'Submitted for approval' : 'Saved')
  }
  async function remove() {
    if (!window.confirm('Delete this ' + (research ? 'finding' : 'rule') + '?')) return null
    await api.del(path + '/' + draft._id)
    await reload()
    return true
  }
  async function decide(r, status) {
    setBusy(true)
    await act(async () => {
      await api.patch(rulesPath + '/' + r._id, { status })
      await rules.reload()
    }, 'Rule ' + status)
    setBusy(false)
  }
  const actions = r => <div className="row">
    {review && r.status === 'pending' && ['approved','rejected'].map(s =>
      <button key={s} className="btn sm" disabled={busy} onClick={() => decide(r, s)}>{s === 'approved' ? 'Approve' : 'Reject'}</button>)}
    {edit && (r.template || review || (own(r) && !(r.required && isLive(r)))) &&
      <button className="btn sm" onClick={() => setDraft(r)}>{r.template ? 'Use rule' : 'Edit'}</button>}
  </div>
  return <div className="pb">
    <Tabs tabs={tabs} value={tab} onChange={key => go('pplay', { tab: key })} />
    <PageState loading={rules.loading} error={rules.error}>
      {tab === 'book' && <>
        <Choices items={[['ALL', 'All'], ...options]} value={platform} change={choose} />
        <Goals platform={platform} plan={plan.data?.plan} />
        <div className="note info">Each rule belongs to a step. When a person finishes that step for a piece on this platform, they tick these items. Required items must be ticked before the piece moves on.</div>
        {Object.entries(stages).map(([key, [label, role]]) => {
          const group = visible.filter(r => r.step === key)
          if (!group.length) return null
          return <Card className="pb-stage" key={key} title={label} actions={<span className="sub">{key === 'plan' ? 'Marketing Head and strategist' : ROLE_LABEL[role]}</span>}>
            {group.map(r => <div className="sm pb-line" key={r._id || r.text}>
              {r.required ? '●' : '○'} {r.text} <span className="sub">
                {platform === 'ALL' && platformName(r.platform) + ' · '}{r.caption || formatNames(r)}
                {r.source && <> · <Reference value={r.source} /></>}
                {!r.template && (r.active ? ' · ' + (isLive(r) ? 'live' : r.status) : ' · off')}
              </span>
            </div>)}
          </Card>
        })}
        <p className="sub">● required · ○ recommended</p>
        <p className="sub">Only live rules apply in production. The other entries are reference templates or rules awaiting activation.</p>
        {edit && <details className="pb-gap">
          <summary className="btn sm">Edit rules{pending.length ? ' · ' + pending.length + ' pending' : ''}</summary>
          <div className="row pb-gap pb-tools">
            <input type="search" placeholder="Search rules" value={query} onChange={e => setQuery(e.target.value)} />
            <select aria-label="All formats" value={format} onChange={e => setFormat(e.target.value)}><option value="">All formats</option>{formats.map(([k,l]) => <option key={k} value={k}>{l}</option>)}</select>
            <select aria-label="All steps" value={step} onChange={e => setStep(e.target.value)}><option value="">All steps</option>{Object.entries(steps).map(([k,l]) => <option key={k} value={k}>{l}</option>)}</select>
            <button className="btn sm pri" onClick={() => addRule()}>+ Add rule</button>
            {!!pending.length && <button className="btn sm" onClick={() => { choose('ALL'); setQuery('pending') }}>Pending review</button>}
          </div>
          <Table rows={selected} rowKey={r => r._id || r.templateIndex} cols={[
            { k: 'platform', l: 'Platform', render: r => platformName(r.platform) },
            { k: 'step', l: 'Step', render: r => steps[r.step] },
            { k: 'text', l: 'Rule' }, { k: 'formats', l: 'Formats', render: r => r.caption || formatNames(r) },
            { k: 'required', l: 'Required', render: r => r.required ? 'Yes' : 'No' },
            { k: 'status', l: 'Status', render: r => r.template ? 'Template' : r.status },
            { k: 'edit', l: '', render: actions },
          ]} />
        </details>}
      </>}
      {tab === 'research' && <Research findings={findings} edit={logEdit} open={r => setDraft({ ...r, kind: 'research' })}
        promote={edit ? addRule : null} added={new Set(saved.map(r => r.finding))} canChange={r => logEdit && (boss || own(r))} />}
      {tab === 'roles' && <RoleView rules={all.filter(r => r.template || isLive(r))} seeAll={() => { choose('ALL'); go('pplay') }} />}
      {tab === 'flow' && <Workflow />}
    </PageState>
    {draft && <FormModal title={(draft._id ? 'Edit ' : 'Add ') + (research ? 'research finding' : 'playbook rule')}
      fields={fields} initial={draft} onSubmit={save} onClose={() => setDraft(null)}
      note={!research && !review ? 'New required rules go to the Marketing Head for approval.' : null}
      onDelete={draft._id && (boss || research) ? remove : null} />}
  </div>
}
