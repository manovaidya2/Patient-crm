import { useState } from 'react'
import './DailyWork.css'
import MyDashboard from './MyDashboard.jsx'
import DayQueue from './DayQueue.jsx'
import { api } from '../api/client.js'
import { useQueuedChecks } from '../api/checkSaves.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, addDays, Bar, Card, fmtD, FormModal, go, Modal, PageState, Pill, ROLE_LABEL, Ring, toast, useApi, usePendingRows } from '../components/ui.jsx'

const FREQ = { d: 'Today', w: 'This week', m: 'This month' }
const PROOF_HINT = { number: 'Enter a number above zero', link: 'Paste a full link starting with http', note: 'Write at least 20 characters', keywords: 'List at least 3 items, separated by commas' }
const MY_DAY = '/tasks/myday'

export function ProofModal({ task, onClose, onSubmit, busy }) {
  const [v, setV] = useState('')
  const [err, setErr] = useState('')
  const submit = async (e) => {
    e.preventDefault()
    setErr('')
    try {
      await onSubmit(v)
      onClose()
    } catch (ex) {
      setErr(ex.message)
    }
  }
  return (
    <Modal title="Attach proof" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p>{task.text}</p>
        <label className="sm">
          {PROOF_HINT[task.proof]}
          {task.proof === 'note' || task.proof === 'keywords' ? <textarea value={v} onChange={(e) => setV(e.target.value)} autoFocus /> : <input style={{ width: '100%' }} value={v} onChange={(e) => setV(e.target.value)} autoFocus />}
        </label>
        {err && <div className="err">{err}</div>}
        <div className="row end"><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button><button className="btn pri" disabled={busy}>{busy ? 'Saving…' : 'Tick with proof'}</button></div>
      </form>
    </Modal>
  )
}

const proofPill = (t) => {
  if (t.auto) return <Pill c="info">Checked by system</Pill>
  const c = t.check
  if (!c) return t.proof !== 'tick' ? <Pill>Needs {t.proof}</Pill> : null
  if (c.verification === 'pass') return <Pill c="good">Verified</Pill>
  if (c.verification === 'fail') return <Pill c="bad">Failed check</Pill>
  if (c.verification === 'pending') return <Pill c="warn">Spot check pending</Pill>
  return c.proofValue ? <Pill c="info">Proof saved</Pill> : null
}

