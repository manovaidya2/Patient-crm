import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Card, fmtDT, PageState, Pill, ROLE_LABEL, Table, useApi, usePendingRows } from '../components/ui.jsx'

export default function Verification() {
  const { can } = useAuth()
  const { data, loading, error, updateData } = useApi('/tasks/verify')
  const [note, setNote] = useState({})
  const { pending, save } = usePendingRows()
  const decide = (c, pass) => save(c._id, pass, async () => {
    const result = await act(() => api.post(`/tasks/verify/${c._id}`, { pass, note: note[c._id] }), pass ? 'Passed' : 'Failed: the task is unticked')
    if (result) updateData((current) => ({ ...current, pending: current.pending.filter((row) => row._id !== c._id) }))
  })
  return (
    <PageState loading={loading} error={error}>
      <Card title="Task verification queue" sub="A random share of ticks (Settings → verification %) and every burst of quick ticks come here. A failed check un-ticks the task, lowers the score and is logged.">
        <Table rows={data?.pending} cols={[
          { k: 'u', l: 'Person', render: (r) => `${r.user?.name} · ${ROLE_LABEL[r.user?.role]}` },
          { k: 't', l: 'Task', render: (r) => r.template?.text },
          { k: 'p', l: 'Proof', render: (r) => (r.proofValue?.startsWith('http') ? <a href={r.proofValue} target="_blank" rel="noreferrer">{r.proofValue}</a> : r.proofValue || <i className="mut">tick only</i>) },
          { k: 'why', l: 'Why', render: (r) => <Pill c="warn">{r.verifyReason}</Pill> },
          { k: 'at', l: 'Ticked', render: (r) => fmtDT(r.doneAt) },
          { k: 'x', l: '', render: (r) => {
            if (!can('verify', 'a')) return null
            const saving = pending.has(r._id)
            return <div className="row" aria-busy={saving}>
              <input placeholder="What did not match?" value={note[r._id] || ''} disabled={saving} onChange={(e) => setNote((n) => ({ ...n, [r._id]: e.target.value }))} />
              <button className="btn sm pri" disabled={saving} onClick={() => decide(r, true)}>Pass</button>
              <button className="btn sm" disabled={saving} style={{ color: 'var(--bad)' }} onClick={() => decide(r, false)}>Fail</button>
              {saving && <Pill>Saving…</Pill>}
            </div>
          } },
        ]} empty="Nothing to verify." />
      </Card>
    </PageState>
  )
}
