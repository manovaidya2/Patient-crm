import { useState } from 'react'
import { api } from '../api/client.js'
import ContentItemDrawer from '../components/ContentItemDrawer.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Card, fmtD, FormModal, go, Kpi, PageState, Pill, PLATFORM_LABEL, Table, useApi, useRoute } from '../components/ui.jsx'
import { queueCols } from './ContentProduction.jsx'

const HOWTO = {
  perf: ['Ad Engine → Daily Monitor: yesterday’s numbers and the verdict on every live ad.', 'Pause or fix anything over 2× the target cost for 3 days; log the learning.', 'Sprint work due today: brief, launch with the checklist, Day-3 read.', 'Tick Meta Ads and Google Ads checklist in My Day.', 'End-of-day report by 19:30.'],
  seo: ['Search Console check; 3 new keywords; review 1 page.', 'Keyword cards for every piece waiting at Keywords.', 'Two Google Business actions; two outreach messages.', 'Friday: weekly SEO report.'],
  social: ['Schedule and post pieces in your queue; add the live link on posting day.', 'Reply to every comment in the first hour.', 'Add 7-day results for pieces posted a week ago.', 'End-of-day report by 19:30.'],
  video: ['Shoot cards and raw links for pieces at Shoot.', 'Make video / design / edit cards with final links.', 'Book the weekly shoot batch with the doctor.', 'Research: 3 editing styles, 2 hooks; add 1 idea.'],
  editor: ['Edit cards: final file, duration, versions, captions.', 'Thumbnails A and B for YouTube long videos.'],
  med: ['Approvals: scripts, ad copy and articles marked for doctor review.', 'Confirm shoot time and read the shoot brief.', 'Verify testimonial consent after seeing the signed form.', 'Add 3 topics parents asked in consultations (weekly).'],
}

