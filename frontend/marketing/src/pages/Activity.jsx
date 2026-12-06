import { useState } from 'react'
import { Card, fmtDT, PageState, ROLE_LABEL, Table, useApi } from '../components/ui.jsx'

export default function Activity() {
  const [entity, setEntity] = useState('')
  const { data, loading, error } = useApi(`/admin/audit?limit=300${entity ? `&entity=${entity}` : ''}`)
  const [open, setOpen] = useState(null)
  return (
    <Card title="Activity log" sub="Immutable: create, edit, approve, delete, corrections, access changes, AI calls." actions={<input placeholder="Filter by entity, e.g. content_step" value={entity} onChange={(e) => setEntity(e.target.value.trim())} />}>
      <PageState loading={loading} error={error}>
        <Table rows={data?.items} onRow={(r) => setOpen(open === r._id ? null : r._id)} cols={[
          { k: 'at', l: 'When', render: (r) => fmtDT(r.at) }, { k: 'userName', l: 'Who', render: (r) => `${r.userName} · ${ROLE_LABEL[r.role] || r.role}` }, { k: 'action', l: 'Action' }, { k: 'entity', l: 'Record' },
          { k: 'label', l: 'Detail', render: (r) => (open === r._id ? <pre className="md">{JSON.stringify({ before: r.before, after: r.after }, null, 1).slice(0, 4000)}</pre> : r.label) },
        ]} />
      </PageState>
    </Card>
  )
}
