import { useState } from 'react'
import { api } from '../api/client.js'
import ContentItemDrawer from '../components/ContentItemDrawer.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { addDays, Bar, Card, fmtD, FORMAT_LABEL, FormModal, go, Kpi, PageState, pct, Pill, PLATFORM_LABEL, ROLE_LABEL, Table, Tabs, toast, useApi, useRoute } from '../components/ui.jsx'
import { guides } from './deskGuides.js'
import { stages } from './playbookReference.js'
import './DailyWork.css'

const dateIST = time => new Date(new Date(time).getTime() + 330 * 60000).toISOString().slice(0,10)
const total = rows => rows.reduce((n, r) => n + r.units, 0)
const isLink = url => /^https?:\/\//i.test(url)
const researchFields = [
  { k: 'type', l: 'Type', t: 'sel', req: true, o: ['platform change', 'trend', 'competitor', 'audience', 'keyword', 'editing style', 'thumbnail', 'hook'] },
  { k: 'platform', l: 'Platform', t: 'sel', o: Object.entries(PLATFORM_LABEL) },
  { k: 'text', l: 'Finding', t: 'area' }, { k: 'link', l: 'Link', t: 'url' },
  { k: 'why', l: 'How we can use it', t: 'area' }, { k: 'action', l: 'Action' },
]
const ideaFields = [
  { k: 'text', l: 'Idea', t: 'area' }, { k: 'format', l: 'Best format' }, { k: 'pillar', l: 'Pillar' },
  { k: 'source', l: 'Source', t: 'sel', o: ['owner', 'doctor', 'sales calls', 'parents', 'competitor', 'trend', 'comments', 'team'] },
  ...['impact','confidence','ease'].map(k => ({ k, l: k + ' (1–10)', t: 'number' })),
]

function WorkRows({ rows, open, date }) {
  return <div className="stack">{rows.map(r => <div className={'sev ' + (r.overdue ? 'bad' : 'info')} key={r._id}>
    <div className="work-main">
      <b>{r.lane === 'fast' ? '⚡ ' : r.lane === 'ad' ? 'Ad · ' : ''}{r.title || 'Untitled piece'}</b>
      <span className="sm">{r.stage} · {PLATFORM_LABEL[r.platform]} {r.format === 'youtube' ? 'Long video' : FORMAT_LABEL[r.format] || r.format} · planned {r.day === date ? 'today' : fmtD(r.day)} · due <strong>{fmtD(r.deadline)}{r.overdue && ' (overdue)'}</strong> · posts {fmtD(r.postDate)}</span>
      {r.reason && <p className="sm"><strong>Sent back</strong> · {r.reason}</p>}
    </div>
    {!!r.required && <span className="sm" title="Required checklist">☑ {r.checked}/{r.required}</span>}
    <button className="btn sm pri" onClick={() => open(r)}>Open work card</button>
  </div>)}</div>
}

function Calendar({ data, open }) {
  const [month, setMonth] = useState(data.date.slice(0,7))
  const [year, m] = month.split('-').map(Number)
  const shift = delta => setMonth(new Date(Date.UTC(year, m - 1 + delta, 1)).toISOString().slice(0,7))
  const lead = (new Date(month + '-01').getUTCDay() + 6) % 7
  const count = new Date(Date.UTC(year, m, 0)).getUTCDate()
  return <Card>
    <div className="row dw-gap">
      <button className="btn sm" aria-label="Previous month" onClick={() => shift(-1)}>←</button>
      <b>{new Date(month + '-01').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</b>
      <button className="btn sm" aria-label="Next month" onClick={() => shift(1)}>→</button>
      <Pill c="info">Planned</Pill><Pill c="bad">Planned after deadline</Pill><Pill c="good">Done</Pill><Pill c="warn">Shoot</Pill>
    </div>
    <div className="tw"><div className="desk-cal">
      {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day => <b key={day}>{day}</b>)}
      {Array.from({ length: count }, (_, i) => {
        const date = month + '-' + String(i + 1).padStart(2, '0')
        const planned = data.plan.filter(r => r.day === date)
        const done = data.completed.filter(r => r.day === date)
        return <div key={date} style={i === 0 ? { gridColumnStart: lead + 1 } : undefined} className={date === data.date ? 'current' : ''}>
          <strong>{i+1}</strong> {!!planned.length && <span className="sub">{total(planned).toFixed(1)}u</span>}
          {[...planned, ...done].map(r => <button key={r._id + r.step} onClick={() => open(r)}
            className={done.includes(r) ? 'done' : r.day > r.deadline ? 'late' : r.step === 'shoot' ? 'shoot' : ''}>{r.stage} · {r.title || r.format}</button>)}
        </div>
      })}
    </div></div>
  </Card>
}

