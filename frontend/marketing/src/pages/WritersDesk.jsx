import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Card, Drawer, Field, fmtD, FORMAT_LABEL, FormModal, go, PageState, Pill, Ring, Table, Tabs, toast, useApi, useRoute } from '../components/ui.jsx'
import { queueCols } from './ContentProduction.jsx'

const STEPS = ['Brief', 'Research', 'Angle', 'Hooks', 'Structure', 'Draft', 'Self-check', 'Submit']
const SEGMENTS = [['S4', 'S4 Tried everything'], ['S3', 'S3 Therapy plateau'], ['S2', 'S2 Newly diagnosed'], ['S1', 'S1 Noticing signs'], ['S5', 'S5 ADHD / school concerns']]
const PILLARS = ['Education', 'Parent guidance', 'Neuro-Ayurveda explained', 'Patient stories', 'Doctor authority', 'Myths vs facts', 'Behind the clinic']
const FUNNEL = ['Awareness', 'Consideration', 'Engagement', 'Decision', 'Retention']
const STRUCTURE = {
  reel: ['Hook (first 3 seconds)', 'Problem', 'Insight', 'What to do', 'Call to action'],
  carousel: ['Slide 1 hook', 'Slides 2-5 points', 'Last slide call to action'],
  youtube: ['Hook', 'Promise', 'Chapters', 'Story / example', 'Call to action'],
  blog: ['H1', 'Intro (keyword in first 100 words)', 'H2 sections', 'FAQ', 'Call to action'],
  post: ['Hook line', 'Body', 'Call to action'],
  whatsapp: ['Greeting', 'One useful point', 'Call to action'],
  story: ['Frame 1', 'Frame 2', 'Poll / question'],
  gbp: ['Headline', 'Body', 'Booking call to action'],
}
const lines = (a) => (a || []).join('\n')
const unlines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean)

