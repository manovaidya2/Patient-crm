import { useState } from 'react'
import { Card, fmtDT, PageState, ROLE_LABEL, Table, useApi } from '../components/ui.jsx'

export default function Activity() {
  const [entity, setEntity] = useState('')
  const [role,setRole]=useState('')
  const [search,setSearch]=useState('')
  const [action,setAction]=useState('')
  const { data, loading, error } = useApi('/admin/audit?'+new URLSearchParams({limit:300,role,entity,action}))
  const [open, setOpen] = useState(null)
  return (
    <div className="stack"><div className="grid g2">
    <Card title="Contribution, last 7 days"><Table rows={data?.contribution} rowKey={(_,i)=>i} cols={[{l:'Person',render:r=>r._id.name||ROLE_LABEL[r._id.role]||'System'},{l:'Actions',k:'count',n:1},{l:'Last active',render:r=>fmtDT(r.last)}]}/></Card>
    <Card title="Filter"><div className="fgrid">
      <select value={role} aria-label="Role" onChange={e=>setRole(e.target.value)}><option value="">All roles</option>{Object.entries(ROLE_LABEL).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select>
      <input placeholder="Action" value={action} onChange={e=>setAction(e.target.value)}/>
      <input placeholder="Filter by entity, e.g. content_step" value={entity} onChange={(e) => setEntity(e.target.value.trim())} />
      <input type="search" placeholder="Search person or detail" value={search} onChange={e=>setSearch(e.target.value)}/>
      <button className="btn sm" onClick={()=>{setSearch('');setRole('');setEntity('');setAction('')}}>Clear filters</button>
    </div></Card></div>
    <Card title="Activity log" sub="Immutable: create, edit, approve, delete, corrections, access changes, AI calls.">
      <PageState loading={loading} error={error}>
        <Table rows={data?.items.filter(r=>[r.userName,r.entity,r.label,r.action].join(' ').toLowerCase().includes(search.toLowerCase()))} onRow={(r) => setOpen(open === r._id ? null : r._id)} cols={[
          { k: 'at', l: 'When', render: (r) => fmtDT(r.at) }, { k: 'userName', l: 'Who', render: (r) => `${r.userName} · ${ROLE_LABEL[r.role] || r.role}` }, { k: 'action', l: 'Action' }, { k: 'entity', l: 'Record' },
          { k: 'label', l: 'Detail', render: (r) => (open === r._id ? <pre className="md">{JSON.stringify({ before: r.before, after: r.after }, null, 1).slice(0, 4000)}</pre> : r.label) },
        ]} />
      </PageState>
    </Card></div>
  )
}
