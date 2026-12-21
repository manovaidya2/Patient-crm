import { useState } from 'react'
import { api } from '../api/client.js'
import ContentItemDrawer from '../components/ContentItemDrawer.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Card, Field, fmtD, FORMAT_LABEL, FormModal, go, Modal, nextMonth, PageState, Pill, PLATFORM_LABEL, PROD_LABEL, Table, toast, todayIST, useApi, useRoute } from '../components/ui.jsx'

const PILLARS = ['Education', 'Parent guidance', 'Neuro-Ayurveda explained', 'Patient stories', 'Doctor authority', 'Myths vs facts', 'Behind the clinic']
const FUNNEL = ['Awareness', 'Consideration', 'Engagement', 'Decision', 'Retention']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function TopicRow({ it, canEdit, onSaved }) {
  const [v, setV] = useState({ title: it.title, pillar: it.pillar, funnel: it.funnel, brief: it.brief })
  const dirty = ['title', 'pillar', 'funnel', 'brief'].some((k) => (v[k] || '') !== (it[k] || ''))
  const set = (k, x) => setV((o) => ({ ...o, [k]: x }))
  if (!canEdit || it.stage !== 'topic') return null
  return (
    <div className="row" style={{ alignItems: 'flex-end' }}>
      <input style={{ flex: 2, minWidth: 200 }} placeholder="Topic" value={v.title || ''} onChange={(e) => set('title', e.target.value)} />
      <select value={v.pillar || ''} onChange={(e) => set('pillar', e.target.value)}><option value="">Pillar</option>{PILLARS.map((p) => <option key={p}>{p}</option>)}</select>
      <select value={v.funnel || ''} onChange={(e) => set('funnel', e.target.value)}><option value="">Funnel</option>{FUNNEL.map((p) => <option key={p}>{p}</option>)}</select>
      <input style={{ flex: 2, minWidth: 200 }} placeholder="Brief: angle and hook idea" value={v.brief || ''} onChange={(e) => set('brief', e.target.value)} />
      <button className="btn sm pri" disabled={!dirty} onClick={async () => (await act(() => api.patch(`/content/items/${it._id}`, v), 'Topic saved')) && onSaved()}>Save</button>
    </div>
  )
}