function Studio({ id, onClose, onChanged }) {
  const { user, can } = useAuth()
  const [p, setP] = useState(null)
  const [checks, setChecks] = useState([])
  const [err, setErr] = useState('')
  const [rules, setRules] = useState([])
  const [ticks, setTicks] = useState([])
  const [note, setNote] = useState('')
  useEffect(() => {
    let active = true
    api.get(`/studio/${id}`).then(d => {
      if (!active) return
      setP(d.item)
      setChecks(d.humanChecks)
      setRules(d.rules || [])
      setTicks([])
    }).catch(e => { if (active) setErr(e.message) })
    return () => { active = false }
  }, [id])
  if (!p) return <Drawer title="Studio" onClose={onClose}>{err ? <div className="note bad">{err}</div> : 'Loading…'}</Drawer>
  const author = String(p.author?._id || p.author) === String(user._id)
  const mine = can('wdesk', 'e') && (author || ['head', 'owner'].includes(user.role))
  const locked = ['In review', 'Approved'].includes(p.status) && !['head', 'owner'].includes(user.role)
  const set = (path, v) => setP((o) => {
    const n = structuredClone(o)
    const ks = path.split('.')
    let t = n
    ks.slice(0, -1).forEach((k) => (t = t[k] = t[k] || {}))
    t[ks[ks.length - 1]] = v
    return n
  })
  const save = async (extra = {}) => {
    const body = { brief: p.brief, research: p.research, angle: p.angle, hooks: p.hooks, chosenHook: p.chosenHook, structure: p.structure, draft: p.draft, caption: p.caption, hashtags: p.hashtags, meta: p.meta, humanChecks: p.humanChecks, ...extra }
    const r = await act(() => api.patch(`/studio/${id}`, body))
    if (r) setP({ ...r.item, author: p.author })
    return r
  }
  const moveTo = async (to) => {
    if (!locked && !(await save())) return
    try {
      const r = await api.post(`/studio/${id}/step`, { to })
      setP({ ...r.item, author: p.author })
      if (to === 8) setRules((await api.get(`/studio/${id}`)).rules || [])
    } catch (e) {
      toast(e.message, 'error')
    }
  }
  const submit = async () => {
    if (!(await save())) return
    const r = await act(() => api.post(`/studio/${id}/submit`, { checklist: ticks }), 'Submitted for review')
    if (r) {
      setP({ ...r.item, author: p.author })
      onChanged()
    }
  }
  const review = async (decision) => {
    const r = await act(() => api.post(`/studio/${id}/review`, { decision, note }), decision === 'approve' ? 'Approved' : 'Sent back to the writer')
    if (r) {
      setP({ ...r.item, author: p.author })
      onChanged()
    }
  }
  const aiWrite = async () => {
    const r = await act(() => api.post(`/studio/${id}/ai`), 'Claude drafted the piece. Read it fully before submitting.')
    if (r) setP({ ...r.item, author: p.author })
  }
  const f = p.brief?.format || 'reel'
  const q = p.quality || {}
  const reviewer = p.status === 'In review' && !author && ['head', 'owner', 'med'].includes(user.role) &&
    (can('wdesk', 'a') || can('approve', 'a'))

  return (
    <Drawer title={p.brief?.title || 'Untitled piece'} onClose={onClose} actions={<><Pill c={p.status === 'Approved' ? 'good' : p.status === 'Changes requested' ? 'bad' : 'info'}>{p.status}</Pill>{p.aiWritten && <Pill c="acc">AI-written: read fully</Pill>}</>}>
      <div className="steps">
        {STEPS.map((s, i) => <button key={s} className={`s ${i + 1 < p.step ? 'done' : ''} ${i + 1 === p.step ? 'cur' : ''}`} style={{ border: 0 }} disabled={!mine || locked} onClick={() => moveTo(i + 1)}>{i + 1}. {s}</button>)}
      </div>
      <div className="row"><Ring p={q.score || 0} /><div className="sub">Quality score: submit at 80% or more. {q.words !== undefined && `${q.words} words · similarity to closest past piece ${q.similarity}%`}</div>{mine && !locked && <button className="btn ai sm" onClick={aiWrite}>✦ Write with Claude</button>}</div>
      {(p.claimIssues || []).length > 0 && <div className="note bad">{p.claimIssues.map((c) => <div key={c.label}><b>{c.severity === 'block' ? 'Blocked' : 'Warning'}:</b> {c.matches.join(', ')} — {c.reason}</div>)}</div>}
      {p.reviewNotes?.length > 0 && <div className="note">{p.reviewNotes.map((n, i) => <div key={i}><b>Review note:</b> {n.note}</div>)}</div>}

      <fieldset disabled={locked || !mine} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
        {p.step === 1 && (
          <div className="fgrid">
            <Field f={{ k: 'title', l: 'Working title', full: 1 }} value={p.brief?.title} onChange={(k, v) => set('brief.title', v)} />
            <Field f={{ k: 'format', l: 'Format', t: 'sel', req: 1, o: Object.entries(FORMAT_LABEL) }} value={f} onChange={(k, v) => set('brief.format', v)} />
            <Field f={{ k: 'pillar', l: 'Pillar', t: 'sel', o: PILLARS }} value={p.brief?.pillar} onChange={(k, v) => set('brief.pillar', v)} />
            <Field f={{ k: 'segment', l: 'Segment', t: 'sel', o: SEGMENTS }} value={p.brief?.segment} onChange={(k, v) => set('brief.segment', v)} />
            <Field f={{ k: 'funnel', l: 'Funnel', t: 'sel', o: FUNNEL }} value={p.brief?.funnel} onChange={(k, v) => set('brief.funnel', v)} />
            <Field f={{ k: 'goal', l: 'Goal', full: 1 }} value={p.brief?.goal} onChange={(k, v) => set('brief.goal', v)} />
            <Field f={{ k: 'cta', l: 'Call to action', full: 1 }} value={p.brief?.cta} onChange={(k, v) => set('brief.cta', v)} />
            <Field f={{ k: 'kw', l: 'Primary keyword (blog / YouTube)' }} value={p.brief?.primaryKeyword} onChange={(k, v) => set('brief.primaryKeyword', v)} />
            <Field f={{ k: 'due', l: 'Due', t: 'date' }} value={p.brief?.due} onChange={(k, v) => set('brief.due', v)} />
            <Field f={{ k: 'dr', l: 'Doctor review needed', t: 'check' }} value={p.brief?.doctorReview} onChange={(k, v) => set('brief.doctorReview', v)} />
          </div>
        )}
        {p.step === 2 && (
          <div className="fgrid">
            <Field f={{ k: 'pains', l: 'Parent pains (one per line, at least 3)', t: 'area' }} value={lines(p.research?.pains)} onChange={(k, v) => set('research.pains', unlines(v))} />
            <Field f={{ k: 'refs', l: 'References (one per line: text | link), at least 2', t: 'area' }} value={(p.research?.refs || []).map((r) => `${r.text || ''} | ${r.link || ''}`).join('\n')} onChange={(k, v) => set('research.refs', unlines(v).map((l) => ({ text: l.split('|')[0]?.trim(), link: l.split('|')[1]?.trim() })))} />
            <Field f={{ k: 'keywords', l: 'Keywords (one per line, at least 3)', t: 'area' }} value={lines(p.research?.keywords)} onChange={(k, v) => set('research.keywords', unlines(v))} />
            <Field f={{ k: 'facts', l: 'Facts, each as “fact | source”', t: 'area' }} value={lines(p.research?.facts)} onChange={(k, v) => set('research.facts', unlines(v))} />
            <Field f={{ k: 'th', l: 'Trending hooks seen', t: 'area' }} value={lines(p.research?.trendingHooks)} onChange={(k, v) => set('research.trendingHooks', unlines(v))} />
          </div>
        )}
        {p.step === 3 && (
          <div className="fgrid">
            {[['insight', 'Insight'], ['gap', 'What others miss'], ['pov', 'Our point of view'], ['promise', 'Promise (no outcome claims)']].map(([k, l]) => <Field key={k} f={{ k, l, t: 'area' }} value={p.angle?.[k]} onChange={(a, v) => set(`angle.${k}`, v)} />)}
          </div>
        )}
        {p.step === 4 && (
          <div className="stack">
            {[0, 1, 2, 3, 4].map((i) => (
              <label key={i} className="row"><input type="radio" name="hook" checked={p.chosenHook === i} onChange={() => set('chosenHook', i)} /><input style={{ flex: 1 }} placeholder={`Hook option ${i + 1}`} value={p.hooks?.[i] || ''} onChange={(e) => { const h = [...(p.hooks || [])]; h[i] = e.target.value; set('hooks', h) }} /></label>
            ))}
            <p className="sub">Choose one. Reels, carousels and posts: at most 12 words.</p>
          </div>
        )}
        {p.step === 5 && (
          <div className="fgrid">
            {(STRUCTURE[f] || STRUCTURE.post).map((s) => <Field key={s} f={{ k: s, l: s, t: 'area' }} value={p.structure?.[s]} onChange={(k, v) => set('structure', { ...(p.structure || {}), [s]: v })} />)}
          </div>
        )}
        {p.step === 6 && (
          <div className="fgrid">
            <Field f={{ k: 'draft', l: `Draft (${q.words || 0} words)`, t: 'area' }} value={p.draft} onChange={(k, v) => set('draft', v)} />
            <Field f={{ k: 'caption', l: 'Caption', t: 'area' }} value={p.caption} onChange={(k, v) => set('caption', v)} />
            <Field f={{ k: 'hashtags', l: 'Hashtags (comma separated)', full: 1 }} value={(p.hashtags || []).join(', ')} onChange={(k, v) => set('hashtags', v.split(',').map((x) => x.trim()).filter(Boolean))} />
            {f === 'blog' && <>
              <Field f={{ k: 'mt', l: 'Meta title (under 60)', full: 1 }} value={p.meta?.title} onChange={(k, v) => set('meta.title', v)} />
              <Field f={{ k: 'md', l: 'Meta description (up to 155)', t: 'area' }} value={p.meta?.description} onChange={(k, v) => set('meta.description', v)} />
              <Field f={{ k: 'faq', l: 'FAQs (one per line, at least 3)', t: 'area' }} value={lines(p.meta?.faqs)} onChange={(k, v) => set('meta.faqs', unlines(v))} />
            </>}
          </div>
        )}
        {p.step === 7 && (
          <div className="grid g2">
            <Card title="Automatic checks">{(q.auto || []).map((c) => <div key={c.text} className="row sm"><span>{c.ok ? '✅' : '❌'}</span>{c.text}</div>)}</Card>
            <Card title="Human checks" sub={p.systemTicked ? 'Ticked by system' : 'Tick only what is true'}>
              {checks.map((c) => <label key={c} className="chk"><input type="checkbox" checked={!!p.humanChecks?.[c]} onChange={(e) => set('humanChecks', { ...(p.humanChecks || {}), [c]: e.target.checked })} /><div className="t">{c}</div></label>)}
            </Card>
          </div>
        )}
        {p.step === 8 && (
          <Card title="Submit: platform checklist for the script step">
            {rules.map((r) => <label key={r._id} className="chk"><input type="checkbox" checked={ticks.includes(r._id)} onChange={(e) => setTicks((t) => (e.target.checked ? [...t, r._id] : t.filter((x) => x !== r._id)))} /><div className="t">{r.text} {r.required && <Pill c="warn">Required</Pill>}</div></label>)}
            <div className="row end" style={{ marginTop: 10 }}><button className="btn pri" onClick={submit} type="button">Submit for review</button></div>
          </Card>
        )}
      </fieldset>
      {mine && !locked && p.step < 8 && (
        <div className="row end">
          <button className="btn" onClick={() => save().then((r) => r && toast('Saved'))}>Save</button>
          <button className="btn pri" onClick={() => moveTo(p.step + 1)}>Next: {STEPS[p.step]}</button>
        </div>
      )}
      {reviewer && (
        <Card title="Review">
          <pre className="md">{p.hooks?.[p.chosenHook]}{'\n\n'}{p.draft}</pre>
          <Field f={{ k: 'note', l: 'Notes (at least 10 characters to send back)', t: 'area' }} value={note} onChange={(k, v) => setNote(v)} />
          <div className="row end"><button className="btn" style={{ color: 'var(--bad)' }} onClick={() => review('changes')}>Request changes</button><button className="btn pri" onClick={() => review('approve')}>Approve</button></div>
        </Card>
      )}
    </Drawer>
  )
}