export default function MyDay({ dashboard = false }) {
  const { user, can } = useAuth()
  const edit = can('myday', 'e') && (!dashboard || can('home', 'e'))
  const weekly = useApi(dashboard && can('score') ? '/work/scorecards/view?tab=card&period=week&person=' + user._id : null)
  const { data, loading, error, updateData, reload } = useApi(MY_DAY)
  const { pending, save } = usePendingRows()
  const queued = useQueuedChecks(MY_DAY)
  const [proof, setProof] = useState(null)
  const [eod, setEod] = useState(null)
  const [assign, setAssign] = useState(false)
  const boss = ['owner', 'head'].includes(user.role)

  const manage = edit && can('platforms', 'e')
  const [template, setTemplate] = useState(null)
  const team = useApi(!dashboard && boss ? '/tasks/myday/team' : null)
  const reports = useApi(dashboard ? null : '/tasks/eod?recent=true')
  const performance = useApi(!dashboard && can('perfos') && user.role !== 'owner' ? '/performance?self=true' : null)
  const index = performance.data?.people[0]?.metrics.index
  const assigned = useApi(!dashboard && boss ? '/tasks/assigned' : null)
  const refreshTasks = () => Promise.all([reload(), team.reload()])
  const removeTemplate = t => {
    if (!window.confirm('Remove this recurring task from future checklists?')) return
    return act(async () => {
      await api.del('/tasks/templates/' + t._id)
      await refreshTasks()
    }, 'Task removed')
  }
  const templateFields = [
    { k: 'text', l: 'Task', t: 'area' },
    { k: 'frequency', l: 'How often', t: 'sel', req: true, o: [['d','Daily'],['w','Weekly'],['m','Monthly']] },
    { k: 'ownerRole', l: 'Role', t: 'sel', req: true, o: Object.entries(ROLE_LABEL).filter(([key]) => boss || user.role === key) },
    { k: 'group', l: 'Group' },
    { k: 'proof', l: 'Proof', t: 'sel', req: true, o: [['tick','Tick only'],['number','Number'],['link','Link'],['note','Short note'],['keywords','Keywords or list']] },
  ]

  const persistCheck = async (task, done, value) => {
    const path = `/tasks/check/${task._id}`
    let check = null
    if (done) check = (await api.post(path, { value })).check
    else await api.del(path)
    if (dashboard) weekly.reload()
    return (current) => ({
      ...current,
      tasks: current.tasks.map((row) => row._id === task._id ? { ...row, done, check } : row),
    })
  }

  const saveProof = (task, done, value) => save(task._id, done, async () => {
    updateData(await persistCheck(task, done, value))
  })

  const setDelegated = (task, done) => queued.save(task, done, async (checked) => {
    const { item } = await api.patch(`/tasks/assigned/${task._id}`, { done: checked })
    if (boss && !dashboard) assigned.updateData(previous => ({
      ...previous, items: previous.items.map(row => row._id === item._id ? { ...row, done: item.done, doneAt: item.doneAt } : row),
    }))
    return (current) => ({
      ...current,
      delegated: current.delegated.map((row) => row._id === item._id ? { ...item, overdue: !item.done && item.dueDate < current.date } : row),
    })
  })

  const isDone = (row) => pending.get(row._id) ?? queued.value(row)
  const isSaving = (id) => pending.has(id) || queued.saving(id)
  const toggle = (t, done) => {
    if (t.auto) return toast('This task ticks itself when the system sees the work done.', 'info')
    if (t.proof === 'tick') return queued.save(t, done, (checked) => persistCheck(t, checked))
    if (done) return setProof(t)
    return act(() => saveProof(t, false))
  }

  const daily = data?.tasks.filter(t => t.frequency === 'd') || []
  const delegated = [...(assigned.data?.items || data?.delegated || [])].sort((a,b) => Number(isDone(a)) - Number(isDone(b)) || a.dueDate.localeCompare(b.dueDate))
  const removeTask = async task => {
    if (!window.confirm('Delete this delegated task? This will also remove it from performance records.')) return
    await act(async () => {
      await api.del('/tasks/assigned/' + task._id)
      await Promise.all([assigned.reload(), reload(), performance.reload()])
    }, 'Task deleted')
  }
  const due = daily.filter(t => !isDone(t)).length + (data?.delegated.filter(t => !isDone(t) && t.dueDate === data.date).length || 0)
  const late = (data?.delegated.filter(t => !isDone(t) && t.dueDate < data.date).length || 0)
  return (
    <PageState loading={loading} error={error}>
      {data && (
        <div className="dw">
          {dashboard ? <MyDashboard day={data} weekly={weekly} edit={edit}
            isDone={isDone} isSaving={isSaving} toggle={toggle} setDelegated={setDelegated}
            addTask={boss && edit ? () => setAssign(true) : null} /> : <>
          <Card title="Performance OS: today" sub="Tasks and the daily report from your role charter" className="dw-gap"
            actions={can('perfos') && <>
              <button className="btn sm" onClick={() => go('perfos', { tab: 'feedback' })}>Feedback</button>
              <button className="btn sm" onClick={() => go('perfos', { tab: 'review' })}>Reviews</button>
              <button className="btn sm pri" onClick={() => go('perfos')}>Open Performance OS</button>
            </>}>
            <div className={'sev ' + (late ? 'bad' : due ? 'warn' : 'good')}><div><b>{user.name || ROLE_LABEL[user.role]}</b>
              <span className="sm">{due} tasks due today · {late} late · {data.eod ? 'daily report submitted' : data.eodRequired ? 'daily report not yet submitted' : 'daily report not required'}{index != null && ' · index ' + index}</span>
            </div></div>
          </Card>
          <DayQueue queue={data.queue} date={data.date} reload={reload} />
          <div className="note info dw-gap">Viewing as <b>{ROLE_LABEL[user.role]}</b>. Change accounts from the top-right menu to see another person's day. Daily tasks reset every morning, weekly tasks every Monday, monthly tasks on the 1st.</div>
          {manage && <div className="row dw-gap">
            <button className="btn sm pri" onClick={() => setTemplate({ frequency: 'd', ownerRole: user.role, group: 'Recurring task', source: 'recurring', proof: 'tick', active: true })}>＋ Add recurring task</button>
            <span className="sub">Daily, weekly or monthly tasks for {boss ? 'any role' : 'your role'}. They reset automatically and count in the scorecard.</span>
          </div>}
          <div className="grid g3 day-checks">
            {Object.entries(FREQ).map(([frequency, label]) => {
              const rows = data.tasks.filter(t => t.frequency === frequency)
              const done = rows.filter(isDone).length
              return <Card key={frequency} title={label} actions={<span className="sub">{done} of {rows.length} done</span>}>
                <Bar p={rows.length ? done / rows.length * 100 : 0} />
                {!rows.length && <p className="mut sm">No tasks scheduled.</p>}
                {rows.map(t => <div className={'chk' + (isDone(t) ? ' done' : '')} key={t._id} aria-busy={isSaving(t._id)}>
                  <input id={'tick-' + t._id} type="checkbox" checked={isDone(t)} disabled={!edit || t.auto || pending.has(t._id)} onChange={e => toggle(t, e.target.checked)} />
                  <div className="t">
                    <label htmlFor={'tick-' + t._id}>{t.text}</label>
                    <div className="sub"><i className="day-dot" /> {t.group} {isSaving(t._id) ? <Pill>Saving…</Pill> : proofPill(t)}</div>
                    {t.autoLabel && <div className="sub">{t.autoLabel}</div>}
                    {t.check?.verification === 'fail' && <div className="err">{t.check.verifyReason}</div>}
                  </div>
                  {manage && !t.auto && <>
                    <button className="day-icon" aria-label={'Edit ' + t.text} title="Edit task" onClick={() => setTemplate(t)}>
                      <svg viewBox="0 0 24 24"><path d="M4 16 16 4a3 3 0 0 1 4 4L8 20l-5 1zM14 6l4 4M12 21h9"/></svg>
                    </button>
                    <button className="day-icon" aria-label={'Remove ' + t.text} title="Remove task" onClick={() => removeTemplate(t)}>
                      <svg viewBox="0 0 24 24"><path d="M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7M14 10v7"/></svg>
                    </button>
                  </>}
                </div>)}
              </Card>
            })}
          </div>
          <div className="grid g2">
            <Card title="Delegated tasks" actions={boss && edit && <button className="btn sm pri" onClick={() => setAssign(true)}>＋ Add task</button>}>
              {!delegated.length && <p className="mut">No delegated tasks yet.{boss && ' Add one and give it an owner and a date.'}</p>}
              {delegated.map(t => <div key={t._id} className={'chk' + (isDone(t) ? ' done' : '')} aria-busy={isSaving(t._id)}>
                <input id={'assigned-' + t._id} type="checkbox" checked={isDone(t)} disabled={!edit} onChange={e => setDelegated(t, e.target.checked)} />
                <label htmlFor={'assigned-' + t._id} className="t">{t.text} <span className="sub">{t.ownerUser?.name || ROLE_LABEL[t.ownerRole] || user.name} · due {fmtD(t.dueDate)}</span> {t.priority === 'high' && <Pill c="warn">High</Pill>} {!isDone(t) && t.dueDate < data.date && <Pill c="bad">Overdue</Pill>} {isSaving(t._id) && <Pill>Saving…</Pill>}</label>
                {boss && edit && <button className="day-icon" disabled={isSaving(t._id)} aria-label={'Delete ' + t.text} onClick={() => removeTask(t)}>
                  <svg viewBox="0 0 24 24"><path d="M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7M14 10v7"/></svg>
                </button>}
              </div>)}
            </Card>
            <Card title="End-of-day report" sub={data.eodRequired ? 'Due by ' + data.eodDue : undefined}
              actions={data.eodRequired && edit && <button className="btn sm pri" onClick={() => setEod(data.eod || {})}>{data.eod ? 'Edit' : "Submit today's report"}</button>}>
              <PageState loading={reports.loading} error={reports.error}>
                {!reports.data?.items.length && <p className="mut">No reports yet. Each person submits one short report before leaving.</p>}
                {reports.data?.items.map(r => <div className="sev info dw-report" key={r._id}><div>
                  <b>{r.user?.name || ROLE_LABEL[r.role]} · {fmtD(r.date)} {r.late && <Pill c="warn">Submitted late</Pill>}</b>
                  <div className="sm"><strong>Done</strong> · {r.done}</div>
                  <div className="sm"><strong>Blockers</strong> · {r.blockers || 'None'}</div>
                  <div className="sm"><strong>Tomorrow</strong> · {r.plan}</div>
                </div></div>)}
              </PageState>
            </Card>
          </div>
          {boss && <Card title="Team completion today" actions={<span className="sub">Daily recurring tasks only</span>}>
            <PageState loading={team.loading} error={team.error}>
              <div className="grid g3">{team.data?.items.filter(r => r.role !== 'owner').map(r => {
                const own = r._id === user._id
                const n = own ? daily.length : r.total
                const done = own ? daily.filter(isDone).length : r.done
                const percent = n ? Math.round(100 * done / n) : 0
                return <div className="row" key={r._id}>
                  <Ring size={48} p={percent} col={percent >= 80 ? 'var(--good)' : percent >= 50 ? 'var(--warn)' : 'var(--bad)'} />
                  <div><b>{r.name}</b><div className="sub">{ROLE_LABEL[r.role]} · {done} of {n} daily tasks</div></div>
                </div>
              })}</div>
            </PageState>
          </Card>}
          </>}
          {template && manage && <FormModal title={template._id ? 'Edit recurring task' : 'Add recurring task'} initial={template} onClose={() => setTemplate(null)}
            fields={templateFields} onSubmit={async v => {
              if (!v.text?.trim()) throw new Error('Enter the task.')
              const body = Object.fromEntries(templateFields.map(f => [f.k, v[f.k]]))
              if (template._id) await api.patch('/tasks/templates/' + template._id, body)
              else await api.post('/tasks/templates', { ...body, source: 'recurring', active: true })
              await refreshTasks()
              toast('Task saved')
            }} />}
          {proof && edit && <ProofModal task={proof} busy={pending.has(proof._id)} onClose={() => setProof(null)} onSubmit={async (value) => {
            await saveProof(proof, true, value)
            toast('Ticked')
          }} />}
          {eod && edit && (
            <FormModal title="End-of-day report" initial={eod} onClose={() => setEod(null)} onSubmit={async (v) => {
              const { item } = await api.post('/tasks/eod', v)
              updateData((current) => ({ ...current, eod: item }))
              await Promise.all([reports.reload(), performance.reload()])
              toast('Report submitted')
            }}
              fields={[{ k: 'done', l: 'What was finished', t: 'area' }, { k: 'blockers', l: 'Anything blocking', t: 'area' }, { k: 'plan', l: 'Plan for tomorrow', t: 'area' }]} />
          )}
          {assign && edit && (
            <FormModal title="Add a task" initial={{ priority: 'normal', ownerRole: !dashboard && user.role === 'owner' ? 'head' : user.role, dueDate: addDays(data.date, 1) }} onClose={() => setAssign(false)} onSubmit={async (v) => {
              const { item } = await api.post('/tasks/assigned', v)
              if (item.ownerUser === user._id || (!item.ownerUser && item.ownerRole === user.role)) {
                updateData((current) => ({
                  ...current,
                  delegated: [...current.delegated, item].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
                }))
              }
              await Promise.all([assigned.reload(), performance.reload()])
              toast('Task added')
            }}
              fields={[{ k: 'text', l: 'Task', t: 'area' }, { k: 'ownerRole', l: 'Owner role', t: 'sel', o: Object.entries(ROLE_LABEL) }, { k: 'dueDate', l: 'Due date', t: 'date' }, { k: 'priority', l: 'Priority', t: 'sel', req: 1, o: [['normal', 'Normal'], ['high', 'High']] }]} />
          )}
        </div>
      )}
    </PageState>
  )
}
