import { useState } from 'react'
import { api } from '../api/client.js'
import CrudList from '../components/CrudList.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Card, Drawer, Field, fmtD, FormModal, Modal, num, PageState, Pill, Ring, Table, Tabs, toast, useApi } from '../components/ui.jsx'

const PAGE_CHECKS = ['Title', 'Meta', 'H1', 'Keyword in first 100 words', 'Links', 'Images', 'Schema', 'Speed 70 or more', 'Indexed', 'Doctor byline', 'Call to action above the fold', 'Updated within 12 months']
const OPP_TONE = { 'Quick win': 'good', 'Fix the title': 'warn', 'New article': 'info', 'Build authority': '' }

function Keywords() {
  const { can } = useAuth()
  const { data, loading, error, reload } = useApi('/seo/keywords')
  const [add, setAdd] = useState(false)
  const [rank, setRank] = useState(null)
  return (
    <Card title="Keyword bank" sub="Score = √volume × intent weight × fit ÷ (1 + difficulty ÷ 20). Volumes are estimates until a keyword provider is connected." actions={can('seo', 'e') && <button className="btn sm pri" onClick={() => setAdd(true)}>Add keywords</button>}>
      <PageState loading={loading} error={error}>
        <Table rows={data?.items} onRow={can('seo', 'e') ? (r) => setRank(r) : undefined} cols={[
          { k: 'keyword', l: 'Keyword' }, { k: 'cluster', l: 'Cluster' }, { k: 'intent', l: 'Intent' }, { k: 'volume', l: 'Volume', n: 1, render: (r) => num(r.volume) }, { k: 'difficulty', l: 'KD', n: 1 }, { k: 'fit', l: 'Fit', n: 1 },
          { k: 'score', l: 'Score', n: 1, render: (r) => <b>{num(r.score, 1)}</b> }, { k: 'timeToRank', l: 'Time to rank' },
          { k: 'pos', l: 'Position', n: 1, render: (r) => (r.ranks?.length ? r.ranks[r.ranks.length - 1].position : '–') }, { k: 'status', l: 'Status', render: (r) => <Pill>{r.status}</Pill> },
        ]} />
      </PageState>
      {add && (
        <FormModal title="Add keywords" initial={{ intent: 'Info', fit: 2 }} onClose={() => setAdd(false)} note="One keyword per line. Shared fields apply to all."
          onSubmit={async (v) => { const items = String(v.keywords || '').split('\n').map((k) => k.trim()).filter(Boolean).map((keyword) => ({ keyword, cluster: v.cluster, intent: v.intent, fit: v.fit, volume: v.volume, difficulty: v.difficulty, targetPage: v.targetPage })); const r = await api.post('/seo/keywords', { items }); toast(`${r.items.length} added`); reload() }}
          fields={[{ k: 'keywords', l: 'Keywords (one per line)', t: 'area' }, { k: 'cluster', l: 'Cluster' }, { k: 'intent', l: 'Intent', t: 'sel', req: 1, o: ['Local', 'Commercial', 'Info'] }, { k: 'fit', l: 'Fit 1 to 3', t: 'number' }, { k: 'volume', l: 'Monthly searches', t: 'number' }, { k: 'difficulty', l: 'Difficulty 0-100', t: 'number' }, { k: 'targetPage', l: 'Target page', full: 1 }]} />
      )}
      {rank && (
        <FormModal title={rank.keyword} initial={{ ...rank, position: '' }} onClose={() => setRank(null)} onDelete={() => api.del(`/seo/keywords/${rank._id}`).then(reload)}
          onSubmit={async (v) => { await api.patch(`/seo/keywords/${rank._id}`, { ...v, rank: v.position ? { position: v.position } : undefined }); reload() }}
          fields={[{ k: 'cluster', l: 'Cluster' }, { k: 'intent', l: 'Intent', t: 'sel', req: 1, o: ['Local', 'Commercial', 'Info'] }, { k: 'volume', l: 'Volume', t: 'number' }, { k: 'difficulty', l: 'Difficulty', t: 'number' }, { k: 'fit', l: 'Fit', t: 'number' }, { k: 'status', l: 'Status', t: 'sel', o: ['New', 'Needs content', 'In production', 'Published', 'Ranking'] }, { k: 'targetPage', l: 'Target page', full: 1 }, { k: 'position', l: "This week's position", t: 'number' }]} />
      )}
    </Card>
  )
}