export default function MyDesk() {
  const { user, can } = useAuth()
  const { params } = useRoute()
  const { data, loading, error, reload } = useApi('/work/desk')
  const [add, setAdd] = useState(null)
  return (
    <PageState loading={loading} error={error}>
      {data && (
        <>
          <div className="grid g4">
            <Kpi label="Overdue" value={data.overdue} tone={data.overdue ? ['Fix first', 'bad'] : ['On track', 'good']} />
            <Kpi label="Planned for today" value={data.today.length} sub={`Capacity ${data.capacity} work units / day`} />
            <Kpi label="Sent back to me" value={data.sentBack.length} tone={data.sentBack.length ? ['Read the notes', 'warn'] : null} />
            <Kpi label="In my queue" value={data.queue.length} />
          </div>
          {data.sentBack.length > 0 && (
            <div className="stack" style={{ marginBottom: 14 }}>
              {data.sentBack.map((s) => <div key={s._id} className="sev bad" style={{ cursor: 'pointer' }} onClick={() => go('rdesk', { item: s._id })}><div><b>{s.title}</b>{s.sendBacks[s.sendBacks.length - 1].reason}</div></div>)}
            </div>
          )}
          <div className="grid g21">
            <div className="stack">
              <Card title="My queue" sub="Fast lane first, then by deadline. Open a piece to fill its work card.">
                <Table rows={data.queue} cols={queueCols} onRow={(r) => go('rdesk', { item: r._id })} empty="Nothing waiting for you." />
              </Card>
              <Card title="Day plan" sub="Steps placed on days using your daily capacity">
                <Table rows={data.plan} cols={[{ k: 'day', l: 'Day', render: (r) => fmtD(r.day) }, { k: 'title', l: 'Piece', render: (r) => `${r.lane === 'fast' ? '⚡ ' : ''}${r.title || '(no topic)'}` }, { k: 'stage', l: 'Step' }, { k: 'platform', l: 'Where', render: (r) => PLATFORM_LABEL[r.platform] }, { k: 'deadline', l: 'Due', render: (r) => <span style={{ color: r.overdue ? 'var(--bad)' : undefined }}>{fmtD(r.deadline)}</span> }]} />
              </Card>
              {user.role === 'med' && (
                <Card title="Shoots this week" sub="Confirm the time and read the doctor brief">
                  <Table rows={data.extra.shoots} cols={[{ k: 'title', l: 'Piece' }, { k: 'deadline', l: 'Shoot by', render: (r) => fmtD(r.deadline) }, { k: 'lines', l: "Doctor's lines", render: (r) => r.work?.lines || <i className="mut">not written yet</i> }]} empty="No shoots waiting." />
                </Card>
              )}
            </div>
            <div className="stack">
              <Card title="How to work today">
                <ol className="sm" style={{ margin: 0, paddingLeft: 18 }}>{(HOWTO[user.role] || ['Work your queue from the top.', 'Tick your checklist in My Day.', 'End-of-day report by 19:30.']).map((h) => <li key={h} style={{ margin: '4px 0' }}>{h}</li>)}</ol>
                <div className="row" style={{ marginTop: 10 }}>
                  {can('myday') && <button className="btn sm" onClick={() => go('myday')}>My Day</button>}
                  {can('approve') && <button className="btn sm" onClick={() => go('approve')}>Approvals</button>}
                  {user.role === 'perf' && can('adeng') && <button className="btn sm" onClick={() => go('adeng')}>Ad Engine ({data.extra.live} live)</button>}
                  {user.role === 'seo' && can('seo') && <button className="btn sm" onClick={() => go('seo')}>SEO Command ({data.extra.keywordsToday}/3 keywords today)</button>}
                  {user.role === 'med' && can('trust') && <button className="btn sm" onClick={() => go('trust')}>Consent ({data.extra.consent})</button>}
                </div>
              </Card>
              {can('rdesk', 'e') && <Card title="Research & ideas" sub="15 minutes a day, counted weekly">
                <div className="row">
                  <button className="btn sm pri" onClick={() => setAdd('idea')}>Add idea</button>
                  <button className="btn sm" onClick={() => setAdd('research')}>Add research finding</button>
                </div>
              </Card>}
            </div>
          </div>
          {params.item && <ContentItemDrawer id={params.item} onClose={() => go('rdesk')} onChanged={reload} />}
          {add === 'idea' && can('rdesk', 'e') && (
            <FormModal title="Add an idea" initial={{ source: user.role === 'med' ? 'doctor' : 'team', impact: 5, confidence: 5, ease: 5 }} onClose={() => setAdd(null)} onSubmit={(v) => act(() => api.post('/work/library/idea', v), 'Idea added')}
              fields={[{ k: 'text', l: 'Idea', t: 'area' }, { k: 'format', l: 'Best format' }, { k: 'pillar', l: 'Pillar' }, { k: 'source', l: 'Source', t: 'sel', o: ['owner', 'doctor', 'sales calls', 'parents', 'competitor', 'trend', 'comments', 'team'] }, { k: 'impact', l: 'Impact 1-10', t: 'number' }, { k: 'confidence', l: 'Confidence 1-10', t: 'number' }, { k: 'ease', l: 'Ease 1-10', t: 'number' }]} />
          )}
          {add === 'research' && can('rdesk', 'e') && (
            <FormModal title="Research finding" initial={{ type: 'trend' }} onClose={() => setAdd(null)} onSubmit={(v) => act(() => api.post('/work/library/research', v), 'Finding logged')}
              fields={[{ k: 'type', l: 'Type', t: 'sel', o: ['platform change', 'trend', 'competitor', 'audience', 'keyword', 'editing style', 'thumbnail', 'hook'] }, { k: 'platform', l: 'Platform' }, { k: 'text', l: 'Finding', t: 'area' }, { k: 'link', l: 'Link', t: 'url' }, { k: 'why', l: 'How we can use it', t: 'area' }, { k: 'action', l: 'Action' }]} />
          )}
          {data.plans?.length > 0 && <p className="sub">Monthly plans: {data.plans.map((p) => <Pill key={p.month} c={p.status === 'Approved' ? 'good' : 'warn'}>{p.month}: {p.status}</Pill>)}</p>}
        </>
      )}
    </PageState>
  )
}
