import { useState } from 'react'
import { api } from '../api/client.js'
import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Card, PageState, Pill, ROLE_LABEL, Tabs, useApi, usePendingRows, useRoute } from '../components/ui.jsx'

const PAGE_NAME = { owner: 'Owner Dashboard', rdesk: 'My Desk', home: 'My Dashboard', myday: 'My Day', perfos: 'Performance OS', score: 'Scorecards', insights: 'Insights & Outcomes', reports: 'Reports', track: 'Tracking & Lead Quality', engine: 'Lead Engine', ads: 'Paid Ads Hub', aplan: 'Ad Creative Sprint', adeng: 'Ad Engine', budget: 'Budget & ROI', bridge: 'Sales Bridge', smx: 'Lead Journey & ROI', content: 'Content Studio', wdesk: "Writer's Desk", cauto: 'Content Autopilot', cstrat: 'Content Strategy', social: 'Social Growth', orm: 'Reputation (ORM)', pr: 'PR Management', growth: 'Growth Loops', cplan: 'Content Plan (next month)', cprod: 'Content Production', pplay: 'Platform Playbook', platforms: 'Platforms Hub', orgeng: 'Organic Growth Engine', seo: 'SEO Command', seoap: 'SEO Autopilot', strategy: 'Strategy & Audiences', intel: 'Competitors & Market', lab: 'Ideas & Experiments', trust: 'Trust & Testimonials', partners: 'Partners, Events', approve: 'Approvals', verify: 'Task Verification', team:'Team & KPIs', training:'Training & Feedback',sops:'SOPs & Checklists',assets:'Assets, Tools & Learning',scale:'Scale & Branches',connect:'Integrations & Agents',tech:'IT & Development', activity: 'Activity Log', access: 'Roles & Access', settings: 'Settings' }
const LV = { n: 'None', v: 'View', e: 'Edit', a: 'Approve' }

function Matrix({onSaved}) {
  const { can, user, notifyAccessChanged } = useAuth()
  const { data, loading, error, updateData } = useApi('/admin/access')
  const [drafts, setDrafts] = useState({})
  const { pending, save } = usePendingRows()
  const matrix = data?.matrix
  const edit = user.role === 'owner' && can('access', 'e')
  const stage = (role, page, value) => setDrafts((current) => {
    const next = { ...current[role] }
    if (value === matrix[role][page]) delete next[page]
    else next[page] = value
    return { ...current, [role]: next }
  })
  const saveRole = (role) => save(role, true, async () => {
    const result = await act(() => api.put(`/admin/access/${role}`, { pages: drafts[role] }), `Access saved for ${ROLE_LABEL[role]}`)
    if (!result) return
    onSaved()
    updateData((current) => ({ ...current, matrix: { ...current.matrix, [role]: result.pages } }))
    setDrafts((current) => ({ ...current, [role]: {} }))
    await notifyAccessChanged()
  })
  return (
    <PageState loading={loading} error={error}>
      {matrix && (
        <Card title="Access matrix" sub="Choose permissions per page and save each role. None hides the page, View opens it, Edit allows changes, and Approve enables supported approval actions.">
          <div className="tw">
            <table className="tbl">
              <thead><tr><th>Page</th>{Object.keys(matrix).map((r) => <th key={r}>{ROLE_LABEL[r]}</th>)}</tr></thead>
              <tbody>
                {data.pages.map((p) => (
                  <tr key={p}><td>{PAGE_NAME[p] || p}</td>{Object.keys(matrix).map((r) => (
                    <td key={r}>
                      {edit ? <select aria-label={`${ROLE_LABEL[r]} — ${PAGE_NAME[p] || p}`}
                        disabled={pending.has(r)} value={drafts[r]?.[p] ?? matrix[r][p]} onChange={(e) => stage(r, p, e.target.value)}>
                        {data.levels.filter((l) => r !== 'owner' || p !== 'access' || l === 'e' || l === 'a').map((l) => <option key={l} value={l}>{LV[l]}</option>)}
                      </select> : <Pill c={matrix[r][p] === 'n' ? '' : 'info'}>{LV[matrix[r][p]]}</Pill>}
                    </td>
                  ))}</tr>
                ))}
                {edit && <tr><td /> {Object.keys(matrix).map((r) => <td key={r}><button className="btn sm pri" aria-label={`Save ${ROLE_LABEL[r]} access`} disabled={pending.has(r) || !Object.keys(drafts[r] || {}).length} onClick={() => saveRole(r)}>{pending.has(r) ? 'Saving…' : 'Save'}</button></td>)}</tr>}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </PageState>
  )
}

export default function RolesAccess() {
  const { can, user, notifyAccessChanged } = useAuth()
  const { params } = useRoute()
  const [tab, setTab] = useState(params.create==='login'?'users':'matrix')
  const roles=useApi('/admin/access')
  const openAdd = params.create === 'login'
  return (
    <>
      <Tabs value={tab} onChange={setTab} tabs={[['matrix', 'Access matrix'],['users', 'Team']]} />
      {tab === 'users' && (
        <CrudList key={String(openAdd)} title="Users" sub="The Marketing Owner creates team logins and assigns roles." path="/admin/users" canEdit={user.role === 'owner' && can('access', 'e')} canDelete={false} defaults={{ role: 'social', isActive: true }} addLabel="Create role login" openAdd={openAdd} onSaved={notifyAccessChanged}
          cols={[{ k: 'name', l: 'Name' }, { k: 'email', l: 'Email' }, { k: 'role', l: 'Role', render: (r) => ROLE_LABEL[r.role] }, { k: 'title', l: 'Title' }, { k: 'isActive', l: 'Status', render: (r) => (r.isActive ? <Pill c="good">Active</Pill> : <Pill>Inactive</Pill>) }]}
          toForm={(r) => ({ ...r, password: '' })} fromForm={(v) => { const b = { name: v.name, email: v.email, role: v.role, title: v.title, isActive: v.isActive !== false }; if (v.password) b.password = v.password; return b }}
          fields={(user) => [
            { k: 'name', l: 'Name', required: true },
            { k: 'email', l: 'Email', t: 'email', required: true },
            { k: 'role', l: 'Role', t: 'sel', req: true, o: Object.entries(ROLE_LABEL) },
            { k: 'title', l: 'Job title' },
            { k: 'password', l: user._id ? 'New password (optional)' : 'Password (minimum 8 characters)', t: 'password', required: !user._id, minLength: 8, autoComplete: 'new-password' },
            { k: 'isActive', l: 'Active', t: 'check' },
          ]} />
      )}
      {tab === 'matrix' && <><Matrix onSaved={roles.reload}/><Card title="What each role sees first"><div className="grid g3">{Object.entries(roles.data?.landing||{}).map(([role,page])=><div key={role} className="note"><b>{ROLE_LABEL[role]}</b><div>{PAGE_NAME[page]||page||'No pages assigned'}</div></div>)}</div></Card></>}
    </>
  )
}
