import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, addDays, Card, Drawer, Field, fmtD, FormModal, go, inr, Modal, num, PageState, pct, Pill, Table, Tabs, todayIST, toast, useApi, useRoute, VERDICT_TONE } from '../components/ui.jsx'

const STAGES = ['Idea', 'Brief', 'Script', 'Creative', 'Ready', 'Testing', 'Scaling', 'Stopped']
const SEGMENTS = [['S4', 'S4 Tried everything'], ['S3', 'S3 Therapy plateau'], ['S2', 'S2 Newly diagnosed'], ['S1', 'S1 Noticing signs'], ['S5', 'S5 ADHD / school']]
const monday = (d) => {
  const dt = new Date(`${d}T00:00:00Z`)
  return addDays(d, -((dt.getUTCDay() + 6) % 7))
}

function AdDrawer({ id, onClose, onChanged }) {
  const { user, can } = useAuth()
  const edit = can('adeng', 'e')
  const [ad, setAd] = useState(null)
  const [m, setM] = useState({ date: addDays(todayIST(), -1) })
  const [dec, setDec] = useState({})
  const [prop, setProp] = useState(false)
  const load = () => api.get(`/ads/${id}`).then((d) => setAd(d.item)).catch((e) => toast(e.message))
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  if (!ad) return <Drawer title="Ad" onClose={onClose}>Loading…</Drawer>
  const set = (k, v) => setAd((a) => ({ ...a, [k]: v }))
  const setCopy = (k, v) => setAd((a) => ({ ...a, copy: { ...(a.copy || {}), [k]: v } }))
  const setFiles = (k, v) => setAd((a) => ({ ...a, files: { ...(a.files || {}), [k]: v } }))
  const done = (r) => r && (load(), onChanged())
  const save = async () => done(await act(() => api.patch(`/ads/${id}`, { name: ad.name, segment: ad.segment, angle: ad.angle, format: ad.format, hookType: ad.hookType, variable: ad.variable, hypothesis: ad.hypothesis, budget: ad.budget, targetCpql: ad.targetCpql, provenWinner: ad.provenWinner, copy: ad.copy, files: ad.files, link: ad.link, doctorReview: ad.doctorReview, week: ad.week }), 'Saved'))
  const stage = async (s) => done(await act(() => api.post(`/ads/${id}/stage`, { stage: s }), `Moved to ${s}`))
  const boss = ['owner', 'head'].includes(user.role)
  const t = ad.totals || {}
  const v = ad.liveVerdict
  const aiCopy = async () => {
    const r = await act(() => api.post(`/work/ai/adcopy/${id}`, {}))
    if (r) {
      setAd((a) => ({ ...a, copy: { ...(a.copy || {}), ...r.copy } }))
      toast(r.note)
    }
  }
  return (
    <Drawer title={ad.name} onClose={onClose} actions={<Pill c="info">{ad.stage}</Pill>}>
      {v && <div className={`sev ${VERDICT_TONE[v.code] || 'info'}`}><div><b>Verdict: {v.code}</b><span className="sm">{v.reason} → {v.action}</span></div></div>}
      <div className="grid g4">
        {[['Spend', inr(t.spend)], ['CPQL', inr(t.cpql)], ['CPL', inr(t.cpl)], ['Hook rate', pct(t.hookRate, 1)], ['CTR', pct(t.ctr, 2)], ['Qualified rate', pct(t.qualRate)], ['Qualified', num(t.qualified)], ['Days', num(t.days)]].map(([l, x]) => <div key={l} className="card kpi"><div className="l">{l}</div><div className="v" style={{ fontSize: 20 }}>{x}</div></div>)}
      </div>
      <Card title="Brief">
        <fieldset className="fgrid permission-fields" disabled={!edit || user.role === 'writer'}>
          <Field f={{ k: 'name', l: 'Ad name (Month | Audience | Variable | Version)', full: 1 }} value={ad.name} onChange={set} />
          <Field f={{ k: 'segment', l: 'Segment', t: 'sel', o: SEGMENTS }} value={ad.segment} onChange={set} />
          <Field f={{ k: 'variable', l: 'Variable tested (one)' }} value={ad.variable} onChange={set} />
          <Field f={{ k: 'angle', l: 'Angle' }} value={ad.angle} onChange={set} />
          <Field f={{ k: 'format', l: 'Format' }} value={ad.format} onChange={set} />
          <Field f={{ k: 'hypothesis', l: 'Hypothesis (at least 15 characters)', t: 'area' }} value={ad.hypothesis} onChange={set} />
          <Field f={{ k: 'budget', l: 'Daily budget ₹', t: 'number' }} value={ad.budget} onChange={set} />
          <Field f={{ k: 'targetCpql', l: 'Target CPQL ₹', t: 'number' }} value={ad.targetCpql} onChange={set} />
          <Field f={{ k: 'week', l: 'Sprint week (Monday)', t: 'date' }} value={ad.week} onChange={set} />
          <Field f={{ k: 'doctorReview', l: 'Doctor must review copy', t: 'check' }} value={ad.doctorReview} onChange={set} />
          <Field f={{ k: 'provenWinner', l: 'Proven winner', t: 'check' }} value={ad.provenWinner} onChange={set} />
        </fieldset>
      </Card>
      <Card title="Copy" actions={edit && <button className="btn ai sm" onClick={aiCopy}>✦ Draft with Claude</button>} sub="Claim scanner blocks risky words; headline max 40 characters">
        <fieldset className="fgrid permission-fields" disabled={!edit}>
          {[['hook', 'Hook'], ['headline', 'Headline (≤ 40)'], ['button', 'Button']].map(([k, l]) => <Field key={k} f={{ k, l }} value={ad.copy?.[k]} onChange={setCopy} />)}
          <Field f={{ k: 'primary', l: 'Primary text', t: 'area' }} value={ad.copy?.primary} onChange={setCopy} />
          <Field f={{ k: 'script', l: 'Video script / design text', t: 'area' }} value={ad.copy?.script} onChange={setCopy} />
        </fieldset>
        <div className="row sm" style={{ marginTop: 8 }}>
          {ad.doctorReview && <Pill c={ad.medApproved?.at ? 'good' : 'warn'}>Medical {ad.medApproved?.at ? 'approved' : 'pending'}</Pill>}
          <Pill c={ad.headApproved?.at ? 'good' : 'warn'}>Head {ad.headApproved?.at ? 'approved' : 'pending'}</Pill>
          {(can('adeng', 'a') || can('approve', 'a')) && (user.role === 'med' || boss) && <button className="btn sm" onClick={async () => done(await act(() => api.post(`/ads/${id}/approve`), 'Approved'))}>Approve copy</button>}
        </div>
      </Card>
      <Card title="Files and launch">
        <fieldset className="fgrid permission-fields" disabled={!edit || user.role === 'writer'}>
          {[['raw', 'Raw footage'], ['final', 'Final video / design'], ['thumbA', 'Thumbnail A'], ['thumbB', 'Thumbnail B']].map(([k, l]) => <Field key={k} f={{ k, l, t: 'url' }} value={ad.files?.[k]} onChange={setFiles} />)}
          <Field f={{ k: 'link', l: 'Ad link (Ads Manager)', t: 'url', full: 1 }} value={ad.link} onChange={set} />
        </fieldset>
      </Card>
      {edit && <div className="row end"><button className="btn pri" onClick={save}>Save</button></div>}
      {edit && user.role !== 'writer' && user.role !== 'video' && (
        <div className="row">
          <span className="sub">Move to:</span>
          {STAGES.filter((s) => s !== ad.stage).map((s) => <button key={s} className="btn sm" onClick={() => stage(s)}>{s}</button>)}
        </div>
      )}
      {['Testing', 'Scaling'].includes(ad.stage) && (
        <Card title="Daily numbers" sub="Fetched every 3 hours in production; manual entry is the fallback">
          {edit && <div className="row">
            {[['date', 'Date', 'date'], ['spend', 'Spend'], ['impressions', 'Impr.'], ['views3s', '3s views'], ['clicks', 'Clicks'], ['leads', 'Leads'], ['qualified', 'Qualified'], ['frequency', 'Freq.']].map(([k, l, ty]) => <label key={k} className="sm" style={{ display: 'flex', flexDirection: 'column' }}>{l}<input type={ty || 'number'} value={m[k] ?? ''} onChange={(e) => setM((o) => ({ ...o, [k]: e.target.value }))} style={{ width: ty ? 140 : 80 }} /></label>)}
            <button className="btn sm pri" onClick={async () => done(await act(() => api.post(`/ads/${id}/metrics`, m), 'Numbers saved; verdict recalculated'))}>Add</button>
          </div>}
          <Table rows={[...(ad.metrics || [])].reverse()} rowKey={(r) => r.date} cols={['date', 'spend', 'impressions', 'views3s', 'clicks', 'leads', 'qualified', 'frequency'].map((k) => ({ k, l: k, n: k !== 'date' }))} />
          <div className="row" style={{ marginTop: 8 }}>
            {edit && <button className="btn sm" onClick={async () => done(await act(() => api.post(`/ads/${id}/day3`, {}), 'Day-3 read saved'))}>Save Day-3 read</button>}
            {edit && <button className="btn sm" onClick={() => setProp(true)}>Propose budget change</button>}
            {ad.day3?.at && <span className="sub">Day 3: spend {inr(ad.day3.spend)}, CPQL {inr(ad.day3.cpql)}, CTR {pct(ad.day3.ctr, 2)}</span>}
          </div>
        </Card>
      )}
      {boss && edit && ['Testing', 'Scaling'].includes(ad.stage) && (
        <Card title="Weekly decision (Monday)" sub="The one-line learning is mandatory">
          <div className="fgrid">
            <Field f={{ k: 'decision', l: 'Decision', t: 'sel', o: ['Scale up', 'Keep running', 'Iterate', 'Stop'] }} value={dec.decision} onChange={(k, x) => setDec((d) => ({ ...d, decision: x }))} />
            <Field f={{ k: 'learning', l: 'One-line learning', full: 1 }} value={dec.learning} onChange={(k, x) => setDec((d) => ({ ...d, learning: x }))} />
          </div>
          <div className="row end"><button className="btn pri" onClick={async () => done(await act(() => api.post(`/ads/${id}/decision`, dec), 'Decision saved'))}>Save decision</button></div>
        </Card>
      )}
      {ad.decision?.decision && <div className="note info"><b>Last decision ({fmtD(ad.decision.week)}):</b> {ad.decision.decision} — {ad.decision.learning}</div>}
      {prop && edit && (
        <FormModal title="Budget change proposal" initial={{ amount: ad.budget }} onClose={() => setProp(false)} onSubmit={(x) => api.post(`/ads/${id}/budget-proposal`, x).then(() => toast('Proposal sent for approval'))}
          note="The Head decides up to the approval limit; above it the Owner decides."
          fields={[{ k: 'amount', l: 'New daily budget ₹', t: 'number' }, { k: 'reason', l: 'Reason', t: 'area' }, { k: 'impact', l: 'Expected impact', t: 'area' }, { k: 'risk', l: 'Risk', t: 'area' }]} />
      )}
    </Drawer>
  )
}