function Files({ data, open }) {
  const [q, search] = useState('')
  const rows = data.files.filter(r => (r.title + ' ' + r.type).toLowerCase().includes(q.trim().toLowerCase()))
  return <Card title="Files" actions={<input type="search" placeholder="Search piece or file type" value={q} onChange={e => search(e.target.value)} />}>
    <Table rows={rows} rowKey={r => r._id + r.type} empty="No matching file links." cols={[
      { k: 'title', l: 'Piece', render: r => <button className="btn sm ghost" onClick={() => open(r)}>{r.title || r.format}</button> },
      { k: 'postDate', l: 'Posts', render: r => fmtD(r.postDate) },
      { k: 'link', l: 'File', render: r => isLink(r.link) ? <a href={r.link} target="_blank" rel="noreferrer">{r.type} ↗</a> : r.type },
    ]} />
  </Card>
}

function DeskBody({ data, reload, open, tab }) {
  const { can, user } = useAuth()
  const [add, setAdd] = useState('')
  const { role, plan, today, capacity, completed, extra, library, week } = data
  const config = guides[role]
  const inWeek = d => d >= week && d <= addDays(week, 6)
  const due = completed.filter(r => inWeek(r.deadline))
  const findings = library.filter(r => r.kind === 'research')
  const ideas = library.filter(r => r.kind === 'idea')
  const current = findings.filter(r => inWeek(dateIST(r.createdAt)))
  const ideaCount = ideas.filter(r => inWeek(dateIST(r.createdAt))).length
  const target = config.res.reduce((n, [, count]) => n + count, 0)
  const units = total(today)
  const onTime = completed.filter(r => r.onTime).length
  const shoots = extra.shoots.filter(r => (r.deadline || r.postDate) <= addDays(data.date, 6))
  const actions = can('rdesk','e') && <><button className="btn sm" onClick={() => setAdd('research')}>＋ Finding</button><button className="btn sm" onClick={() => setAdd('idea')}>＋ Idea</button></>
  const links = <div className="row dw-links">
    {can('myday') && <button className="btn sm" onClick={() => go('myday')}>My Day</button>}
    {can('pplay') && <button className="btn sm" onClick={() => go('pplay')}>Platform Playbook</button>}
    {can('approve') && <button className="btn sm" onClick={() => go('approve')}>Approvals</button>}
    {role === 'perf' && can('adeng') && <button className="btn sm" onClick={() => go('adeng')}>Ad Engine ({extra.live} live)</button>}
    {role === 'seo' && can('seo') && <button className="btn sm" onClick={() => go('seo')}>SEO Command ({extra.keywordsToday}/3 keywords today)</button>}
    {role === 'med' && can('trust') && <button className="btn sm" onClick={() => go('trust')}>Consent ({extra.consent})</button>}
  </div>
  return <>
    {role === 'editor' && !extra.editorSeparate && <div className="note info dw-gap">Edit steps currently go to Video & Creative. The Marketing Owner can change the separate editor setting in Content pipeline.</div>}
    {tab === 'today' && <>
      <div className="grid g4">
        <Kpi label="Planned for today" value={today.length} sub={'About ' + units.toFixed(1) + ' of ' + capacity + ' work units'} tone={units <= capacity ? ['Fits','good'] : ['Over capacity','warn']} />
        <Kpi label="Overdue" value={data.overdue} sub="Do these first" tone={data.overdue ? ['Act','bad'] : ['Clear','good']} />
        <Kpi label="This week" value={due.length + ' / ' + (due.length + plan.filter(r => inWeek(r.deadline)).length)} sub="Steps due this week, done" />
        <Kpi label="Research this week" value={current.length + (target ? ' / ' + target : '')} sub="Findings logged" />
      </div>
      <div className="grid g2">
        <Card title="Today's work" actions={<span className="sub">Planned by deadline and your daily capacity</span>}>
          <WorkRows rows={today} open={open} date={data.date} />
          {!today.length && <p className="mut">Nothing planned for today.</p>}
          {data.plans.length > 0 && <p className="sub dw-links">Monthly plans · {data.plans.map(p => <Pill key={p.month}>{p.month} · {p.status}</Pill>)}</p>}
          {plan.length > today.length && <p className="sub dw-links">{plan.length - today.length} more steps planned for later days.</p>}
        </Card>
        <div className="stack">
          {['video','med','head'].includes(role) && <Card title="Shoots this week">
            {!shoots.length && <p className="mut">No upcoming shoots due this week.</p>}
            {shoots.map(r => <div key={r._id} className="row dw-between sm"><span><b>{fmtD(r.deadline || r.postDate)}</b> · {r.title || 'Untitled'}</span><button className="btn sm" onClick={() => open(r)}>Shoot brief</button></div>)}
          </Card>}
          <Card title="Research and ideas this week" actions={actions}>
            <div className="stack">{config.res.map(([type, n]) => {
              const count = current.filter(r => r.type?.toLowerCase() === type.toLowerCase()).length
              return <div key={type}><div className="row dw-between sm"><span>{type}</span><span><b>{count}</b> / {n}</span></div><Bar p={100 * count/n} /></div>
            })}
            <div className="row dw-between sm"><span>Ideas added (this week)</span><span><b>{ideaCount}</b> / {config.ideas}</span></div></div>
          </Card>
          <Card title="Your day">{config.day.map(([time, text]) => <div className="sm dw-schedule" key={time}><b>{time}</b> · {text}</div>)}{links}</Card>
        </div>
      </div>
    </>}
    {tab === 'queue' && <div className="stack">
      {!plan.length && <Card><p className="mut">Your queue is clear.</p></Card>}
      {[...new Set(plan.map(r => r.step))].map(key => {
        const rows = plan.filter(r => r.step === key)
        return <Card key={key} title={rows[0].stage} actions={<span className="sub">{rows.length} steps</span>}><WorkRows rows={rows} open={open} date={data.date} /></Card>
      })}
    </div>}
    {tab === 'cal' && <Calendar data={data} open={open} />}
    {tab === 'files' && <Files data={data} open={open} />}
    {tab === 'research' && <>
      <div className="row dw-gap">{actions}{links}</div>
      <div className="grid g2">{[['My findings', findings], ['My ideas', ideas]].map(([label, rows]) =>
        <Card title={label} key={label} actions={<span className="sub">{rows.filter(r => inWeek(dateIST(r.createdAt))).length} this week</span>}>
          {!rows.length && <p className="mut">Nothing logged yet.</p>}
          {rows.map(r => <div key={r._id} className="dw-entry">
            <div className="sub">{r.type || r.format || r.kind} · {PLATFORM_LABEL[r.platform] || r.platform} · {fmtD(dateIST(r.createdAt))}</div>
            <b>{r.text}</b> {isLink(r.link) && <a href={r.link} target="_blank" rel="noreferrer">Source ↗</a>}
            <p className="sm">{r.why} {r.action}</p>
          </div>)}
        </Card>)}</div>
    </>}
    {tab === 'sop' && <div className="grid g2">
      <Card title="How you work">{config.steps.map(([label, text], i) => <div className="dw-entry" key={label}><b>{i+1}. {label}</b><p className="sm mut">{text}</p></div>)}</Card>
      <Card title="Deadlines (SLA)"><Table rows={Object.entries(data.deadlines).filter(([step]) => stages[step]?.[1] === role || plan.some(r => r.step === step)).map(([step, days]) => ({ step: stages[step]?.[0] || step, days }))} cols={[
        { k: 'step', l: 'Step' }, { k: 'days', l: 'Days before posting' },
      ]} empty="No production deadlines." />{links}</Card>
    </div>}
    {tab === 'perf' && <>
      <div className="grid g4">
        <Kpi label="Steps done (30 days)" value={completed.length} />
        <Kpi label="On time" value={pct(completed.length ? 100 * onTime / completed.length : null)} sub="Target 90%" />
        <Kpi label="Sent back (30 days)" value={data.returns} />
        <Kpi label="Open steps" value={plan.length} sub={data.overdue + ' overdue'} />
      </div>
      <Card title="Completed work" actions={can('score') && <button className="btn sm" onClick={() => go('score')}>Open scorecards</button>}>
        <Table rows={[...completed].sort((a,b) => b.day.localeCompare(a.day))} rowKey={r => r._id + r.step} onRow={open} cols={[
          { k: 'day', l: 'Done', render: r => fmtD(r.day) }, { k: 'title', l: 'Piece' }, { k: 'stage', l: 'Step' },
          { k: 'deadline', l: 'Due', render: r => fmtD(r.deadline) }, { k: 'onTime', l: 'Result', render: r => <Pill c={r.onTime ? 'good' : 'warn'}>{r.onTime ? 'On time' : 'Late'}</Pill> },
        ]} />
      </Card>
    </>}
    {add && <FormModal title={add === 'idea' ? 'Add an idea' : 'Research finding'} onClose={() => setAdd('')}
      fields={add === 'idea' ? ideaFields : researchFields}
      initial={add === 'idea' ? { source: role === 'med' ? 'doctor' : 'team', impact: 5, confidence: 5, ease: 5 } : { type: config.res[0]?.[0].toLowerCase() || 'trend' }}
      onSubmit={async v => {
        if (!v.text?.trim()) throw new Error('Enter a finding or idea.')
        await api.post('/work/library/' + add, { ...v, deskRole: user.role === role ? undefined : role })
        await reload()
        toast(add === 'idea' ? 'Idea added' : 'Finding logged')
      }} />}
  </>
}