export default function ContentPlan() {
  const { user, can } = useAuth()
  const { params } = useRoute()
  const [month, setMonth] = useState(params.month || nextMonth(todayIST().slice(0, 7)))
  const { data, loading, error, reload } = useApi(`/content/plan/${month}`)
  const [strategy, setStrategy] = useState(false)
  const [templateDraft, setTemplateDraft] = useState(undefined)
  const [ai, setAi] = useState(null)
  const boss = ['owner', 'head'].includes(user.role) && can('cplan', 'e')
  const writer = (user.role === 'writer' || boss) && can('cplan', 'e')
  const plan = data?.plan
  const initialSlots = plan?.slotTemplate?.length ? plan.slotTemplate : [{ platform: 'ig', format: 'reel', productionType: 'doctor', weekdays: [1, 3, 5] }]
  const tpl = templateDraft === undefined && boss && data && params.tab === 'template' ? initialSlots : templateDraft
  const setTpl = update => setTemplateDraft(current => typeof update === 'function' ? update(current ?? initialSlots) : update)

  const approve = async (confirmEmpty) => {
    try {
      const r = await api.post(`/content/plan/${month}/approve`, { confirmEmpty })
      toast(`Plan approved: ${r.moved} pieces moved to Keywords`)
      reload()
    } catch (e) {
      if (e.status === 409 && window.confirm(`${e.message}`)) return approve(true)
      toast(e.message, 'error')
    }
  }
  const fillAi = async () => {
    const r = await act(() => api.post(`/work/ai/topics/${month}`))
    if (r) setAi(r.proposals.map((p) => ({ ...p, keep: p.claimOk })))
  }
  const keepAi = async () => {
    let n = 0
    for (const p of ai.filter((x) => x.keep)) if (await act(() => api.patch(`/content/items/${p.id}`, { title: p.title, pillar: p.pillar, funnel: p.funnel, brief: p.brief }))) n++
    toast(`${n} topics saved`)
    setAi(null)
    reload()
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <label className="sel">Month <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
        {plan && <Pill c={plan.status === 'Approved' ? 'good' : 'warn'}>{plan.status}</Pill>}
        <div style={{ flex: 1 }} />
        {boss && <button className="btn" onClick={() => setStrategy(true)}>Strategy & rhythm</button>}
        {boss && <button className="btn" onClick={() => setTpl(initialSlots)}>Slot template</button>}
        {writer && !data?.items?.length && <button className="btn pri" onClick={async () => (await act(() => api.post(`/content/plan/${month}/slots`), 'Slots created')) && reload()}>Create slots</button>}
        {writer && data?.empty > 0 && can('wdesk', 'e') && <button className="btn ai" onClick={fillAi}>✦ Autopilot: fill topics</button>}
        {boss && (can('cplan', 'a') || can('approve', 'a')) && data?.items?.length > 0 && plan?.status !== 'Approved' && <button className="btn pri" onClick={() => approve(false)}>Approve plan</button>}
      </div>
      <PageState loading={loading} error={error}>
        {data && (
          <>
            <div className="grid g3">
              <Card title="Month strategy">
                {plan?.theme ? <div className="stack sm"><div><b>Theme:</b> {plan.theme}</div><div><b>Focus:</b> {plan.focus}</div><div><b>Goals:</b> {plan.goals}</div>{plan.campaigns && <div><b>Campaigns:</b> {plan.campaigns}</div>}{plan.specialDays && <div><b>Special days:</b> {plan.specialDays}</div>}</div> : <div className="empty">The Head records theme, focus, goals and campaigns on days 1 to 2.</div>}
              </Card>
              <Card title="Pillar mix">
                {PILLARS.map((p) => <div key={p} className="row sm" style={{ justifyContent: 'space-between' }}><span>{p}</span><b>{data.pillarMix[p] || 0}</b></div>)}
              </Card>
              <Card title="Funnel coverage">
                {FUNNEL.map((p) => <div key={p} className="row sm" style={{ justifyContent: 'space-between' }}><span>{p}</span><b>{data.funnelMix[p] || 0}</b></div>)}
                <p className="sub" style={{ marginTop: 8 }}>{data.empty} of {data.items.length} slots still empty (about 10% is fine for trends).</p>
              </Card>
            </div>
            <Card title={`Slots for ${month}`} sub="Day 3: create slots · Days 4–6: fill topics · By day 7: Head approves">
              {!data.items.length && <div className="empty">No slots yet. The Head sets the slot template; the writer presses “Create slots”.</div>}
              <div className="stack">
                {data.items.map((it) => (
                  <div key={it._id} className="kc">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <b onClick={() => go('cplan', { month, item: it._id })}>{fmtD(it.postDate)} · {PLATFORM_LABEL[it.platform]} · {FORMAT_LABEL[it.format] || it.format} · {PROD_LABEL[it.productionType]}</b>
                      <span className="row">{it.title && <span className="sm">{it.title}</span>}<Pill c={it.stage === 'topic' ? '' : 'info'}>{it.stageLabel}</Pill></span>
                    </div>
                    <TopicRow it={it} canEdit={writer} onSaved={reload} />
                  </div>
                ))}
              </div>
            </Card>
          </>
        )}
      </PageState>
      {params.item && <ContentItemDrawer id={params.item} onClose={() => go('cplan', { month })} onChanged={reload} />}
      {strategy && (
        <FormModal title={`Strategy for ${month}`} initial={plan || {}} onClose={() => setStrategy(false)} onSubmit={async (v) => { await api.put(`/content/plan/${month}`, v); reload() }}
          fields={[{ k: 'theme', l: 'Theme', full: 1 }, { k: 'focus', l: 'Focus audience', full: 1 }, { k: 'goals', l: 'Goals', t: 'area' }, { k: 'campaigns', l: 'Campaigns', t: 'area' }, { k: 'specialDays', l: 'Special days', t: 'area' }]} />
      )}
      {tpl && (
        <Modal title="Slot template: one line per recurring piece" onClose={() => setTpl(null)} wide>
          <div className="stack">
            {tpl.map((l, i) => (
              <div key={i} className="kc">
                <div className="fgrid">
                  <Field f={{ k: 'platform', l: 'Platform', t: 'sel', req: 1, o: Object.entries(PLATFORM_LABEL).slice(0, 6) }} value={l.platform} onChange={(k, x) => setTpl((t) => t.map((y, j) => (j === i ? { ...y, platform: x } : y)))} />
                  <Field f={{ k: 'format', l: 'Format', t: 'sel', req: 1, o: Object.entries(FORMAT_LABEL) }} value={l.format} onChange={(k, x) => setTpl((t) => t.map((y, j) => (j === i ? { ...y, format: x } : y)))} />
                  <Field f={{ k: 'productionType', l: 'Production type', t: 'sel', req: 1, o: Object.entries(PROD_LABEL) }} value={l.productionType} onChange={(k, x) => setTpl((t) => t.map((y, j) => (j === i ? { ...y, productionType: x } : y)))} />
                  <Field f={{ k: 'doctorReview', l: 'Doctor review', t: 'check' }} value={l.doctorReview} onChange={(k, x) => setTpl((t) => t.map((y, j) => (j === i ? { ...y, doctorReview: x } : y)))} />
                </div>
                <div className="row sm">{DAYS.map((d, di) => <label key={d} className="row"><input type="checkbox" checked={(l.weekdays || []).includes(di)} onChange={(e) => setTpl((t) => t.map((y, j) => (j === i ? { ...y, weekdays: e.target.checked ? [...(y.weekdays || []), di] : (y.weekdays || []).filter((w) => w !== di) } : y)))} />{d}</label>)}<button className="btn sm ghost" onClick={() => setTpl((t) => t.filter((_, j) => j !== i))}>Remove</button></div>
              </div>
            ))}
            <div className="row end">
              <button className="btn" onClick={() => setTpl((t) => [...t, { platform: 'ig', format: 'post', productionType: 'design', weekdays: [] }])}>Add line</button>
              <button className="btn pri" onClick={async () => (await act(() => api.put(`/content/plan/${month}`, { slotTemplate: tpl }), 'Template saved')) && (setTpl(null), reload())}>Save template</button>
            </div>
          </div>
        </Modal>
      )}
      {ai && (
        <Modal title="Autopilot topic proposals (not saved yet)" onClose={() => setAi(null)} wide>
          <p className="sub">Tick the ones to keep. Proposals with risky claim words are unticked.</p>
          <Table rows={ai} rowKey={(r) => r.id} cols={[{ k: 'keep', l: 'Keep', render: (r) => <input type="checkbox" checked={r.keep} onChange={(e) => setAi((a) => a.map((x) => (x.id === r.id ? { ...x, keep: e.target.checked } : x)))} /> }, { k: 'title', l: 'Topic', render: (r) => <>{r.title} {!r.claimOk && <Pill c="bad">Risky words</Pill>}</> }, { k: 'pillar', l: 'Pillar' }, { k: 'funnel', l: 'Funnel' }, { k: 'brief', l: 'Brief' }]} />
          <div className="row end"><button className="btn pri" onClick={keepAi}>Save ticked topics</button></div>
        </Modal>
      )}
    </>
  )
}