export default function WritersDesk() {
  const { user, can } = useAuth()
  const { params } = useRoute()
  const [tab, setTab] = useState('queue')
  const [create, setCreate] = useState(false)
  const pieces = useApi(`/studio${tab === 'review' ? '?status=In%20review' : user.role === 'writer' ? '?mine=true' : ''}`)
  const queue = useApi('/content/queue')
  return (
    <>
      <div className="row" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
        <div className="row">{can('cplan') && <button className="btn sm" onClick={() => go('cplan')}>Content Plan</button>}{can('lab') && <button className="btn sm" onClick={() => go('lab')}>Libraries & idea inbox</button>}</div>
        {can('wdesk', 'e') && <button className="btn pri" onClick={() => setCreate(true)}>New Studio piece</button>}
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[['queue', 'My queue'], ['pieces', 'Studio pieces'], ['review', 'In review']]} />
      {tab === 'queue' && (
        <PageState loading={queue.loading} error={queue.error}>
          <Card title="Pieces waiting for topic or script" sub="Open a piece at the Script step to write it in Studio">
            <Table rows={queue.data?.items} cols={queueCols} onRow={(r) => go('wdesk', { item: r._id })} empty="Nothing in your queue." />
          </Card>
        </PageState>
      )}
      {tab !== 'queue' && (
        <PageState loading={pieces.loading} error={pieces.error}>
          <Card>
            <Table rows={pieces.data?.items} onRow={(r) => go('wdesk', { piece: r._id })}
              cols={[{ k: 't', l: 'Title', render: (r) => r.brief?.title || '(untitled)' }, { k: 'f', l: 'Format', render: (r) => FORMAT_LABEL[r.brief?.format] }, { k: 'step', l: 'Step', render: (r) => `${r.step}. ${STEPS[r.step - 1]}` }, { k: 'q', l: 'Quality', render: (r) => (r.quality?.score !== undefined ? `${r.quality.score}%` : '–') }, { k: 'status', l: 'Status', render: (r) => <Pill c={r.status === 'Approved' ? 'good' : r.status === 'Changes requested' ? 'bad' : 'info'}>{r.status}</Pill> }, { k: 'due', l: 'Due', render: (r) => fmtD(r.brief?.due) }]} />
          </Card>
        </PageState>
      )}
      {params.piece && <Studio id={params.piece} onClose={() => go('wdesk')} onChanged={() => { pieces.reload(); queue.reload() }} />}
      {params.item && <ItemRedirect id={params.item} />}
      {create && can('wdesk', 'e') && (
        <FormModal title="New Studio piece" initial={{ format: 'reel' }} onClose={() => setCreate(false)} onSubmit={async (v) => { const r = await api.post('/studio', { brief: v }); pieces.reload(); go('wdesk', { piece: r.item._id }) }}
          fields={[{ k: 'title', l: 'Working title', full: 1 }, { k: 'format', l: 'Format', t: 'sel', req: 1, o: Object.entries(FORMAT_LABEL) }, { k: 'goal', l: 'Goal', full: 1 }]} />
      )}
    </>
  )
}

// Writer clicking a queue item at Script opens (or creates) its Studio piece; other steps open the work card.
function ItemRedirect({ id }) {
  useEffect(() => {
    api.get(`/content/items/${id}`).then(async (d) => {
      const it = d.item
      if (it.stage === 'script') {
        if (it.studioPiece) return go('wdesk', { piece: it.studioPiece._id || it.studioPiece })
        const r = await act(() => api.post('/studio', { contentItem: id }))
        if (r) return go('wdesk', { piece: r.item._id })
      }
      go('cprod', { item: id })
    }).catch((e) => toast(e.message, 'error'))
  }, [id])
  return null
}
