import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Drawer, Field, fmtD, fmtDT, FORMAT_LABEL, go, PageState, Pill, PLATFORM_LABEL, PROD_LABEL, ROLE_LABEL } from './ui.jsx'

const PILLARS = ['Education', 'Parent guidance', 'Neuro-Ayurveda explained', 'Patient stories', 'Doctor authority', 'Myths vs facts', 'Behind the clinic']
const FUNNEL = ['Awareness', 'Consideration', 'Engagement', 'Decision', 'Retention']
const STEP_LABEL = { topic: 'Topic', kw: 'Keywords', script: 'Script', sappr: 'Script approval', shoot: 'Shoot', make: 'Make video', design: 'Design', edit: 'Edit', final: 'Final approval', sched: 'Schedule', posted: 'Posted' }

// Fields each step must save (spec §7.5 "Must be saved to complete").
const STEP_FIELDS = {
  topic: [{ k: 'title', l: 'Title', full: 1 }, { k: 'pillar', l: 'Pillar', t: 'sel', o: PILLARS }, { k: 'funnel', l: 'Funnel stage', t: 'sel', o: FUNNEL }, { k: 'brief', l: 'Brief (angle and hook idea)', t: 'area' }, { k: 'doctorReview', l: 'Doctor must review the script', t: 'check' }],
  kw: [{ k: 'kw.primary', l: 'Primary keyword' }, { k: 'kw.intent', l: 'Intent', t: 'sel', o: ['Local', 'Commercial', 'Info'] }, { k: 'kw.secondary', l: 'Secondary keywords (comma separated)', full: 1 }, { k: 'kw.hashtags', l: '3 to 5 hashtags (Instagram / Facebook)', full: 1 }, { k: 'kw.searchTitle', l: 'Search title under 60 characters (YouTube / web)', full: 1 }, { k: 'kw.notes', l: 'Notes', t: 'area' }],
  script: [{ k: 'scriptLink', l: 'Script link (or use a Studio piece)', t: 'url', full: 1 }],
  shoot: [{ k: 'w.orientation', l: 'Orientation', t: 'sel', o: ['9:16 vertical', '16:9 horizontal', '4:5'] }, { k: 'w.place', l: 'Place' }, { k: 'w.outfit', l: 'Outfit' }, { k: 'w.minutes', l: 'Estimated minutes', t: 'number' }, { k: 'w.lines', l: "Doctor's lines", t: 'area' }, { k: 'w.shotList', l: 'Shot list', t: 'area' }, { k: 'w.broll', l: 'B-roll', t: 'area' }, { k: 'w.hookTakes', l: 'Hook takes', t: 'area' }, { k: 'f.raw', l: 'Raw footage link', t: 'url', full: 1 }],
  make: [{ k: 'f.final', l: 'Final video link', t: 'url', full: 1 }, { k: 'w.duration', l: 'Duration (seconds)', t: 'number' }, { k: 'w.captions', l: 'Captions burned in', t: 'check' }],
  design: [{ k: 'f.source', l: 'Editable source file link', t: 'url', full: 1 }, { k: 'f.final', l: 'Final export link', t: 'url', full: 1 }, { k: 'w.size', l: 'Size' }, { k: 'w.altText', l: 'Alt text', t: 'area' }],
  edit: [{ k: 'f.final', l: 'Final file link', t: 'url', full: 1 }, { k: 'w.duration', l: 'Duration (seconds)', t: 'number' }, { k: 'w.versions', l: 'Versions (e.g. 4:5, 9:16)' }, { k: 'w.music', l: 'Music' }, { k: 'w.captions', l: 'Captions burned in', t: 'check' }, { k: 'f.thumbA', l: 'Thumbnail A (YouTube long)', t: 'url', full: 1 }, { k: 'f.thumbB', l: 'Thumbnail B (YouTube long)', t: 'url', full: 1 }],
  sched: [{ k: 's.date', l: 'Posting date', t: 'date' }, { k: 's.tool', l: 'Tool used', t: 'sel', o: ['Meta Business Suite', 'YouTube Studio', 'Google Business', 'Website', 'WhatsApp'] }, { k: 's.caption', l: 'Final caption', t: 'area' }, { k: 's.cover', l: 'Cover', full: 1 }],
  posted: [{ k: 'f.live', l: 'Live link', t: 'url', full: 1 }],
}

