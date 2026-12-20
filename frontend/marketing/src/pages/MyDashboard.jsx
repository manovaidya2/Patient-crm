import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import ContentItemDrawer from '../components/ContentItemDrawer.jsx'
import { addDays, Card, fmtD, FORMAT_LABEL, FormModal, go, Kpi, num, PageState, Pill, PLATFORM_LABEL, Table, toast, useApi } from '../components/ui.jsx'

const percent = value => value == null ? '—' : Math.round(value) + '%'
const rating = value => value == null ? null : value >= 85 ? ['On track', 'good'] : value >= 65 ? ['Needs attention', 'warn'] : ['Behind', 'bad']

export default function MyDashboard({ day, weekly, edit, toggle, isDone, isSaving, setDelegated, addTask }) {
  const { user, can } = useAuth()
  const [piece, setPiece] = useState(null)
  const [log, setLog] = useState(null)
  const content = useApi(can('cprod') ? '/content/queue' + (user.role === 'owner' ? '?role=head' : '') : null)
  const end = addDays(day.date, 10)
  const upcoming = (content.data?.items || []).filter(item => item.postDate <= end)
    .sort((a,b) => a.postDate.localeCompare(b.postDate))
  const daily = day.tasks.filter(t => t.frequency === 'd')
  const done = daily.filter(isDone).length
  const complete = daily.length > 0 && done === daily.length
  const open = day.delegated.filter(t => !isDone(t) || isSaving(t._id))
  const card = weekly.data?.card
  const kpis = card?.kpis || []
  const review = card?.reviews[0]
  const next = review && (review.nextReview || addDays(review.createdAt.slice(0,10), 30))
  const due = next && next <= day.date
  const canLog = can('home','e') && can('score','e') && ['owner','head'].includes(user.role)
  const tick = (task, assigned) => (
    <label className={'chk' + (isDone(task) ? ' done' : '')} key={task._id}>
      <input type="checkbox" checked={isDone(task)} disabled={!edit || task.auto || isSaving(task._id)}
        onChange={e => (assigned ? setDelegated : toggle)(task, e.target.checked)} />
      <span className="t">{task.text}
        <span className="sub">{assigned ? <>Due {fmtD(task.dueDate)} {task.dueDate < day.date && <Pill c="bad">Overdue</Pill>}</>
          : <><i className="day-dot" /> {task.group || PLATFORM_LABEL[task.platform]} {task.auto && <Pill c="info">Checked by system</Pill>}</>}
          {isSaving(task._id) && <Pill>Saving…</Pill>}
        </span>
      </span>
    </label>
  )

  return <>
    <div className="grid g4">
      <Kpi label="Today's checklist" value={done + '/' + daily.length} sub={percent(daily.length ? 100 * done / daily.length : 0) + ' done'}
        tone={complete ? ['Complete','good'] : ['In progress','']} />
      <Kpi label="My score this week" value={card?.overall ?? '—'} sub={'Checklist ' + percent(card?.checklist) + ' · KPIs ' + percent(card?.score)} tone={rating(card?.overall)} />
      <Kpi label="KPIs on track" value={card ? kpis.filter(k => k.attainment >= 85).length + '/' + kpis.length : '—'}
        sub={card ? kpis.filter(k => k.actual != null).length + ' have data this week' : ''} />
      <Kpi label="My review" value={next ? fmtD(next) : '—'} sub={next ? 'Next review' : card && can('perfos') ? 'No review scheduled' : ''} tone={due && ['Due','warn']} />
    </div>

    <div className="grid g2 day-checks">
      <Card title="Today" actions={<button className="btn sm" onClick={() => go('myday')}>Open My Day</button>}>
        {daily.length ? daily.map(task => tick(task, false)) : <p className="mut">No daily tasks for this role yet. Add recurring tasks in My Day.</p>}
      </Card>
      <Card title="Overview">
        {can('owner') ? <p className="sm mut">Open the <button className="btn sm" onClick={() => go('owner')}>Owner Dashboard</button> for the full picture.</p>
          : <p className="sm mut">Your checklist, upcoming deadlines and weekly results.</p>}
      </Card>
    </div>

    <div className="grid g2 day-checks">
      <Card title="My content and deadlines">
        <PageState loading={content.loading} error={content.error}>
          {upcoming.map(item => <div className="chk" key={item._id}>
            <div className="t">
              <button className="day-title" onClick={() => setPiece(item._id)}>{item.title || 'Empty slot'}</button>
              <div className="sub">{fmtD(item.postDate)} · {PLATFORM_LABEL[item.platform] || item.platform} · {FORMAT_LABEL[item.format] || item.format}</div>
            </div>
            <Pill c={item.overdue ? 'bad' : ['sappr','final'].includes(item.stage) ? 'warn' : ''}>{item.stageLabel}</Pill>
          </div>)}
          {!upcoming.length && <p className="mut">No content assigned to you in the next 10 days.</p>}
        </PageState>
      </Card>
      <Card title="My delegated tasks" actions={addTask && <button className="btn sm pri" onClick={addTask}>＋ Add</button>}>
        {open.length ? open.map(task => tick(task, true)) : <p className="mut">No open tasks.</p>}
      </Card>
    </div>

    {can('score') && <Card title="This week's KPIs" actions={<button className="btn sm" onClick={() => go('score', { tab:'card', period:'week', person:user._id })}>Full scorecard</button>}>
      <PageState loading={weekly.loading} error={weekly.error}>
        <Table rows={kpis} rowKey={k => k.name} empty="No KPIs assigned to your role." cols={[
          { k:'name', l:'KPI' },
          { k:'target', l:'Target', n:1, render:k => num(k.target,2) },
          { k:'actual', l:'Actual', n:1, render:k => k.actual == null ? <span className="mut">No data</span> : num(k.actual,1) },
          { k:'attainment', l:'Score', n:1, render:k => k.attainment != null && <Pill c={rating(k.attainment)[1]}>{percent(k.attainment)}</Pill> },
          { k:'action', l:'', render:k => canLog && k.key === 'manual' && <button className="btn sm" onClick={() => setLog(k)}>＋ Log</button> },
        ]} />
      </PageState>
    </Card>}
    {piece && <ContentItemDrawer id={piece} onClose={() => setPiece(null)} onChanged={content.reload} />}
    {log && <FormModal title={'Log a value · ' + log.name} initial={{ date:day.date }} onClose={() => setLog(null)}
      fields={[{ k:'date', l:'Date', t:'date', required:true }, { k:'value', l:'Value', t:'number', required:true }, { k:'note', l:'Note', t:'area' }]}
      onSubmit={async values => {
        await api.post('/work/scorecards/manual', { ...values, userId:user._id, kpi:log.name })
        await weekly.reload()
        toast('KPI saved')
      }} />}
  </>
}
