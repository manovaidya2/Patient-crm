import { useState } from 'react'
import './DailyWork.css'
import { api } from '../api/client.js'
import { useQueuedChecks } from '../api/checkSaves.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Bar, Card, fmtD, FormModal, go, Modal, PageState, Pill, ROLE_LABEL, Table, toast, useApi, usePendingRows } from '../components/ui.jsx'

const FREQ = { d: 'Today', w: 'This week', m: 'This month' }
const PROOF_HINT = { number: 'Enter a number above zero', link: 'Paste a full link starting with http', note: 'Write at least 20 characters', keywords: 'List at least 3 items, separated by commas' }
const MY_DAY = '/tasks/myday'

function ProofModal({ task, onClose, onSubmit, busy }) {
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

export default function MyDay() {
  const { user, session, can } = useAuth()
  const edit = can('myday', 'e')
  const { data, loading, error, updateData, reload } = useApi(MY_DAY)
  const { pending, save } = usePendingRows()
  const queued = useQueuedChecks(MY_DAY)
  const [proof, setProof] = useState(null)
  const [eod, setEod] = useState(null)
  const [assign, setAssign] = useState(false)
  const boss = ['owner', 'head'].includes(user.role)

  const manage = edit && can('platforms', 'e')
  const [performance, setPerformance] = useState(false)
  const [template, setTemplate] = useState(null)
  const team = useApi(boss ? '/tasks/myday/team' : null)
  const reports = useApi(boss && data ? '/tasks/eod?date=' + data.date : null)
  const assigned = useApi(boss ? '/tasks/assigned' : null)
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
    if (boss) assigned.updateData(previous => ({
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
    if (t.auto) return toast('This task ticks itself when the system sees the work done.')
    if (t.proof === 'tick') return queued.save(t, done, (checked) => persistCheck(t, checked))
    if (done) return setProof(t)
    return act(() => saveProof(t, false))
  }

  const daily = data?.tasks.filter(t => t.frequency === 'd') || []
  const delegated = boss && assigned.data && data ? assigned.data.items.filter(t => !t.done || t._id && (data.delegated.some(d => d._id === t._id) || (t.doneAt && new Date(new Date(t.doneAt).getTime() + 330 * 60000).toISOString().slice(0,10) === data.date))) : data?.delegated || []
  const due = daily.filter(t => !isDone(t)).length + (data?.delegated.filter(t => !isDone(t) && t.dueDate === data.date).length || 0)
  const late = (data?.queue.overdue || 0) + (data?.delegated.filter(t => !isDone(t) && t.dueDate < data.date).length || 0)
  return (
    <PageState loading={loading} error={error}>
      {data && (
        <div className="dw">
          <Card title="Performance OS: today" sub="Tasks and the daily report from your role charter" className="dw-gap"
            actions={<button className="btn sm pri" onClick={() => setPerformance(true)}>Open Performance OS</button>}>
            <div className={'sev ' + (late ? 'bad' : 'good')}><div><b>{ROLE_LABEL[user.role]}</b>
              <span className="sm">{due} tasks due today · {late} late · {data.eod ? 'daily report submitted' : data.eodRequired ? 'daily report not yet submitted' : 'daily report not required'}</span>
            </div></div>
          </Card>
          {data.queue.count > 0 && <Card title="Top of my queue" className="dw-gap" actions={<button className="btn sm" onClick={() => go(can('rdesk') ? 'rdesk' : session.landing)}>Open desk ({data.queue.count})</button>}>
            <Table rows={data.queue.top} onRow={can('cprod') ? r => go('cprod', { item: r._id }) : undefined} cols={[
              { k: 'title', l: 'Piece', render: r => (r.lane === 'fast' ? '⚡ ' : '') + (r.title || '(no topic yet)') },
              { k: 'stageLabel', l: 'Step' }, { k: 'deadline', l: 'Due', render: r => <Pill c={r.overdue ? 'bad' : ''}>{fmtD(r.deadline)}</Pill> },
            ]} />
          </Card>}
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
              {delegated.map(t => <label key={t._id} className={'chk' + (isDone(t) ? ' done' : '')} aria-busy={isSaving(t._id)}>
                <input type="checkbox" checked={isDone(t)} disabled={!edit} onChange={e => setDelegated(t, e.target.checked)} />
                <div className="t">{t.text} <span className="sub">{boss && (t.ownerUser?.name || ROLE_LABEL[t.ownerRole])} · due {fmtD(t.dueDate)}</span> {t.priority === 'high' && <Pill c="bad">High</Pill>} {!isDone(t) && t.dueDate < data.date && <Pill c="bad">Overdue</Pill>} {isSaving(t._id) && <Pill>Saving…</Pill>}</div>
              </label>)}
            </Card>
            <Card title="End-of-day report" sub={data.eodRequired ? 'Due by ' + data.eodDue : undefined}
              actions={data.eodRequired && edit && <button className="btn sm pri" onClick={() => setEod(data.eod || {})}>{data.eod ? 'Edit' : 'Write report'}</button>}>
              {data.eod && <div className="stack sm">
                <Pill c={data.eod.late ? 'warn' : 'good'}>{data.eod.late ? 'Submitted late' : 'Submitted'}</Pill>
                <div><b>Done</b> · {data.eod.done}</div>
                {data.eod.blockers && <div><b>Blocking</b> · {data.eod.blockers}</div>}
                <div><b>Tomorrow</b> · {data.eod.plan}</div>
              </div>}
              {data.eodRequired && !data.eod && <p className="mut">Write what you finished, any blockers and your plan for tomorrow.</p>}
              {!data.eodRequired && !boss && <p className="mut">No report is required for your role.</p>}
              {boss && <PageState loading={reports.loading} error={reports.error}>
                {!reports.data?.items.length && <p className="mut">No reports yet. Each person submits one short report before leaving.</p>}
                {reports.data?.items.filter(r => r.user?._id !== user._id).map(r => <details className="dw-entry" key={r._id}><summary>{r.user?.name || ROLE_LABEL[r.role]} · {r.late ? 'Submitted late' : 'Submitted'}</summary>
                  <p>{r.done}</p>{r.blockers && <p>Blocking · {r.blockers}</p>}<p>Tomorrow · {r.plan}</p></details>)}
              </PageState>}
            </Card>
          </div>
          {boss && <Card title="Team completion today">
            <PageState loading={team.loading} error={team.error}>
              <div className="grid g3">{team.data?.items.map(r => {
                const own = r._id === user._id
                const n = own ? daily.length : r.total
                const done = own ? daily.filter(isDone).length : r.done
                return <div key={r._id}><div className="row dw-between sm"><b>{r.name}</b><span>{done}/{n}</span></div><Bar p={n ? 100 * done / n : 0} /><span className="sub">{ROLE_LABEL[r.role]}</span></div>
              })}</div>
            </PageState>
          </Card>}
          {performance && <Modal title="Performance OS: today" onClose={() => setPerformance(false)}>
            <div className="stack">{Object.entries(FREQ).map(([k,l]) => {
              const rows = data.tasks.filter(t => t.frequency === k)
              return <div key={k}><b>{l}</b> · {rows.filter(isDone).length}/{rows.length} complete</div>
            })}
            <p>{data.queue.count} open production steps · {data.queue.overdue} overdue</p>
            <div className="row">
              {can('score') && <button className="btn sm pri" onClick={() => go('score')}>Scorecards</button>}
              {can('rdesk') && <button className="btn sm" onClick={() => go('rdesk')}>My Desk</button>}
              {edit && data.eodRequired && <button className="btn sm" onClick={() => { setPerformance(false); setEod(data.eod || {}) }}>Daily report</button>}
            </div></div>
          </Modal>}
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
              toast('Report submitted')
            }}
              fields={[{ k: 'done', l: 'What was finished', t: 'area' }, { k: 'blockers', l: 'Anything blocking', t: 'area' }, { k: 'plan', l: 'Plan for tomorrow', t: 'area' }]} />
          )}
          {assign && edit && (
            <FormModal title="Add a task" initial={{ priority: 'normal', dueDate: data.date }} onClose={() => setAssign(false)} onSubmit={async (v) => {
              const { item } = await api.post('/tasks/assigned', v)
              if (item.ownerUser === user._id || (!item.ownerUser && item.ownerRole === user.role)) {
                updateData((current) => ({
                  ...current,
                  delegated: [...current.delegated, item].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
                }))
              }
              await assigned.reload()
              toast('Task added')
            }}
              fields={[{ k: 'text', l: 'Task', t: 'area' }, { k: 'ownerRole', l: 'Owner role', t: 'sel', o: Object.entries(ROLE_LABEL) }, { k: 'dueDate', l: 'Due date', t: 'date' }, { k: 'priority', l: 'Priority', t: 'sel', req: 1, o: [['normal', 'Normal'], ['high', 'High']] }]} />
          )}
        </div>
      )}
    </PageState>
  )
}
