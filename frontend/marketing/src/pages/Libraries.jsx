import { useState } from 'react'
import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { fmtD, Pill, Tabs } from '../components/ui.jsx'

const SRC = ['owner', 'doctor', 'sales calls', 'parents', 'competitor', 'trend', 'comments', 'team']

export default function Libraries() {
  const { user, can } = useAuth()
  const [tab, setTab] = useState('idea')
  const edit = can('lab', 'e')
  const by = { k: 'by', l: 'By', render: (r) => r.createdBy?.name }
  return (
    <>
      <Tabs value={tab} onChange={setTab} tabs={[['idea', 'Idea inbox'], ['hook', 'Hook library'], ['swipe', 'Swipe file'], ['cta', 'CTA library'], ['voc', 'Voice of customer'], ['voice', 'Brand voice'], ['exp', 'Experiments']]} />
      {tab === 'idea' && (
        <CrudList key="idea" title="Idea inbox" sub="ICE score = impact × confidence × ease" path="/work/library/idea" canEdit={edit} defaults={{ source: 'team', impact: 5, confidence: 5, ease: 5, status: 'New' }}
          cols={[{ k: 'text', l: 'Idea' }, { k: 'format', l: 'Best format' }, { k: 'pillar', l: 'Pillar' }, { k: 'source', l: 'Source' }, { k: 'ice', l: 'ICE', n: 1 }, { k: 'status', l: 'Status', render: (r) => <Pill>{r.status}</Pill> }, by]}
          fields={[{ k: 'text', l: 'Idea', t: 'area' }, { k: 'format', l: 'Best format' }, { k: 'pillar', l: 'Pillar' }, { k: 'source', l: 'Source', t: 'sel', o: SRC }, { k: 'impact', l: 'Impact 1-10', t: 'number' }, { k: 'confidence', l: 'Confidence 1-10', t: 'number' }, { k: 'ease', l: 'Ease 1-10', t: 'number' }, { k: 'status', l: 'Status', t: 'sel', o: ['New', 'Shortlisted', 'In production', 'Used', 'Dropped'] }, { k: 'notes', l: 'Notes', t: 'area' }]} />
      )}
      {tab === 'hook' && (
        <CrudList key="hook" title="Hook library" sub="Result notes are written automatically when a piece's 7-day results are saved" path="/work/library/hook" canEdit={edit} defaults={{ source: 'own' }}
          cols={[{ k: 'text', l: 'Hook' }, { k: 'formula', l: 'Formula' }, { k: 'pillar', l: 'Pillar' }, { k: 'source', l: 'Source' }, { k: 'uses', l: 'Uses', n: 1 }, { k: 'resultNote', l: 'Result' }]}
          fields={[{ k: 'text', l: 'Hook', t: 'area' }, { k: 'formula', l: 'Formula' }, { k: 'pillar', l: 'Pillar' }, { k: 'source', l: 'Source', t: 'sel', o: ['own', 'competitor', 'trend', 'comment'] }]} />
      )}
      {tab === 'swipe' && (
        <CrudList key="swipe" title="Swipe file" path="/work/library/swipe" canEdit={edit}
          cols={[{ k: 'text', l: 'What it is' }, { k: 'platform', l: 'Platform' }, { k: 'format', l: 'Format' }, { k: 'why', l: 'Why it works' }, { k: 'link', l: 'Link', render: (r) => r.link && <a href={r.link} target="_blank" rel="noreferrer">open</a> }]}
          fields={[{ k: 'text', l: 'What it is', t: 'area' }, { k: 'link', l: 'Link', t: 'url' }, { k: 'platform', l: 'Platform' }, { k: 'format', l: 'Format' }, { k: 'why', l: 'Why it works', t: 'area' }]} />
      )}
      {tab === 'cta' && (
        <CrudList key="cta" title="CTA library" path="/work/library/cta" canEdit={edit && ['writer', 'head', 'owner'].includes(user.role)}
          cols={[{ k: 'text', l: 'Call to action' }, { k: 'funnel', l: 'Best for funnel stage' }]}
          fields={[{ k: 'text', l: 'Call to action', t: 'area' }, { k: 'funnel', l: 'Funnel stage', t: 'sel', o: ['Awareness', 'Consideration', 'Engagement', 'Decision', 'Retention'] }]} />
      )}
      {tab === 'voc' && (
        <CrudList key="voc" title="Voice of customer" sub="Questions and objections heard by Sales and the Doctor. Production: tagged in the CRM and synced." path="/work/library/voc" canEdit={edit} defaults={{ timesHeard: 1 }}
          cols={[{ k: 'text', l: 'Question or objection' }, { k: 'heardFrom', l: 'Heard from' }, { k: 'timesHeard', l: 'Times heard', n: 1 }, { k: 'contentMade', l: 'Content made', render: (r) => (r.contentMade ? <Pill c="good">Yes</Pill> : <Pill c="warn">Not yet</Pill>) }]}
          fields={[{ k: 'text', l: 'Question or objection', t: 'area' }, { k: 'heardFrom', l: 'Heard from', t: 'sel', o: ['Sales', 'Doctor', 'Parents', 'Comments'] }, { k: 'timesHeard', l: 'Times heard', t: 'number' }, { k: 'contentMade', l: 'Content made', t: 'check' }]} />
      )}
      {tab === 'voice' && (
        <CrudList key="voice" title="Brand voice guide" sub="Versioned. Head only. Injected into every AI prompt." path="/work/library/voice" canEdit={edit && ['head', 'owner'].includes(user.role)} canDelete={false}
          cols={[{ k: 'version', l: 'Version', n: 1 }, { k: 'text', l: 'Do and do not' }, { k: 'createdAt', l: 'Date', render: (r) => fmtD(r.createdAt) }]}
          fields={[{ k: 'text', l: 'Do and do not', t: 'area' }]} addLabel="New version" />
      )}
      {tab === 'exp' && (
        <CrudList key="exp" title="Experiments" path="/work/experiments" canEdit={can('lab', 'e')} defaults={{ status: 'Planned' }}
          cols={[{ k: 'title', l: 'Experiment' }, { k: 'hypothesis', l: 'Hypothesis' }, { k: 'platform', l: 'Platform' }, { k: 'metric', l: 'Metric' }, { k: 'status', l: 'Status', render: (r) => <Pill>{r.status}</Pill> }, { k: 'result', l: 'Result' }]}
          fields={[{ k: 'title', l: 'Title', full: 1 }, { k: 'hypothesis', l: 'Hypothesis', t: 'area' }, { k: 'platform', l: 'Platform' }, { k: 'metric', l: 'Metric' }, { k: 'status', l: 'Status', t: 'sel', req: 1, o: ['Planned', 'Running', 'Concluded'] }, { k: 'result', l: 'Result', t: 'area' }]} />
      )}
    </>
  )
}