export default function AdEngine() {
  const { can } = useAuth()
  const { params } = useRoute()
  const [tab, setTab] = useState(params.tab || 'pipeline')
  const { data, loading, error, reload } = useApi('/ads')
  const nextWeek = addDays(monday(todayIST()), 7)
  const plan = useApi(tab === 'plan' ? `/ads/plan-check?week=${nextWeek}` : null)
  const learn = useApi(tab === 'learn' ? '/work/library/adlearning' : null)
  const [add, setAdd] = useState(false)
  const [csv, setCsv] = useState(false)
  const ads = data?.items || []
  const live = ads.filter((a) => ['Testing', 'Scaling'].includes(a.stage))
  const decisions = live.filter((a) => ['Stop', 'Fix', 'Refresh', 'Scale'].includes(a.liveVerdict?.code))
  const open = (a) => go('adeng', { ad: a._id, tab })
  const liveCols = [
    { k: 'name', l: 'Ad' },
    { k: 'v', l: 'Verdict', render: (a) => (a.liveVerdict ? <Pill c={VERDICT_TONE[a.liveVerdict.code]}>{a.liveVerdict.code}</Pill> : '–') },
    { k: 'spend', l: 'Spend', n: 1, render: (a) => inr(a.totals.spend) },
    { k: 'q', l: 'Qualified', n: 1, render: (a) => num(a.totals.qualified) },
    { k: 'cpql', l: 'CPQL', n: 1, render: (a) => inr(a.totals.cpql) },
    { k: 'hr', l: 'Hook rate', n: 1, render: (a) => pct(a.totals.hookRate, 1) },
    { k: 'ctr', l: 'CTR', n: 1, render: (a) => pct(a.totals.ctr, 2) },
    { k: 'act', l: 'Recommended action', render: (a) => <span className="sm">{a.liveVerdict?.action}</span> },
  ]
  return (
    <>
      <div className="row" style={{ marginBottom: 12, justifyContent: 'flex-end' }}>
        {can('adeng', 'e') && <button className="btn" onClick={() => setCsv(true)}>Paste CSV</button>}
        {can('adeng', 'e') && <button className="btn pri" onClick={() => setAdd(true)}>New ad test</button>}
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[['pipeline', 'Pipeline'], ['monitor', 'Daily Monitor'], ['plan', 'Test Plan'], ['review', 'Weekly Review'], ['learn', 'Learnings']]} />
      <PageState loading={loading} error={error}>
        {tab === 'pipeline' && (
          <>
            {decisions.length > 0 && <Card title="Decisions for today" className="flat"><Table rows={decisions} cols={liveCols} onRow={open} /></Card>}
            <div className="kan" style={{ marginTop: 14 }}>
              {STAGES.map((s) => {
                const list = ads.filter((a) => a.stage === s)
                return (
                  <div key={s} className="col">
                    <h4>{s} <Pill>{list.length}</Pill></h4>
                    {list.map((a) => <div key={a._id} className="kc"><b onClick={() => open(a)}>{a.name}</b><span className="sub">{a.segment} · {a.variable || 'variable?'} · ₹{a.budget || 0}/day</span>{a.liveVerdict && <Pill c={VERDICT_TONE[a.liveVerdict.code]}>{a.liveVerdict.code}</Pill>}</div>)}
                  </div>
                )
              })}
            </div>
          </>
        )}
        {tab === 'monitor' && <Card title="Live ads: verdicts recalculate after every metrics sync" sub="Verdicts only recommend; they never change a live ad."><Table rows={live} cols={liveCols} onRow={open} empty="No ads in Testing or Scaling." /></Card>}
        {tab === 'plan' && (
          <PageState loading={plan.loading} error={plan.error}>
            {plan.data && (
              <div className="grid g21">
                <Card title={`Tests for the week of ${fmtD(plan.data.week)}`}>
                  <Table rows={ads.filter((a) => a.week === plan.data.week && a.stage !== 'Stopped')} onRow={open} cols={[{ k: 'name', l: 'Test' }, { k: 'segment', l: 'Segment' }, { k: 'variable', l: 'Variable' }, { k: 'hypothesis', l: 'Hypothesis' }, { k: 'budget', l: '₹/day', n: 1 }, { k: 'stage', l: 'Stage' }]} empty="No tests planned for next week yet (Tuesday: write 3 to 5 briefs)." />
                </Card>
                <Card title="Plan checks">{plan.data.checks.map((c) => <div key={c.text} className="row sm"><span>{c.ok ? '✅' : '❌'}</span>{c.text}</div>)}</Card>
              </div>
            )}
          </PageState>
        )}
        {tab === 'review' && <Card title="Weekly review: decide Scale up, Keep running, Iterate or Stop, with a one-line learning"><Table rows={live} onRow={open} cols={[...liveCols.slice(0, 5), { k: 'd', l: 'This week', render: (a) => (a.decision?.week === monday(todayIST()) ? <Pill c="good">{a.decision.decision}</Pill> : <Pill c="warn">Decide</Pill>) }]} /></Card>}
        {tab === 'learn' && <Card title="Ad learnings library"><Table rows={learn.data?.items} cols={[{ k: 'week', l: 'Week', render: (r) => fmtD(r.week) }, { k: 'notes', l: 'Test' }, { k: 'variable', l: 'Variable' }, { k: 'decision', l: 'Decision' }, { k: 'cpql', l: 'CPQL', n: 1, render: (r) => inr(r.cpql) }, { k: 'text', l: 'Learning' }]} /></Card>}
      </PageState>
      {params.ad && <AdDrawer id={params.ad} onClose={() => go('adeng', { tab })} onChanged={reload} />}
      {add && (
        <FormModal title="New ad test" initial={{ week: nextWeek, segment: 'S4', budget: 1000 }} onClose={() => setAdd(false)} onSubmit={async (v) => { const r = await api.post('/ads', v); reload(); go('adeng', { ad: r.item._id }) }}
          fields={[{ k: 'name', l: 'Ad name: Month | Audience | Variable | Version', full: 1 }, { k: 'segment', l: 'Segment', t: 'sel', o: SEGMENTS }, { k: 'variable', l: 'Variable (one)' }, { k: 'hypothesis', l: 'Hypothesis', t: 'area' }, { k: 'budget', l: 'Daily budget ₹', t: 'number' }, { k: 'targetCpql', l: 'Target CPQL ₹', t: 'number' }, { k: 'week', l: 'Sprint week', t: 'date' }]} />
      )}
      {csv && <CsvModal onClose={() => setCsv(false)} onDone={reload} />}
    </>
  )
}

function CsvModal({ onClose, onDone }) {
  const [text, setText] = useState('')
  const [res, setRes] = useState(null)
  return (
    <Modal title="Paste ad numbers (CSV)" onClose={onClose}>
      <p className="sub">One row per ad per day: ad name or id, date (YYYY-MM-DD), spend, impressions, 3-second views, link clicks, leads, qualified, frequency.</p>
      <textarea style={{ minHeight: 180 }} value={text} onChange={(e) => setText(e.target.value)} />
      {res && <div className="note info">{res.written} rows saved. {res.errors.join(' ')}</div>}
      <div className="row end"><button className="btn pri" onClick={async () => { const r = await act(() => api.post('/ads/metrics/csv', { csv: text })); if (r) { setRes(r); onDone() } }}>Import</button></div>
    </Modal>
  )
}
