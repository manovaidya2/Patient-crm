import { useState } from 'react'
import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { Pill, PLATFORM_LABEL, ROLE_LABEL, Tabs, useRoute } from '../components/ui.jsx'

const FREQ = { d: 'Daily', w: 'Weekly', m: 'Monthly' }
const PROOF = [['tick', 'Tick only'], ['number', 'Number'], ['link', 'Link'], ['note', 'Short note'], ['keywords', 'Keywords or list']]

export default function PlatformsHub() {
  const { user, can } = useAuth()
  const boss = ['owner', 'head'].includes(user.role)
  const { params } = useRoute()
  const [tab, setTab] = useState(Object.hasOwn(PLATFORM_LABEL, params.platform) ? params.platform : 'ig')
  const platform = tab === 'recurring' ? null : tab
  return (
    <>
      <p className="sub" style={{ marginBottom: 10 }}>Standing platform tasks appear in the assigned role’s My Day. With edit access, team members can manage templates for their own role.</p>
      <Tabs value={tab} onChange={setTab} tabs={[...Object.entries(PLATFORM_LABEL), ['recurring', 'Recurring role tasks']]} />
      <CrudList key={tab} title={platform ? `${PLATFORM_LABEL[platform]} checklist` : 'Recurring role tasks'} path={platform ? `/tasks/templates?platform=${platform}` : '/tasks/templates?source=recurring'} canEdit={can('platforms', 'e')}
        defaults={{ frequency: 'd', proof: 'tick', ownerRole: user.role === 'owner' ? 'head' : user.role, source: platform ? 'platform' : 'recurring', platform: platform || undefined, group: platform ? PLATFORM_LABEL[platform] : 'Recurring task', active: true }}
        filterRows={(rows) => rows.filter((r) => r.active)}
        cols={[{ k: 'frequency', l: 'How often', render: (r) => FREQ[r.frequency] }, { k: 'text', l: 'Task' }, { k: 'ownerRole', l: 'Who', render: (r) => ROLE_LABEL[r.ownerRole] }, { k: 'group', l: 'Group' }, { k: 'proof', l: 'Proof', render: (r) => (r.autoRule ? <Pill c="info">Auto: {r.autoRule}</Pill> : PROOF.find((p) => p[0] === r.proof)?.[1]) }]}
        fields={[{ k: 'text', l: 'Task', t: 'area' }, { k: 'frequency', l: 'How often', t: 'sel', req: 1, o: Object.entries(FREQ) }, { k: 'ownerRole', l: 'Who does it', t: 'sel', req: 1, o: boss ? Object.entries(ROLE_LABEL) : [[user.role, ROLE_LABEL[user.role]]] }, { k: 'proof', l: 'Proof required when ticking', t: 'sel', req: 1, o: PROOF }, { k: 'group', l: 'Group or platform label', full: 1 }]}
        addLabel="Add task" />
    </>
  )
}
