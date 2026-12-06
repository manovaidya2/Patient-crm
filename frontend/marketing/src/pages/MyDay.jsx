import { useState } from 'react'
import { api } from '../api/client.js'
import { useQueuedChecks } from '../api/checkSaves.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Bar, Card, fmtD, FormModal, go, Modal, PageState, Pill, ROLE_LABEL, Table, toast, useApi, usePendingRows } from '../components/ui.jsx'

const FREQ = { d: 'Daily', w: 'This week', m: 'This month' }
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
  const { data, loading, error, updateData } = useApi(MY_DAY)
  const { pending, save } = usePendingRows()
  const queued = useQueuedChecks(MY_DAY)
  const [proof, setProof] = useState(null)
  const [eod, setEod] = useState(null)
  const [assign, setAssign] = useState(false)
  const boss = ['owner', 'head'].includes(user.role)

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

  return (
    <PageState loading={loading} error={error}>
      {data && (
        <>
          <div className="grid g4">
            {['d', 'w', 'm'].map((f) => {
              const total = data.progress[f].total
              const done = data.tasks.filter((t) => t.frequency === f && isDone(t)).length
              return (
                <div key={f} className="card kpi">
                  <div className="l">{FREQ[f]} checklist</div>
                  <div className="v">{done}/{total}</div>
                  <Bar p={total ? (done / total) * 100 : 0} />
                </div>
              )
            })}
            <div className="card kpi" style={{ cursor: 'pointer' }} onClick={() => go(session.landing)}>
              <div className="l">My queue</div>
              <div className="v">{data.queue.count}</div>
              <div className="s">{data.queue.overdue ? <Pill c="bad">{data.queue.overdue} overdue</Pill> : <Pill c="good">Nothing overdue</Pill>}</div>
            </div>
          </div>
          <div className="grid g21">
            <div className="stack">
              {['d', 'w', 'm'].map((f) => {
                const list = data.tasks.filter((t) => t.frequency === f)
                if (!list.length) return null
                const groups = [...new Set(list.map((t) => t.group))]
                return (
                  <Card key={f} title={FREQ[f]} sub={f === 'w' ? 'Resets every Monday' : f === 'm' ? 'Resets on the 1st' : 'Resets every day'}>
                    {groups.map((g) => (
                      <div key={g} style={{ marginBottom: 8 }}>
                        <div className="sub" style={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', margin: '6px 0' }}>{g}</div>
                        {list.filter((t) => t.group === g).map((t) => (
                          <label key={t._id} className={`chk ${isDone(t) ? 'done' : ''}`} aria-busy={isSaving(t._id)}>
                            <input type="checkbox" checked={isDone(t)} onChange={(e) => toggle(t, e.target.checked)} disabled={!edit || t.auto || pending.has(t._id)} />
                            <div className="t">{t.text} {isSaving(t._id) ? <Pill>Saving…</Pill> : proofPill(t)}</div>
                          </label>
                        ))}
                      </div>
                    ))}
                  </Card>
                )
              })}
              {!data.tasks.length && <Card><div className="empty">No checklist tasks for your role yet.</div></Card>}
            </div>
            <div className="stack">
              <Card title="My tasks" sub="Delegated by the Head or Owner" actions={boss && edit && <button className="btn sm pri" onClick={() => setAssign(true)}>Add a task</button>}>
                {!data.delegated.length && <div className="empty">No delegated tasks.</div>}
                {data.delegated.map((t) => (
                  <label key={t._id} className={`chk ${isDone(t) ? 'done' : ''}`} aria-busy={isSaving(t._id)}>
                    <input type="checkbox" checked={isDone(t)} disabled={!edit} onChange={(e) => setDelegated(t, e.target.checked)} />
                    <div className="t">{t.text} <span className="sub">due {fmtD(t.dueDate)}</span> {t.priority === 'high' && <Pill c="bad">High</Pill>} {!isDone(t) && t.dueDate < data.date && <Pill c="bad">Overdue</Pill>} {isSaving(t._id) && <Pill>Saving…</Pill>}</div>
                  </label>
                ))}
              </Card>
              {data.eodRequired && (
                <Card title="End-of-day report" sub={`Due by ${data.eodDue}`} actions={edit && <button className="btn sm pri" onClick={() => setEod(data.eod || {})}>{data.eod ? 'Edit' : 'Write report'}</button>}>
                  {data.eod ? (
                    <div className="stack sm">
                      <Pill c={data.eod.late ? 'warn' : 'good'}>{data.eod.late ? 'Submitted late' : 'Submitted'}</Pill>
                      <div><b>Done:</b> {data.eod.done}</div>
                      {data.eod.blockers && <div><b>Blocking:</b> {data.eod.blockers}</div>}
                      <div><b>Tomorrow:</b> {data.eod.plan}</div>
                    </div>
                  ) : <div className="sev warn"><div><b>Not submitted yet</b>Three fields: what you finished, anything blocking, plan for tomorrow.</div></div>}
                </Card>
              )}
              <Card title="Top of my queue" actions={<button className="btn sm" onClick={() => go(session.landing)}>Open desk</button>}>
                <Table rows={data.queue.top} empty="Queue is empty." onRow={(r) => go('cprod', { item: r._id })} cols={[{ k: 'title', l: 'Piece', render: (r) => <>{r.lane === 'fast' && '⚡ '}{r.title || '(no topic yet)'}</> }, { k: 'stageLabel', l: 'Step' }, { k: 'deadline', l: 'Due', render: (r) => <span style={{ color: r.overdue ? 'var(--bad)' : undefined }}>{fmtD(r.deadline)}</span> }]} />
              </Card>
            </div>
          </div>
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
              toast('Task added')
            }}
              fields={[{ k: 'text', l: 'Task', t: 'area' }, { k: 'ownerRole', l: 'Owner role', t: 'sel', o: Object.entries(ROLE_LABEL) }, { k: 'dueDate', l: 'Due date', t: 'date' }, { k: 'priority', l: 'Priority', t: 'sel', req: 1, o: [['normal', 'Normal'], ['high', 'High']] }]} />
          )}
        </>
      )}
    </PageState>
  )
}
