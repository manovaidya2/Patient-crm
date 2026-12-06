import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { Pill, PLATFORM_LABEL } from '../components/ui.jsx'

const STEPS = [['topic', 'Topic'], ['kw', 'Keywords'], ['script', 'Script'], ['shoot', 'Shoot'], ['make', 'Make video'], ['design', 'Design'], ['edit', 'Edit'], ['sched', 'Schedule'], ['posted', 'Posted']]

export default function Playbook() {
  const { can, user } = useAuth()
  return (
    <>
      <p className="sub" style={{ marginBottom: 10 }}>Required rules block a step from being completed. Anyone with edit can add optional rules; a new required rule waits for the Head's approval.</p>
      <CrudList title="Platform playbook rules" path="/work/playbook" canEdit={can('pplay', 'e') || can('pplay', 'a')} canDelete={['head', 'owner'].includes(user.role)}
        defaults={{ platform: 'all', step: 'script', required: false, active: true }}
        cols={[{ k: 'platform', l: 'Platform', render: (r) => (r.platform === 'all' ? 'All' : PLATFORM_LABEL[r.platform]) }, { k: 'step', l: 'Step' }, { k: 'text', l: 'Rule' }, { k: 'required', l: 'Required', render: (r) => (r.required ? <Pill c="warn">Required</Pill> : 'Optional') }, { k: 'status', l: 'Status', render: (r) => <Pill c={r.status === 'approved' ? 'good' : r.status === 'pending' ? 'warn' : 'bad'}>{r.status}</Pill> }, { k: 'active', l: 'Active', render: (r) => (r.active ? 'Yes' : 'No') }]}
        fields={[{ k: 'platform', l: 'Platform', t: 'sel', req: 1, o: [['all', 'All platforms'], ...Object.entries(PLATFORM_LABEL).slice(0, 6)] }, { k: 'step', l: 'Step', t: 'sel', req: 1, o: STEPS }, { k: 'text', l: 'Rule', t: 'area' }, { k: 'required', l: 'Required', t: 'check' }, { k: 'active', l: 'Active', t: 'check' }, ...(['head', 'owner'].includes(user.role) ? [{ k: 'status', l: 'Status', t: 'sel', req: 1, o: ['approved', 'pending', 'rejected'] }] : [])]} />
      <div style={{ height: 14 }} />
      <CrudList title="Research & updates log" sub="Weekly by Writer, SEO, Social, Performance and Video" path="/work/library/research" canEdit={can('pplay', 'e')}
        cols={[{ k: 'createdAt', l: 'Date', render: (r) => String(r.createdAt).slice(0, 10) }, { k: 'type', l: 'Type' }, { k: 'platform', l: 'Platform' }, { k: 'text', l: 'Finding' }, { k: 'why', l: 'How we can use it' }, { k: 'by', l: 'By', render: (r) => r.createdBy?.name }]}
        fields={[{ k: 'type', l: 'Type', t: 'sel', o: ['platform change', 'trend', 'competitor', 'audience', 'keyword', 'editing style', 'thumbnail', 'hook'] }, { k: 'platform', l: 'Platform' }, { k: 'text', l: 'Finding', t: 'area' }, { k: 'link', l: 'Link', t: 'url' }, { k: 'why', l: 'How we can use it', t: 'area' }, { k: 'action', l: 'Action' }]} />
    </>
  )
}