function Opportunities() {
  const { can } = useAuth()
  const { data, loading, error, reload } = useApi('/seo/opportunities')
  const [imp, setImp] = useState(false)
  return (
    <>
      <Card title={`Query opportunities${data?.week ? ` · week of ${fmtD(data.week)}` : ''}`} sub="Brand queries excluded. Quick win: position 8–20 with 200+ impressions. Fix the title: top 10 with CTR below 60% of expected." actions={can('seo', 'e') && <button className="btn sm pri" onClick={() => setImp(true)}>Import Search Console CSV</button>}>
        <PageState loading={loading} error={error}>
          <Table rows={data?.items} cols={[{ k: 'title', l: 'Query' }, { k: 'cls', l: 'Class', render: (r) => <Pill c={OPP_TONE[r.status]}>{r.status}</Pill> }, { k: 'c', l: 'Clicks', n: 1, render: (r) => num(r.data.clicks) }, { k: 'i', l: 'Impr.', n: 1, render: (r) => num(r.data.impressions) }, { k: 'ctr', l: 'CTR', n: 1, render: (r) => `${num(r.data.ctr, 1)}%` }, { k: 'p', l: 'Position', n: 1, render: (r) => num(r.data.position, 1) }, { k: 'a', l: 'Action', render: (r) => <span className="sm">{r.data.action}</span> }]} empty="Import this week's Search Console queries to classify them." />
        </PageState>
      </Card>
      <Card title="Search Console weekly">
        <Table rows={data?.weeks} cols={[{ k: 'week', l: 'Week', render: (r) => fmtD(r.week) }, { k: 'c', l: 'Clicks', n: 1, render: (r) => num(r.data.clicks) }, { k: 'i', l: 'Impressions', n: 1, render: (r) => num(r.data.impressions) }, { k: 'p', l: 'Avg position', n: 1, render: (r) => num(r.data.avgPosition, 1) }, { k: 'ix', l: 'Pages indexed', n: 1, render: (r) => num(r.data.pagesIndexed) }]} />
      </Card>
      {imp && <ImportGsc onClose={() => setImp(false)} onDone={reload} />}
    </>
  )
}

function ImportGsc({ onClose, onDone }) {
  const [v, setV] = useState({ csv: '' })
  return (
    <Modal title="Import Search Console queries" onClose={onClose}>
      <p className="sub">Paste the Queries export: query, clicks, impressions, CTR, position (header row optional). The Monday 05:00 job replaces this once the API is connected.</p>
      <textarea style={{ minHeight: 160 }} value={v.csv} onChange={(e) => setV({ ...v, csv: e.target.value })} />
      <div className="fgrid">
        <label>Week (Monday)<input type="date" value={v.week || ''} onChange={(e) => setV({ ...v, week: e.target.value })} /></label>
        <label>Pages indexed<input type="number" value={v.pagesIndexed || ''} onChange={(e) => setV({ ...v, pagesIndexed: e.target.value })} /></label>
      </div>
      <div className="row end"><button className="btn pri" onClick={async () => { const r = await act(() => api.post('/seo/gsc/import', v)); if (r) { toast(`${r.written} queries imported`); onDone(); onClose() } }}>Import</button></div>
    </Modal>
  )
}