const readForm = (it) => {
  const v = { title: it.title, pillar: it.pillar, funnel: it.funnel, brief: it.brief, doctorReview: it.doctorReview, scriptLink: it.scriptLink }
  const k = it.keyword || {}
  Object.assign(v, { 'kw.primary': k.primary, 'kw.intent': k.intent, 'kw.secondary': (k.secondary || []).join(', '), 'kw.hashtags': (k.hashtags || []).join(', '), 'kw.searchTitle': k.searchTitle, 'kw.notes': k.notes })
  Object.entries(it.files || {}).forEach(([x, y]) => (v[`f.${x}`] = y))
  Object.entries(it.work?.[it.stage] || {}).forEach(([x, y]) => (v[`w.${x}`] = y))
  Object.entries(it.schedule || {}).forEach(([x, y]) => (v[`s.${x}`] = y))
  return v
}
const toBody = (v, step) => {
  const b = { files: {}, work: {}, schedule: {}, keyword: {} }
  for (const [k, x] of Object.entries(v)) {
    if (k.startsWith('f.')) b.files[k.slice(2)] = x
    else if (k.startsWith('w.')) b.work[k.slice(2)] = x
    else if (k.startsWith('s.')) b.schedule[k.slice(2)] = x
    else if (k.startsWith('kw.')) b.keyword[k.slice(3)] = x
    else b[k] = x
  }
  if (step !== 'kw') delete b.keyword
  return b
}

