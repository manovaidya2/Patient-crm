import { api } from '../api/client.js'
import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { act, fmtD, Pill } from '../components/ui.jsx'

export default function Trust() {
  const { user, can } = useAuth()
  const med = user.role === 'med' && can('trust', 'a')
  return (
    <>
      <div className="note" style={{ marginBottom: 14 }}>A testimonial, photo, voice or story is usable only when written consent is verified by the Medical Reviewer. Without consent “Yes” it cannot be attached to any ad or post — the database refuses it. Public name: first name only.</div>
      <CrudList title="Testimonials" path="/work/testimonials" canEdit={can('trust', 'e')} defaults={{ type: 'Quote', consent: 'Verify' }}
        cols={[
          { k: 'who', l: 'Who (first name)' }, { k: 'type', l: 'Type' }, { k: 'condition', l: 'Condition' }, { k: 'quote', l: 'Quote' },
          { k: 'consent', l: 'Consent', render: (r) => <Pill c={r.consent === 'Yes' ? 'good' : r.consent === 'No' ? 'bad' : 'warn'}>{r.consent}</Pill> },
          { k: 'lastUsed', l: 'Last used', render: (r) => fmtD(r.lastUsed) }, { k: 'uses', l: 'Uses', n: 1 },
        ]}
        rowActions={med ? (r, reload) => (
          <span className="row" onClick={(e) => e.stopPropagation()}>
            {['Yes', 'No'].map((c) => <button key={c} className="btn sm" onClick={async () => (await act(() => api.patch(`/work/testimonials/${r._id}/consent`, { consent: c }), `Consent: ${c}`)) && reload()}>{c}</button>)}
          </span>
        ) : undefined}
        fields={[{ k: 'who', l: 'Who (first name only)' }, { k: 'type', l: 'Type', t: 'sel', o: ['Quote', 'Video', 'Photo', 'Voice', 'Story'] }, { k: 'condition', l: 'Condition' }, { k: 'funnel', l: 'Funnel stage' }, { k: 'quote', l: 'Quote', t: 'area' }, { k: 'source', l: 'Source' }]} />
    </>
  )
}
