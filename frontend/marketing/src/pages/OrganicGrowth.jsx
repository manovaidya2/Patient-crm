import { useState } from 'react'
import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { Card, fmtD, go, num, PageState, Pill, PLATFORM_LABEL, Table, Tabs, useApi } from '../components/ui.jsx'

export default function OrganicGrowth() {
  const { can } = useAuth()
  const [tab, setTab] = useState('posts')
  const [goal, setGoal] = useState('')
  const posts = useApi(tab === 'posts' ? '/content/items?stage=done' : null)
  const calc = useApi(tab === 'calc' ? `/work/organic/targets${goal ? `?goal=${goal}` : ''}` : null)
  return (
    <>
      <Tabs value={tab} onChange={setTab} tabs={[['posts', 'Post tracker'], ['weeks', 'Weekly platform numbers'], ['trends', 'Trend radar'], ['series', 'Series'], ['calc', 'Goal calculator']]} />
      {tab === 'posts' && (
        <PageState loading={posts.loading} error={posts.error}>
          <Card title="Posted pieces and 7-day verdicts" sub="Compared with that platform's median reach. Re-read at day 1, 3 and 7 when the APIs are connected; DMs are typed.">
            <Table rows={posts.data?.items} onRow={(r) => go('cprod', { item: r._id })} cols={[{ k: 'title', l: 'Piece' }, { k: 'p', l: 'Platform', render: (r) => PLATFORM_LABEL[r.platform] }, { k: 'postDate', l: 'Posted', render: (r) => fmtD(r.postDate) }, { k: 'reach', l: 'Reach', n: 1, render: (r) => num(r.results?.reach) }, { k: 'saves', l: 'Saves', n: 1, render: (r) => num(r.results?.saves) }, { k: 'shares', l: 'Shares', n: 1, render: (r) => num(r.results?.shares) }, { k: 'follows', l: 'Follows', n: 1, render: (r) => num(r.results?.follows) }, { k: 'dms', l: 'DMs', n: 1, render: (r) => num(r.results?.dms) }, { k: 'v', l: 'Verdict', render: (r) => (r.verdict?.code ? <Pill c="acc">{r.verdict.code}</Pill> : <Pill>Add results</Pill>) }]} empty="Nothing posted yet." />
          </Card>
        </PageState>
      )}
      {tab === 'weeks' && (
        <CrudList title="Weekly platform numbers" path="/work/platform-weeks" canEdit={can('orgeng', 'e')} defaults={{ platform: 'ig' }}
          cols={[{ k: 'week', l: 'Week', render: (r) => fmtD(r.week) }, { k: 'platform', l: 'Platform', render: (r) => PLATFORM_LABEL[r.platform] }, ...['reach', 'followers', 'engagements', 'dms', 'organicLeads'].map((k) => ({ k, l: k, n: 1, render: (r) => num(r[k]) }))]}
          fields={[{ k: 'week', l: 'Week (Monday)', t: 'date' }, { k: 'platform', l: 'Platform', t: 'sel', req: 1, o: Object.entries(PLATFORM_LABEL).slice(0, 6) }, { k: 'reach', l: 'Reach', t: 'number' }, { k: 'followers', l: 'Followers', t: 'number' }, { k: 'engagements', l: 'Engagements', t: 'number' }, { k: 'dms', l: 'DMs / enquiries (typed)', t: 'number' }, { k: 'organicLeads', l: 'Organic leads (CRM)', t: 'number' }]} />
      )}
      {tab === 'trends' && (
        <CrudList title="Trend radar" sub="3 a week. Expired trends are hidden automatically." path="/work/library/trend" canEdit={can('orgeng', 'e')}
          cols={[{ k: 'type', l: 'Type' }, { k: 'platform', l: 'Platform' }, { k: 'text', l: 'What' }, { k: 'why', l: 'Our version' }, { k: 'useBefore', l: 'Use before', render: (r) => fmtD(r.useBefore) }, { k: 'status', l: 'Status' }]}
          fields={[{ k: 'type', l: 'Type', t: 'sel', o: ['Audio', 'Format', 'Topic', 'Challenge'] }, { k: 'platform', l: 'Platform' }, { k: 'text', l: 'What', t: 'area' }, { k: 'why', l: 'Our version', t: 'area' }, { k: 'useBefore', l: 'Use before', t: 'date' }, { k: 'status', l: 'Status', t: 'sel', o: ['New', 'Used', 'Skipped'] }]} />
      )}
      {tab === 'series' && (
        <CrudList title="Series" path="/work/library/series" canEdit={can('orgeng', 'e')}
          cols={[{ k: 'text', l: 'Name' }, { k: 'pillar', l: 'Pillar' }, { k: 'platform', l: 'Platform' }, { k: 'format', l: 'Format' }, { k: 'formula', l: 'Hook formula' }]}
          fields={[{ k: 'text', l: 'Series name', full: 1 }, { k: 'pillar', l: 'Pillar' }, { k: 'platform', l: 'Platform' }, { k: 'format', l: 'Format' }, { k: 'notes', l: 'Fixed structure / day', t: 'area' }, { k: 'formula', l: 'Hook formula', full: 1 }]} />
      )}
      {tab === 'calc' && (
        <PageState loading={calc.loading} error={calc.error}>
          {calc.data && (
            <Card title="Organic target calculator" sub="Starting rates are estimates; after 8 weeks of data they are replaced with measured ones." actions={<label className="sel">Monthly qualified goal <input type="number" value={goal || calc.data.goal} onChange={(e) => setGoal(e.target.value)} /></label>}>
              <div className="grid g4">
                {[['Enquiries needed', calc.data.enquiries], ['Profile visits', calc.data.profileVisits], ['Reach needed', calc.data.reachNeeded], ['Posts per week', calc.data.postsPerWeek]].map(([l, v]) => <div key={l} className="card kpi"><div className="l">{l}</div><div className="v">{num(v, 1)}</div></div>)}
              </div>
              <Table rows={Object.entries(calc.data.split).map(([k, v]) => ({ k, v, share: calc.data.shares[k] }))} rowKey={(r) => r.k} cols={[{ k: 'k', l: 'Platform', render: (r) => PLATFORM_LABEL[r.k] }, { k: 'share', l: 'Effort share %', n: 1 }, { k: 'v', l: 'Pieces per week', n: 1 }]} />
            </Card>
          )}
        </PageState>
      )}
    </>
  )
}
