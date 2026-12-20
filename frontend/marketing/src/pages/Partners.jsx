import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import {
  act,
  addDays,
  Card,
  fmtD,
  FormModal,
  num,
  PageState,
  Pill,
  Table,
  Tabs,
  toast,
  todayIST,
  useApi,
} from '../components/ui.jsx'

const stages = [
  ['found', 'Target'],
  ['contacted', 'Contacted'],
  ['meeting', 'Meeting'],
  ['agreed', 'Pilot'],
  ['active', 'Active'],
]
const checklist = [
  'T-30: set goal, venue, speaker, budget, registration page',
  'T-21: create promotion plan: ads, WhatsApp, partners, schools',
  'T-14: confirm partners; open registrations; set reminders',
  'T-7: reminder sequence; prepare slides, handouts, feedback form',
  'T-1: confirm attendance; test equipment; brief staff',
  'Event day: attendance, photos, consented testimonials, appointment desk',
  'T+1: thank-you message; book consultations; share recording',
  'T+7: report registrations, attendance, appointments, patients, cost',
]
const tabs = [
  ['pipe', 'Partner pipeline'],
  ['ev', 'Seminars & events'],
  ['sop', 'Event checklist'],
]
const select = (k, l, o) => ({ k, l, t: 'sel', o, req: true, required: true })
const number = (k, l) => ({ k, l, t: 'number' })
const partnerFields = [
  { k: 'name', l: 'Name / group', full: true, required: true },
  select('type', 'Type', [
    'Pediatrician',
    'Therapist',
    'School',
    'Community',
    'Doctor',
    'Corporate',
    'Creator',
    'Other',
    'Paediatrician',
    'Parent group',
    'Clinic',
  ]),
  { k: 'city', l: 'City' },
  select('stage', 'Stage', [...stages, ['referring', 'Referring']]),
  number('referrals', 'Referrals so far'),
  { k: 'nextStep', l: 'Next step', t: 'area' },
  { k: 'nextDate', l: 'Next step date', t: 'date' },
  { k: 'notes', l: 'Notes', t: 'area' },
]
function eventFields(row, boss) {
  const statuses = ['Idea', 'Planned', 'Promoting', 'Done', 'Cancelled']
  if (boss || row.status === 'Approved') statuses.splice(2, 0, 'Approved')
  return [
    { k: 'name', l: 'Event name', full: true, required: true },
    select('type', 'Type', ['Seminar', 'Webinar', 'School talk', 'Parent meet', 'Corporate talk', 'Workshop', 'Camp']),
    { k: 'city', l: 'City' },
    { k: 'date', l: 'Date', t: 'date', required: true },
    select('status', 'Status', statuses),
    // Older plans can contain a written goal instead of a registration count.
    Number.isNaN(Number(row.goal)) && row.goal ? { k: 'goal', l: 'Goal' } : number('goal', 'Registration goal'),
    number('registrations', 'Registered'),
    number('attended', 'Attended'),
    number('appointments', 'Appointments booked'),
    number('patients', 'Patients'),
    number('cost', 'Cost ₹'),
    number('budget', 'Budget ₹'),
  ]
}
const eventColumns = [
  {
    l: 'Event',
    render: (r) => (
      <>
        <b>{r.name}</b>
        <div className="sub">{[r.type, r.city].filter(Boolean).join(' · ')}</div>
      </>
    ),
  },
  { l: 'Date', render: (r) => fmtD(r.date) },
  {
    l: 'Status',
    render: (r) => <Pill c={r.status === 'Done' ? 'good' : r.status === 'Idea' ? '' : 'info'}>{r.status}</Pill>,
  },
  { k: 'goal', l: 'Goal', n: 1 },
  { k: 'registrations', l: 'Registered', n: 1 },
  { k: 'attended', l: 'Attended', n: 1 },
  { k: 'appointments', l: 'Appts', n: 1 },
  { k: 'patients', l: 'Patients', n: 1 },
  { l: 'Cost ₹', n: 1, render: (r) => num(r.cost) },
  { l: '₹ / patient', n: 1, render: (r) => (r.patients ? num(r.cost / r.patients) : '—') },
]
function Icon({ name }) {
  return (
    <svg
      width={name === 'plus' ? 14 : 12}
      height={name === 'plus' ? 14 : 12}
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      aria-hidden="true"
    >
      <path d={{ plus: 'M12 5v14M5 12h14', back: 'M20 12H4m7-7-7 7 7 7', forward: 'M4 12h16m-7-7 7 7-7 7' }[name]} />
    </svg>
  )
}
function Pipeline({ items, edit, open, reload }) {
  const [moving, setMoving] = useState('')
  async function move(row, to) {
    setMoving(row._id)
    try {
      if (await act(() => api.patch('/work/partners/' + row._id, { stage: to }))) await reload()
    } finally {
      setMoving('')
    }
  }
  return (
    <>
      <div className="hd">
        <span className="sub">Doctors, therapists, schools, parent groups and corporates who send families to us.</span>
        {edit && (
          <button
            className="btn sm pri"
            onClick={() => open({ type: 'Pediatrician', city: 'Noida', stage: 'found', referrals: 0, nextStep: '' })}
          >
            <Icon name="plus" /> Add partner
          </button>
        )}
      </div>
      <div className="kan">
        {stages.map(([key, label], i) => {
          const rows = items.filter((r) => r.stage === key || (key === 'active' && r.stage === 'referring'))
          return (
            <section className="col" key={key}>
              <h4>
                {label}
                <Pill>{rows.length}</Pill>
              </h4>
              {rows.map((row) => (
                <article className="kc" key={row._id}>
                  {edit ? (
                    <button
                      type="button"
                      style={{
                        textAlign: 'left',
                        font: 'inherit',
                        fontWeight: 600,
                        background: 'none',
                        border: 0,
                        padding: 0,
                        color: 'inherit',
                        cursor: 'pointer',
                      }}
                      onClick={() => open(row)}
                    >
                      {row.name}
                    </button>
                  ) : (
                    <strong>{row.name}</strong>
                  )}
                  <div className="row">
                    <Pill c="info">{row.type}</Pill>
                    <span className="sub">{row.city}</span>
                    {row.stage === 'referring' && <Pill c="good">Referring</Pill>}
                  </div>
                  <span className="sm mut">
                    Next: {row.nextStep}
                    {row.nextDate && ' · ' + fmtD(row.nextDate)}
                  </span>
                  <span className="sub">Referrals so far: {num(row.referrals || 0)}</span>
                  {edit && (
                    <div className="row">
                      {i > 0 && (
                        <button
                          className="btn sm"
                          disabled={!!moving}
                          aria-label="Move back"
                          onClick={() => move(row, stages[i - 1][0])}
                        >
                          <Icon name="back" />
                        </button>
                      )}
                      {i < stages.length - 1 && (
                        <button
                          className="btn sm"
                          disabled={!!moving}
                          aria-label="Move forward"
                          onClick={() => move(row, stages[i + 1][0])}
                        >
                          <Icon name="forward" />
                        </button>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </section>
          )
        })}
      </div>
    </>
  )
}
function Events({ items, edit, open }) {
  const done = items.filter((r) => r.status === 'Done').length
  const add = () =>
    open({
      type: 'Seminar',
      city: 'Noida',
      date: addDays(todayIST(), 30),
      status: 'Idea',
      goal: 80,
      registrations: 0,
      attended: 0,
      appointments: 0,
      patients: 0,
      cost: 0,
      budget: 0,
    })
  return (
    <Card
      title="Seminars, webinars and workshops"
      actions={
        edit && (
          <button className="btn sm pri" onClick={add}>
            <Icon name="plus" /> Add event
          </button>
        )
      }
    >
      <Table rows={items} cols={eventColumns} onRow={edit ? open : undefined} />
      <p className="sub" style={{ marginTop: 8 }}>
        {done > 0 && 'Completed events: ' + done + '. '}Targets: attendance 50% of registrations, 20% of attendees book
        a consultation.
      </p>
    </Card>
  )
}
function Records({ pipeline }) {
  const { can, user } = useAuth()
  const edit = can('partners', 'e'),
    boss = ['owner', 'head'].includes(user.role)
  const [row, open] = useState(null)
  const path = pipeline ? '/work/partners' : '/work/events'
  const { data, loading, error, reload } = useApi(path + (pipeline ? '?sort=createdAt' : '?sort=date'))
  const View = pipeline ? Pipeline : Events
  const fields = pipeline ? partnerFields : row && eventFields(row, boss)
  const save = async (values) => {
    const body = {}
    for (const { k, l, t } of fields) {
      if (t === 'number' && values[k] < 0) throw Error(l + ' cannot be negative.')
      if (
        t === 'number' &&
        !['cost', 'budget'].includes(k) &&
        values[k] !== '' &&
        values[k] != null &&
        !Number.isInteger(Number(values[k]))
      )
        throw Error(l + ' must be a whole number.')
      const value = t === 'number' ? Number(values[k] || 0) : values[k]
      if (!row._id || String(value ?? '') !== String(row[k] ?? '')) body[k] = value
    }
    if (row._id) await api.patch(path + '/' + row._id, body)
    else await api.post(path, body)
    toast('Saved')
    await reload()
  }
  return (
    <PageState loading={loading} error={error}>
      <View items={data?.items || []} {...{ edit, open, reload }} />
      {edit && row && (
        <FormModal
          title={(row._id ? 'Edit ' : 'Add ') + (pipeline ? 'partner' : 'event')}
          fields={fields}
          initial={row}
          onClose={() => open(null)}
          onSubmit={save}
          onDelete={
            row._id
              ? async () => {
                  await api.del(path + '/' + row._id)
                  await reload()
                }
              : undefined
          }
        />
      )}
    </PageState>
  )
}
export default function Partners() {
  const [tab, setTab] = useState('pipe')
  return (
    <>
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'sop' ? (
        <Card title="Event countdown checklist">
          <ol className="stack" style={{ paddingLeft: 20, margin: 0 }}>
            {checklist.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Card>
      ) : (
        <Records key={tab} pipeline={tab === 'pipe'} />
      )}
    </>
  )
}
