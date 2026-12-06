import { useState } from 'react'
import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { fmtD, inr, Pill, Tabs } from '../components/ui.jsx'

const STAGES = ['found', 'contacted', 'meeting', 'agreed', 'active', 'referring']

export default function Partners() {
  const { can } = useAuth()
  const [tab, setTab] = useState('partners')
  const edit = can('partners', 'e')
  return (
    <>
      <Tabs value={tab} onChange={setTab} tabs={[['partners', 'Partners'], ['events', 'Events & seminars']]} />
      {tab === 'partners' && (
        <CrudList title="Partner pipeline" sub="Referrals are counted from CRM leads whose source names the partner." path="/work/partners" canEdit={edit} defaults={{ stage: 'found' }}
          cols={[{ k: 'name', l: 'Partner' }, { k: 'type', l: 'Type' }, { k: 'city', l: 'City' }, { k: 'stage', l: 'Stage', render: (r) => <Pill c={['active', 'referring'].includes(r.stage) ? 'good' : ''}>{r.stage}</Pill> }, { k: 'referrals', l: 'Referrals', n: 1 }, { k: 'nextStep', l: 'Next step' }, { k: 'nextDate', l: 'When', render: (r) => fmtD(r.nextDate) }]}
          fields={[{ k: 'name', l: 'Name', full: 1 }, { k: 'type', l: 'Type', t: 'sel', o: ['School', 'Therapist', 'Paediatrician', 'Parent group', 'Clinic', 'Other'] }, { k: 'city', l: 'City' }, { k: 'stage', l: 'Stage', t: 'sel', req: 1, o: STAGES }, { k: 'nextStep', l: 'Next step', full: 1 }, { k: 'nextDate', l: 'Next step date', t: 'date' }, { k: 'notes', l: 'Notes', t: 'area' }]} />
      )}
      {tab === 'events' && (
        <CrudList title="Events" sub="Head approves the budget. Appointments and patients come from the CRM source; cost from Finance." path="/work/events" canEdit={edit} defaults={{ status: 'Planned' }}
          cols={[{ k: 'name', l: 'Event' }, { k: 'city', l: 'City' }, { k: 'date', l: 'Date', render: (r) => fmtD(r.date) }, { k: 'status', l: 'Status', render: (r) => <Pill>{r.status}</Pill> }, { k: 'registrations', l: 'Reg.', n: 1 }, { k: 'attended', l: 'Attended', n: 1 }, { k: 'patients', l: 'Patients', n: 1 }, { k: 'cost', l: 'Cost', n: 1, render: (r) => inr(r.cost) }, { k: 'cpp', l: 'Cost / patient', n: 1, render: (r) => (r.patients ? inr(r.cost / r.patients) : '–') }]}
          fields={[{ k: 'name', l: 'Name', full: 1 }, { k: 'city', l: 'City' }, { k: 'type', l: 'Type', t: 'sel', o: ['Seminar', 'Workshop', 'School talk', 'Camp', 'Webinar'] }, { k: 'date', l: 'Date', t: 'date' }, { k: 'goal', l: 'Goal', full: 1 }, { k: 'budget', l: 'Budget ₹', t: 'number' }, { k: 'status', l: 'Status', t: 'sel', req: 1, o: ['Planned', 'Approved', 'Done', 'Cancelled'] }, { k: 'registrations', l: 'Registrations', t: 'number' }, { k: 'attended', l: 'Attended', t: 'number' }, { k: 'appointments', l: 'Appointments', t: 'number' }, { k: 'patients', l: 'Patients', t: 'number' }, { k: 'cost', l: 'Cost ₹', t: 'number' }]} />
      )}
    </>
  )
}