export default function MyDesk() {
  const { user, can } = useAuth()
  const { params } = useRoute()
  const boss = ['owner','head'].includes(user.role)
  const role = boss ? (Object.hasOwn(guides, params.role) ? params.role : user.role === 'head' ? 'head' : 'video') : user.role
  const { data, loading, error, reload } = useApi(guides[role] ? '/work/desk?role=' + role : null)
  const tabs = [['today','Today'], ['queue','My queue (' + (data?.plan.length || 0) + ')'], ['cal','Work calendar'], ['files','Files'], ['research','Research & ideas'], ['sop','How I work'], ['perf','My performance']]
  const tab = tabs.find(([key]) => key === params.tab)?.[0] || 'today'
  const navigate = (key, item) => go('rdesk', { role, tab: key, ...(item && { item }) })
  return <div className="dw my-desk">
    {boss && <label className="desk-picker dw-gap">
      <span className="sub">View desk</span>
      <select value={role} onChange={e => e.target.value === 'writer' ? go('wdesk') : go('rdesk', { role: e.target.value })}>
        {Object.keys(guides).map(key => <option key={key} value={key}>{ROLE_LABEL[key]}</option>)}
        {can('wdesk') && <option value="writer">Content Writer</option>}
      </select>
    </label>}
    {boss && <div className="row dw-roles dw-gap"><span className="sub">View desk:</span>
      {Object.keys(guides).map(key => <button key={key} className={'btn sm' + (role === key ? ' pri' : '')} onClick={() => go('rdesk', { role: key })}>{ROLE_LABEL[key]}</button>)}
      {can('wdesk') && <button className="btn sm" onClick={() => go('wdesk')}>Content Writer</button>}
    </div>}
    {!guides[role] ? <Card title="My work"><button className="btn pri" onClick={() => go(can('wdesk') ? 'wdesk' : 'myday')}>{can('wdesk') ? "Open Writer's Desk" : 'Open My Day'}</button></Card> : <>
      <div className="hd"><h3>{guides[role].n}</h3><span className="sub">{ROLE_LABEL[role]}</span></div>
      <Tabs tabs={tabs} value={tab} onChange={key => navigate(key)} />
      <PageState loading={loading} error={error}>
        {data && <DeskBody key={role} data={data} reload={reload} tab={tab} open={r => navigate(tab, r._id)} />}
      </PageState>
      {params.item && <ContentItemDrawer id={params.item} onClose={() => navigate(tab)} onChanged={reload} />}
    </>}
  </div>
}
