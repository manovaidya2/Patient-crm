import { useState } from 'react'
import { Tabs } from '../components/ui.jsx'
import { ClaimChecker, Compliance } from './OperatingChecks.jsx'
import { api } from '../api/client.js'
import ContentItemDrawer from '../components/ContentItemDrawer.jsx'
import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Card, fmtD, go, inr, PageState, Pill, PLATFORM_LABEL, Table, useApi, useRoute } from '../components/ui.jsx'

export default function Approvals() {
  const { can } = useAuth()
  const review = can('approve', 'a')
  const { params } = useRoute()
  const [tab,setTab]=useState('queue')
  const { data, loading, error, reload:refresh } = useApi('/work/approvals')
  const reload=()=>{window.dispatchEvent(new Event('mv:review-changed'));return refresh()}
  const [notes, setNotes] = useState({})
  const decide = async (p, approve) => (await act(() => api.post(`/work/proposals/${p._id}/decide`, { approve, note: notes[p._id] }), approve ? 'Approved' : 'Rejected')) && reload()
  const total = data ? data.content.length + data.studio.length + data.ads.length + data.proposals.length + data.rules.length + data.articles.length + data.consent.length : 0
  return (
    <>
    <Tabs tabs={[['queue','Approval queue'],['claim','Claim checker'],['list','Compliance checklist']]} value={tab} onChange={setTab}/>
    {tab==='claim'&&<ClaimChecker/>}
    {tab==='list'&&<Compliance edit={can('approve','e')}/>}
    {tab==='queue'&&<PageState loading={loading} error={error}>
      {data && (
        <>
          <p className="sub" style={{ marginBottom: 12 }}>{total} item(s) waiting for you. Approve, or send back with a reason of at least 10 characters. A person cannot approve what they authored.</p>
          <div className="stack">
            <Card title={`Scripts and final files (${data.content.length})`}>
              <Table rows={data.content} onRow={(r) => go('approve', { item: r._id })} cols={[{ k: 'title', l: 'Piece' }, { k: 'stage', l: 'Step', render: (r) => (r.stage === 'sappr' ? 'Script approval' : 'Final approval') }, { k: 'p', l: 'Where', render: (r) => PLATFORM_LABEL[r.platform] }, { k: 'doctorReview', l: '', render: (r) => r.doctorReview && <Pill c="warn">Doctor review</Pill> }, { k: 'postDate', l: 'Posts', render: (r) => fmtD(r.postDate) }]} empty="Nothing waiting." />
            </Card>
            <Card title={`Studio pieces in review (${data.studio.length})`}>
              <Table rows={data.studio} onRow={can('wdesk') ? (r) => go('wdesk', { piece: r._id }) : undefined} cols={[{ k: 't', l: 'Title', render: (r) => r.brief?.title }, { k: 'a', l: 'Writer', render: (r) => r.author?.name }, { k: 'q', l: 'Quality', render: (r) => `${r.quality?.score ?? 0}%` }, { k: 'ai', l: '', render: (r) => r.aiWritten && <Pill c="acc">AI-written</Pill> }]} empty="Nothing waiting." />
            </Card>
            <Card title={`Ad copy (${data.ads.length})`}>
              <Table rows={data.ads} onRow={can('adeng') ? (r) => go('adeng', { ad: r._id }) : undefined} cols={[{ k: 'name', l: 'Ad' }, { k: 'hook', l: 'Hook', render: (r) => r.copy?.hook }, { k: 'h', l: 'Headline', render: (r) => r.copy?.headline }]} empty="Nothing waiting." />
            </Card>
            <Card title={`Proposals (${data.proposals.length})`} sub="Budget changes: Head up to the limit in Settings, Owner above it">
              <Table rows={data.proposals} cols={[{ k: 'title', l: 'Proposal' }, { k: 'reason', l: 'Reason' }, { k: 'impact', l: 'Impact' }, { k: 'risk', l: 'Risk' }, { k: 'amount', l: 'Amount', n: 1, render: (r) => (r.amount ? inr(r.amount) : '') }, { k: 'by', l: 'From', render: (r) => r.createdBy?.name }, { k: 'x', l: '', render: (r) => review && <div className="row"><input placeholder="Note" value={notes[r._id] || ''} onChange={(e) => setNotes((n) => ({ ...n, [r._id]: e.target.value }))} /><button className="btn sm pri" onClick={() => decide(r, true)}>Approve</button><button className="btn sm" onClick={() => decide(r, false)}>Reject</button></div> }]} empty="Nothing waiting." />
            </Card>
            {data.rules.length > 0 && (
              <Card title={`New required playbook rules (${data.rules.length})`}>
                <Table rows={data.rules} cols={[{ k: 'platform', l: 'Platform' }, { k: 'step', l: 'Step' }, { k: 'text', l: 'Rule' }, { k: 'x', l: '', render: (r) => review && can('pplay', 'e') && <div className="row">{['approved', 'rejected'].map((s) => <button key={s} className="btn sm" onClick={async () => (await act(() => api.patch(`/work/playbook/${r._id}`, { status: s }), s)) && reload()}>{s === 'approved' ? 'Approve' : 'Reject'}</button>)}</div> }]} />
              </Card>
            )}
            {data.articles.length > 0 && <Card title={`Articles (${data.articles.length})`}><Table rows={data.articles} onRow={can('seo') ? () => go('seo') : undefined} cols={[{ k: 'title', l: 'Title' }, { k: 'score', l: 'On-page', render: (r) => `${r.score}%` }, { k: 'status', l: 'Status' }]} /></Card>}
            {data.consent.length > 0 && <Card title={`Testimonials waiting for consent (${data.consent.length})`}><Table rows={data.consent} onRow={can('trust') ? () => go('trust') : undefined} cols={[{ k: 'who', l: 'Who' }, { k: 'type', l: 'Type' }, { k: 'quote', l: 'Quote' }]} /></Card>}
            <CrudList title="Claim scanner rules" sub="Blocks saving everywhere. The Head extends the list with Medical's agreement; a lawyer confirms the final list." path="/work/claims/rules" canEdit={review} defaults={{ severity: 'block', context: 'all', active: true }}
                cols={[{ k: 'label', l: 'Pattern' }, { k: 'severity', l: 'Severity', render: (r) => <Pill c={r.severity === 'block' ? 'bad' : 'warn'}>{r.severity}</Pill> }, { k: 'context', l: 'Applies to' }, { k: 'reason', l: 'Reason shown' }]}
                fields={[{ k: 'label', l: 'Label', full: 1 }, { k: 'pattern', l: 'Regular expression', full: 1 }, { k: 'severity', l: 'Severity', t: 'sel', req: 1, o: ['block', 'warn'] }, { k: 'context', l: 'Applies to', t: 'sel', req: 1, o: [['all', 'Everything'], ['ad', 'Ads only']] }, { k: 'reason', l: 'Reason shown', t: 'area' }, { k: 'active', l: 'Active', t: 'check' }]} />
          </div>
          {params.item && <ContentItemDrawer id={params.item} onClose={() => go('approve')} onChanged={reload} />}
        </>
      )}
    </PageState>}
    </>
  )
}