function Articles() {
  const { user, can } = useAuth()
  const edit = can('seo', 'e')
  const approve = can('seo', 'a') || can('approve', 'a')
  const { data, loading, error, reload } = useApi('/seo/items/article')
  const [open, setOpen] = useState(null)
  const [ai, setAi] = useState(false)
  const save = async (a, extra = {}) => {
    const r = await act(() => api.patch(`/seo/items/article/${a._id}`, { title: a.title, status: a.status, data: { ...a.data, ...extra } }), 'Saved')
    if (r) {
      setOpen(r.item)
      reload()
    }
  }
  return (
    <Card title="Article briefs and drafts" sub="Publish needs an on-page score of 85% and doctor review. Automated drafts never publish themselves." actions={can('seo', 'e') && <><button className="btn sm ai" onClick={() => setAi(true)}>✦ Draft with Claude</button><button className="btn sm pri" onClick={async () => { const r = await act(() => api.post('/seo/items/article', { title: 'New article', status: 'Draft', data: { keyword: '', meta: '', markdown: '# ' } })); if (r) { reload(); setOpen(r.item) } }}>New article</button></>}>
      <PageState loading={loading} error={error}>
        <Table rows={data?.items} onRow={setOpen} cols={[{ k: 'title', l: 'Title' }, { k: 'kw', l: 'Keyword', render: (r) => r.data?.keyword }, { k: 'score', l: 'On-page', n: 1, render: (r) => <Pill c={r.score >= 85 ? 'good' : 'warn'}>{r.score ?? 0}%</Pill> }, { k: 'doc', l: 'Doctor', render: (r) => (r.data?.doctorApproved ? <Pill c="good">Approved</Pill> : <Pill c="warn">Pending</Pill>) }, { k: 'status', l: 'Status' }, { k: 'ai', l: '', render: (r) => r.data?.aiWritten && <Pill c="acc">AI</Pill> }]} />
      </PageState>
      {open && (
        <Drawer title={open.title} onClose={() => setOpen(null)} actions={<Ring p={open.score || 0} size={44} />}>
          <fieldset className="fgrid permission-fields" disabled={!edit}>
            <Field f={{ k: 'title', l: 'Title (30 to 60 characters)', full: 1 }} value={open.title} onChange={(k, v) => setOpen((o) => ({ ...o, title: v }))} />
            <Field f={{ k: 'keyword', l: 'Keyword' }} value={open.data?.keyword} onChange={(k, v) => setOpen((o) => ({ ...o, data: { ...o.data, keyword: v } }))} />
            <Field f={{ k: 'status', l: 'Status', t: 'sel', req: 1, o: approve || open.status === 'Published' ? ['Draft', 'In review', 'Published'] : ['Draft', 'In review'] }} value={open.status} onChange={(k, v) => setOpen((o) => ({ ...o, status: v }))} />
            <Field f={{ k: 'meta', l: 'Meta description (120 to 155)', t: 'area' }} value={open.data?.meta} onChange={(k, v) => setOpen((o) => ({ ...o, data: { ...o.data, meta: v } }))} />
            <Field f={{ k: 'markdown', l: 'Markdown', t: 'area' }} value={open.data?.markdown} onChange={(k, v) => setOpen((o) => ({ ...o, data: { ...o.data, markdown: v } }))} />
          </fieldset>
          {open.data?.claims?.length > 0 && <div className="note bad">{open.data.claims.map((c) => <div key={c.label}>{c.matches.join(', ')}: {c.reason}</div>)}</div>}
          <Card title="On-page check">{(open.data?.onPage || []).map((c) => <div key={c.text} className="row sm"><span>{c.ok ? '✅' : '❌'}</span>{c.text}</div>)}</Card>
          <div className="row end">
            {edit && approve && user.role === 'med' && <button className="btn" onClick={() => save(open, { doctorApproved: true })}>Doctor approves</button>}
            {edit && <button className="btn pri" onClick={() => save(open)}>Save and re-check</button>}
          </div>
        </Drawer>
      )}
      {ai && (
        <FormModal title="Draft an article with Claude" initial={{}} onClose={() => setAi(false)} note="Facts must come from trusted sources; the doctor reviews before publishing."
          onSubmit={async (v) => { const r = await api.post('/seo/article/ai', { ...v, faqs: String(v.faqs || '').split('\n').filter(Boolean), links: String(v.links || '').split(',').map((s) => s.trim()).filter(Boolean) }); reload(); setOpen(r.item) }}
          fields={[{ k: 'keyword', l: 'Keyword', full: 1 }, { k: 'intent', l: 'Intent', t: 'sel', o: ['Local', 'Commercial', 'Info'] }, { k: 'outline', l: 'Outline', t: 'area' }, { k: 'faqs', l: 'FAQ questions (one per line)', t: 'area' }, { k: 'links', l: 'Internal link targets (comma separated, e.g. /autism-treatment)', full: 1 }]} />
      )}
    </Card>
  )
}