export default function ContentItemDrawer({ id, onClose, onChanged }) {
  const { user, can } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [v, setV] = useState({})
  const [ticks, setTicks] = useState([])
  const [back, setBack] = useState({ to: '', reason: '' })
  const [thumb, setThumb] = useState('')
  const [res, setRes] = useState({})

  const load = async () => {
    try {
      const d = await api.get(`/content/items/${id}`)
      setData(d)
      setV(readForm(d.item))
      setTicks(d.item.checklist?.[d.item.stage] || [])
      setRes(d.item.results || {})
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const it = data?.item
  const step = it?.stage
  const boss = ['owner', 'head'].includes(user.role)
  const mine = it && (boss || it.owner === user.role) && ['cprod', 'cplan', 'rdesk', 'wdesk'].some((page) => can(page, 'e'))
  const canApprove = it && ['cprod', 'approve', 'rdesk'].some((page) => can(page, 'a')) &&
    (it.owner === user.role || (boss && it.owner === 'head')) && String(it.author) !== String(user._id)
  const canRecordResults = ['cprod', 'orgeng', 'rdesk'].some((page) => can(page, 'e'))
  const changed = () => {
    load()
    onChanged?.()
  }
  const body = () => ({ ...toBody(v, step), checklist: ticks })

  const save = async () => (await act(() => api.patch(`/content/items/${id}`, body()), 'Saved')) && changed()
  const complete = async () => (await act(() => api.post(`/content/items/${id}/complete`, body()), `${STEP_LABEL[step]} done — handed on`)) && changed()
  const approve = async () => (await act(() => api.post(`/content/items/${id}/approve`, { thumbChoice: thumb }), 'Approved')) && changed()
  const sendBack = async () => (await act(() => api.post(`/content/items/${id}/sendback`, back), 'Sent back')) && changed()
  const openStudio = async () => {
    if (it.studioPiece) return go('wdesk', { piece: it.studioPiece._id || it.studioPiece })
    const r = await act(() => api.post('/studio', { contentItem: id }))
    if (r) go('wdesk', { piece: r.item._id })
  }
  const saveResults = async () => (await act(() => api.post(`/content/items/${id}/results`, res), 'Results saved')) && changed()

  return (
    <Drawer title={it ? it.title || '(topic not filled)' : 'Piece'} onClose={onClose}>
      <PageState loading={!data && !error} error={error}>
        {it && (
          <>
            <div className="row">
              {it.lane === 'fast' && <Pill c="acc">⚡ Fast lane</Pill>}
              <Pill>{PLATFORM_LABEL[it.platform] || it.platform}</Pill>
              <Pill>{FORMAT_LABEL[it.format] || it.format}</Pill>
              <Pill>{PROD_LABEL[it.productionType]}</Pill>
              <Pill c="info">Posts {fmtD(it.postDate)}</Pill>
              {it.doctorReview && <Pill c="warn">Doctor review</Pill>}
            </div>
            <div className="steps">
              {it.route.map((s) => (
                <span key={s} className={`s ${it.done?.[s] ? 'done' : ''} ${s === step ? 'cur' : ''}`} title={`Due ${it.deadlines?.[s] || ''}`}>
                  {STEP_LABEL[s]} · {fmtD(it.deadlines?.[s])}
                </span>
              ))}
              {step === 'done' && <span className="s done">Posted ✓</span>}
            </div>
            {step !== 'done' && (
              <div className={`sev ${it.overdue ? 'bad' : 'info'}`}>
                <div>
                  <b>Now: {STEP_LABEL[step]} — owner {ROLE_LABEL[it.owner]}</b>
                  <span className="sm">Due {fmtD(it.deadline)}{it.overdue ? ' (overdue)' : ''}. {mine ? 'This step is yours.' : 'You can view this piece; the owner completes the step.'}</span>
                </div>
              </div>
            )}
            {it.sendBacks?.length > 0 && it.sendBacks[it.sendBacks.length - 1].to === step && <div className="note bad"><b>Sent back:</b> {it.sendBacks[it.sendBacks.length - 1].reason}</div>}

            {STEP_FIELDS[step] && (
              <div className="card">
                <div className="hd"><h3>Work card: {STEP_LABEL[step]}</h3></div>
                <fieldset className="fgrid permission-fields" disabled={!mine}>
                  {STEP_FIELDS[step].map((f) => <Field key={f.k} f={f} value={v[f.k]} onChange={(k, x) => setV((o) => ({ ...o, [k]: x }))} />)}
                </fieldset>
                {step === 'script' && can('wdesk') && (it.studioPiece || can('wdesk', 'e')) && (
                  <div className="row" style={{ marginTop: 10 }}>
                    <button className="btn ai" onClick={openStudio}>{it.studioPiece ? 'Open Studio piece' : 'Write in Studio (8 steps)'}</button>
                    {it.studioPiece?.status && <Pill c={it.studioPiece.status === 'Approved' ? 'good' : 'info'}>{it.studioPiece.status} · quality {it.studioPiece.quality?.score ?? '–'}%</Pill>}
                  </div>
                )}
              </div>
            )}

            {data.rules?.length > 0 && step !== 'done' && !['sappr', 'final'].includes(step) && (
              <div className="card">
                <div className="hd"><h3>Platform checklist</h3><span className="sub">Required items block completion</span></div>
                {data.rules.map((r) => (
                  <label key={r._id} className={`chk ${ticks.includes(r._id) ? 'done' : ''}`}>
                    <input type="checkbox" checked={ticks.includes(r._id)} onChange={(e) => setTicks((t) => (e.target.checked ? [...t, r._id] : t.filter((x) => x !== r._id)))} disabled={!mine} />
                    <div className="t">{r.text} {r.required && <Pill c="warn">Required</Pill>}</div>
                  </label>
                ))}
              </div>
            )}

            {mine && STEP_FIELDS[step] && (
              <div className="row end">
                <button className="btn" onClick={save}>Save draft</button>
                <button className="btn pri" onClick={complete}>Complete {STEP_LABEL[step]}</button>
              </div>
            )}

            {['sappr', 'final'].includes(step) && (
              <div className="card">
                <div className="hd"><h3>{STEP_LABEL[step]}</h3></div>
                <div className="stack">
                  {it.scriptLink && <a href={it.scriptLink} target="_blank" rel="noreferrer">Open script</a>}
                  {it.files?.final && <a href={it.files.final} target="_blank" rel="noreferrer">Open final file</a>}
                  {canApprove && step === 'final' && it.format === 'youtube' && (
                    <div className="row">
                      <b>Thumbnail:</b>
                      {['A', 'B'].map((t) => <label key={t} className="row"><input type="radio" name="thumb" checked={thumb === t} onChange={() => setThumb(t)} /> {t} {it.files?.[`thumb${t}`] && <a href={it.files[`thumb${t}`]} target="_blank" rel="noreferrer">view</a>}</label>)}
                    </div>
                  )}
                  {canApprove && (
                    <>
                      <div className="row"><button className="btn pri" onClick={approve}>Approve</button></div>
                      <div className="fgrid">
                        <Field f={{ k: 'to', l: 'Send back to', t: 'sel', o: it.route.slice(0, it.route.indexOf(step)).map((s) => [s, STEP_LABEL[s]]) }} value={back.to} onChange={(k, x) => setBack((b) => ({ ...b, to: x }))} />
                        <Field f={{ k: 'reason', l: 'Reason (at least 10 characters)', t: 'area' }} value={back.reason} onChange={(k, x) => setBack((b) => ({ ...b, reason: x }))} />
                      </div>
                      <div className="row end"><button className="btn" style={{ color: 'var(--bad)' }} onClick={sendBack} disabled={!back.to}>Send back</button></div>
                    </>
                  )}
                </div>
              </div>
            )}

            {step === 'done' && (
              <div className="card">
                <div className="hd"><h3>Results after 7 days</h3>{it.verdict?.code && <Pill c="acc">{it.verdict.code}</Pill>}</div>
                {it.files?.live && <p className="sm"><a href={it.files.live} target="_blank" rel="noreferrer">Live post</a></p>}
                {it.verdict?.action && <div className="note" style={{ marginBottom: 10 }}>{it.verdict.action}</div>}
                <fieldset className="fgrid permission-fields" disabled={!canRecordResults}>
                  {['reach', 'likes', 'comments', 'saves', 'shares', 'follows', 'dms', 'leads', 'watchPct'].map((k) => <Field key={k} f={{ k, l: k === 'dms' ? 'DMs (typed)' : k === 'watchPct' ? 'Watch %' : k[0].toUpperCase() + k.slice(1), t: 'number' }} value={res[k]} onChange={(a, x) => setRes((r) => ({ ...r, [a]: x }))} />)}
                </fieldset>
                {canRecordResults && <div className="row end" style={{ marginTop: 10 }}><button className="btn pri" onClick={saveResults}>Save results</button></div>}
              </div>
            )}

            <details className="acc-i">
              <summary>History ({it.log?.length || 0})</summary>
              <div className="stack sm">
                {(it.log || []).slice().reverse().map((l, i) => <div key={i}><b>{fmtDT(l.at)}</b> · {l.byName || ''} · {STEP_LABEL[l.step] || l.step}: {l.action}</div>)}
              </div>
            </details>
            {boss && mine && (
              <div className="row">
                <Field f={{ k: 'postDate', l: 'Move posting date', t: 'date' }} value={v.postDate || it.postDate} onChange={(k, x) => setV((o) => ({ ...o, postDate: x }))} />
                <button className="btn sm" onClick={async () => (await act(() => api.patch(`/content/items/${id}`, { postDate: v.postDate }), 'Date moved; deadlines recalculated')) && changed()}>Apply</button>
              </div>
            )}
          </>
        )}
      </PageState>
    </Drawer>
  )
}