export default function SeoCommand({ embeddedTab }) {
  const { can } = useAuth()
  const [selected, setTab] = useState('kw')
  const tab = embeddedTab || selected
  const edit = can('seo', 'e')
  const dataCol = (k, l) => ({ k, l, render: (r) => r.data?.[k] })
  return (
    <>
      {!embeddedTab && <Tabs value={tab} onChange={setTab} tabs={[['kw', 'Keyword bank'], ['opp', 'Opportunities'], ['art', 'Articles'], ['pages', 'Page reviews'], ['links', 'Backlinks'], ['gbp', 'Google Business'], ['comp', 'Competitors'], ['report', 'Weekly report']]} />}
      {tab === 'kw' && <Keywords />}
      {tab === 'opp' && <Opportunities />}
      {tab === 'art' && <Articles />}
      {tab === 'pages' && (
        <CrudList title="Page reviews" sub="Score = ticked checks ÷ 12. Every page is reviewed every 90 days." path="/seo/items/page_review" canEdit={edit} canDelete={false}
          cols={[{ k: 'url', l: 'URL' }, dataCol('keyword', 'Keyword'), { k: 'score', l: 'Score', n: 1, render: (r) => `${r.score ?? 0}%` }, { k: 'date', l: 'Reviewed', render: (r) => fmtD(r.date) }]}
          toForm={(r) => ({ ...r, ...Object.fromEntries(PAGE_CHECKS.map((c) => [c, !!r.data?.checks?.[c]])), keyword: r.data?.keyword, pagespeed: r.data?.pagespeed, notes: r.data?.notes })}
          fromForm={(v) => ({ url: v.url, title: v.url, data: { keyword: v.keyword, pagespeed: v.pagespeed, notes: v.notes, checks: Object.fromEntries(PAGE_CHECKS.map((c) => [c, !!v[c]])) } })}
          fields={[{ k: 'url', l: 'URL', t: 'url', full: 1 }, { k: 'keyword', l: 'Primary keyword' }, { k: 'pagespeed', l: 'PageSpeed (mobile)', t: 'number' }, ...PAGE_CHECKS.map((c) => ({ k: c, l: c, t: 'check' })), { k: 'notes', l: 'Notes', t: 'area' }]} />
      )}
      {tab === 'links' && (
        <CrudList title="Backlinks and citations" sub="8 to 12 a month. Live links are re-checked weekly." path="/seo/items/backlink" canEdit={edit} canDelete={false}
          cols={[{ k: 'title', l: 'Site' }, dataCol('type', 'Type'), { k: 'status', l: 'Status', render: (r) => <Pill c={r.status === 'live' ? 'good' : ''}>{r.status}</Pill> }, { k: 'url', l: 'URL' }, dataCol('authority', 'Authority')]}
          defaults={{ status: 'planned' }} toForm={(r) => ({ ...r, ...r.data })} fromForm={(v) => ({ title: v.title, url: v.url, status: v.status, data: { site: v.title, type: v.type, authority: v.authority, follow: v.follow } })}
          fields={[{ k: 'title', l: 'Site', full: 1 }, { k: 'type', l: 'Type', t: 'sel', o: ['Directory', 'Media', 'Parenting site', 'Guest post', 'Citation'] }, { k: 'status', l: 'Status', t: 'sel', req: 1, o: ['planned', 'outreach sent', 'live', 'rejected'] }, { k: 'url', l: 'Link URL', t: 'url', full: 1 }, { k: 'authority', l: 'Authority', t: 'number' }, { k: 'follow', l: 'Follow link', t: 'check' }]} />
      )}
      {tab === 'gbp' && (
        <CrudList title="Google Business action log" sub="Two actions a day. Weekly views, calls and directions come from the Business Profile API." path="/seo/items/gbp_action" canEdit={edit} canDelete={false}
          cols={[{ k: 'date', l: 'Date', render: (r) => fmtD(r.date) }, { k: 'title', l: 'Action' }, dataCol('note', 'Note')]}
          toForm={(r) => ({ ...r, note: r.data?.note })} fromForm={(v) => ({ title: v.title, data: { note: v.note } })}
          fields={[{ k: 'title', l: 'Action', t: 'sel', req: 1, o: ['Post', 'Review reply', 'Q and A', 'Photo', 'Offer', 'Info update'] }, { k: 'note', l: 'Note', t: 'area' }]} />
      )}
      {tab === 'comp' && (
        <CrudList title="Competitors" sub="Reviewed monthly" path="/seo/items/competitor" canEdit={edit}
          cols={[{ k: 'title', l: 'Name' }, dataCol('strength', 'What they do well'), dataCol('gap', 'Their gap'), dataCol('keywords', 'Keywords where they beat us')]}
          toForm={(r) => ({ ...r, ...r.data })} fromForm={(v) => ({ title: v.title, data: { strength: v.strength, gap: v.gap, keywords: v.keywords } })}
          fields={[{ k: 'title', l: 'Name', full: 1 }, { k: 'strength', l: 'What they do well', t: 'area' }, { k: 'gap', l: 'Their gap', t: 'area' }, { k: 'keywords', l: 'Keywords where they beat us', t: 'area' }]} />
      )}
      {tab === 'report' && (
        <CrudList title="Weekly SEO report (Friday)" sub="Numbers prefilled from Search Console; add wins, problems and next focus." path="/seo/items/report" canEdit={edit}
          cols={[{ k: 'week', l: 'Week', render: (r) => fmtD(r.week) }, dataCol('wins', 'Wins'), dataCol('problems', 'Problems'), dataCol('next', 'Next focus')]}
          toForm={(r) => ({ ...r, ...r.data })} fromForm={(v) => ({ week: v.week, title: `Week ${v.week}`, data: { wins: v.wins, problems: v.problems, next: v.next } })}
          fields={[{ k: 'week', l: 'Week (Monday)', t: 'date' }, { k: 'wins', l: 'Wins', t: 'area' }, { k: 'problems', l: 'Problems', t: 'area' }, { k: 'next', l: 'Next focus', t: 'area' }]} />
      )}
    </>
  )
}
