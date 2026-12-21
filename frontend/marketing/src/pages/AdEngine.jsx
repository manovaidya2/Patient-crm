import { PILLARS, SEG, ANGLES, FORMATS, HOOKTYPES, TREE, rhythm } from './adReference.js'
import { Kpi, LineChart } from '../components/ui.jsx'
import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import {
  act,
  addDays,
  Card,
  Drawer,
  Field,
  fmtD,
  FormModal,
  go,
  inr,
  Modal,
  num,
  PageState,
  pct,
  Pill,
  Table,
  Tabs,
  todayIST,
  toast,
  useApi,
  useRoute,
  VERDICT_TONE,
} from '../components/ui.jsx'

const STAGES = ['Idea', 'Brief', 'Script', 'Creative', 'Ready', 'Testing', 'Scaling', 'Stopped']
const SEGMENTS = [
  ['S4', 'S4 Tried everything'],
  ['S3', 'S3 Therapy plateau'],
  ['S2', 'S2 Newly diagnosed'],
  ['S1', 'S1 Noticing signs'],
  ['S5', 'S5 ADHD / school'],
]
const monday = (d) => {
  const dt = new Date(`${d}T00:00:00Z`)
  return addDays(d, -((dt.getUTCDay() + 6) % 7))
}

function AdDrawer({ id, onClose, onChanged, readOnly = false }) {
  const { user, can } = useAuth()
  const edit = !readOnly && can('adeng', 'e')
  const [ad, setAd] = useState(null)
  const [m, setM] = useState({ date: addDays(todayIST(), -1) })
  const [dec, setDec] = useState({})
  const [prop, setProp] = useState(false)
  const load = () =>
    api
      .get(`/ads/${id}`)
      .then((d) => setAd(d.item))
      .catch((e) => toast(e.message, 'error'))
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  if (!ad)
    return (
      <Drawer title="Ad" onClose={onClose}>
        Loading…
      </Drawer>
    )
  const set = (k, v) => setAd((a) => ({ ...a, [k]: v }))
  const setCopy = (k, v) => setAd((a) => ({ ...a, copy: { ...(a.copy || {}), [k]: v } }))
  const setFiles = (k, v) => setAd((a) => ({ ...a, files: { ...(a.files || {}), [k]: v } }))
  const done = (r) => r && (load(), onChanged())
  const save = async () =>
    done(
      await act(
        () =>
          api.patch(`/ads/${id}`, {
            name: ad.name,
            segment: ad.segment,
            angle: ad.angle,
            format: ad.format,
            hookType: ad.hookType,
            variable: ad.variable,
            hypothesis: ad.hypothesis,
            budget: ad.budget,
            targetCpql: ad.targetCpql,
            provenWinner: ad.provenWinner,
            copy: ad.copy,
            files: ad.files,
            link: ad.link,
            doctorReview: ad.doctorReview,
            week: ad.week,
          }),
        'Saved',
      ),
    )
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
      {v && (
        <div className={`sev ${VERDICT_TONE[v.code] || 'info'}`}>
          <div>
            <b>Verdict: {v.code}</b>
            <span className="sm">
              {v.reason} → {v.action}
            </span>
          </div>
        </div>
      )}
      <div className="grid g4">
        {[
          ['Spend', inr(t.spend)],
          ['CPQL', inr(t.cpql)],
          ['CPL', inr(t.cpl)],
          ['Hook rate', pct(t.hookRate, 1)],
          ['CTR', pct(t.ctr, 2)],
          ['Qualified rate', pct(t.qualRate)],
          ['Qualified', num(t.qualified)],
          ['Days', num(t.days)],
        ].map(([l, x]) => (
          <div key={l} className="card kpi">
            <div className="l">{l}</div>
            <div className="v" style={{ fontSize: 20 }}>
              {x}
            </div>
          </div>
        ))}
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
      <Card
        title="Copy"
        actions={
          edit && (
            <button className="btn ai sm" onClick={aiCopy}>
              ✦ Draft with Claude
            </button>
          )
        }
        sub="Claim scanner blocks risky words; headline max 40 characters"
      >
        <fieldset className="fgrid permission-fields" disabled={!edit}>
          {[
            ['hook', 'Hook'],
            ['headline', 'Headline (≤ 40)'],
            ['button', 'Button'],
          ].map(([k, l]) => (
            <Field key={k} f={{ k, l }} value={ad.copy?.[k]} onChange={setCopy} />
          ))}
          <Field f={{ k: 'primary', l: 'Primary text', t: 'area' }} value={ad.copy?.primary} onChange={setCopy} />
          <Field f={{ k: 'script', l: 'Video script / design text', t: 'area' }} value={ad.copy?.script} onChange={setCopy} />
        </fieldset>
        <div className="row sm" style={{ marginTop: 8 }}>
          {ad.doctorReview && <Pill c={ad.medApproved?.at ? 'good' : 'warn'}>Medical {ad.medApproved?.at ? 'approved' : 'pending'}</Pill>}
          <Pill c={ad.headApproved?.at ? 'good' : 'warn'}>Head {ad.headApproved?.at ? 'approved' : 'pending'}</Pill>
          {(can('adeng', 'a') || can('approve', 'a')) && (user.role === 'med' || boss) && (
            <button className="btn sm" onClick={async () => done(await act(() => api.post(`/ads/${id}/approve`), 'Approved'))}>
              Approve copy
            </button>
          )}
        </div>
      </Card>
      <Card title="Files and launch">
        <fieldset className="fgrid permission-fields" disabled={!edit || user.role === 'writer'}>
          {[
            ['raw', 'Raw footage'],
            ['final', 'Final video / design'],
            ['thumbA', 'Thumbnail A'],
            ['thumbB', 'Thumbnail B'],
          ].map(([k, l]) => (
            <Field key={k} f={{ k, l, t: 'url' }} value={ad.files?.[k]} onChange={setFiles} />
          ))}
          <Field f={{ k: 'link', l: 'Ad link (Ads Manager)', t: 'url', full: 1 }} value={ad.link} onChange={set} />
        </fieldset>
      </Card>
      {edit && (
        <div className="row end">
          <button className="btn pri" onClick={save}>
            Save
          </button>
        </div>
      )}
      {edit && user.role !== 'writer' && user.role !== 'video' && (
        <div className="row">
          <span className="sub">Move to:</span>
          {STAGES.filter((s) => s !== ad.stage).map((s) => (
            <button key={s} className="btn sm" onClick={() => stage(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      {['Testing', 'Scaling'].includes(ad.stage) && (
        <Card title="Daily numbers" sub="Fetched every 3 hours in production; manual entry is the fallback">
          {edit && (
            <div className="row">
              {[
                ['date', 'Date', 'date'],
                ['spend', 'Spend'],
                ['impressions', 'Impr.'],
                ['views3s', '3s views'],
                ['clicks', 'Clicks'],
                ['leads', 'Leads'],
                ['qualified', 'Qualified'],
                ['frequency', 'Freq.'],
              ].map(([k, l, ty]) => (
                <label key={k} className="sm" style={{ display: 'flex', flexDirection: 'column' }}>
                  {l}
                  <input
                    type={ty || 'number'}
                    value={m[k] ?? ''}
                    onChange={(e) => setM((o) => ({ ...o, [k]: e.target.value }))}
                    style={{ width: ty ? 140 : 80 }}
                  />
                </label>
              ))}
              <button
                className="btn sm pri"
                onClick={async () => done(await act(() => api.post(`/ads/${id}/metrics`, m), 'Numbers saved; verdict recalculated'))}
              >
                Add
              </button>
            </div>
          )}
          <Table
            rows={[...(ad.metrics || [])].reverse()}
            rowKey={(r) => r.date}
            cols={['date', 'spend', 'impressions', 'views3s', 'clicks', 'leads', 'qualified', 'frequency'].map((k) => ({
              k,
              l: k,
              n: k !== 'date',
            }))}
          />
          <div className="row" style={{ marginTop: 8 }}>
            {edit && (
              <button className="btn sm" onClick={async () => done(await act(() => api.post(`/ads/${id}/day3`, {}), 'Day-3 read saved'))}>
                Save Day-3 read
              </button>
            )}
            {edit && (
              <button className="btn sm" onClick={() => setProp(true)}>
                Propose budget change
              </button>
            )}
            {ad.day3?.at && (
              <span className="sub">
                Day 3: spend {inr(ad.day3.spend)}, CPQL {inr(ad.day3.cpql)}, CTR {pct(ad.day3.ctr, 2)}
              </span>
            )}
          </div>
        </Card>
      )}
      {boss && edit && ['Testing', 'Scaling'].includes(ad.stage) && (
        <Card title="Weekly decision (Monday)" sub="The one-line learning is mandatory">
          <div className="fgrid">
            <Field
              f={{ k: 'decision', l: 'Decision', t: 'sel', o: ['Scale up', 'Keep running', 'Iterate', 'Stop'] }}
              value={dec.decision}
              onChange={(k, x) => setDec((d) => ({ ...d, decision: x }))}
            />
            <Field
              f={{ k: 'learning', l: 'One-line learning', full: 1 }}
              value={dec.learning}
              onChange={(k, x) => setDec((d) => ({ ...d, learning: x }))}
            />
          </div>
          <div className="row end">
            <button className="btn pri" onClick={async () => done(await act(() => api.post(`/ads/${id}/decision`, dec), 'Decision saved'))}>
              Save decision
            </button>
          </div>
        </Card>
      )}
      {ad.decision?.decision && (
        <div className="note info">
          <b>Last decision ({fmtD(ad.decision.week)}):</b> {ad.decision.decision} — {ad.decision.learning}
        </div>
      )}
      {prop && edit && (
        <FormModal
          title="Budget change proposal"
          initial={{ amount: ad.budget }}
          onClose={() => setProp(false)}
          onSubmit={(x) => api.post(`/ads/${id}/budget-proposal`, x).then(() => toast('Proposal sent for approval'))}
          note="The Head decides up to the approval limit; above it the Owner decides."
          fields={[
            { k: 'amount', l: 'New daily budget ₹', t: 'number' },
            { k: 'reason', l: 'Reason', t: 'area' },
            { k: 'impact', l: 'Expected impact', t: 'area' },
            { k: 'risk', l: 'Risk', t: 'area' },
          ]}
        />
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
        {can('adeng', 'e') && (
          <button className="btn" onClick={() => setCsv(true)}>
            Paste CSV
          </button>
        )}
        {can('adeng', 'e') && (
          <button className="btn pri" onClick={() => setAdd(true)}>
            New ad test
          </button>
        )}
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          ['pipeline', 'Pipeline'],
          ['ideas', 'Idea Lab'],
          ['plan', 'Test Plan'],
          ['script', 'Brief & Script'],
          ['monitor', 'Daily Monitor'],
          ['diagnose', 'Diagnose'],
          ['review', 'Weekly Review'],
          ['message', 'Message House'],
          ['learn', 'Learnings'],
        ]}
      />
      <PageState loading={loading} error={error}>
        {tab === 'ideas' && <Ideas ads={ads} edit={can('adeng', 'e')} reload={reload} open={open} />}
        {tab === 'diagnose' && <Diagnose />}
        {tab === 'message' && <MessageHouse />}
        {tab === 'script' && (
          <Card title="Brief & Script" sub="Select a test to edit the brief, script and copy.">
            <Table
              rows={ads}
              onRow={open}
              cols={[
                { k: 'name', l: 'Test' },
                { k: 'stage', l: 'Step now' },
                { k: 'hypothesis', l: 'Hypothesis' },
                { l: 'Script', render: (r) => r.copy?.script || '—' },
              ]}
            />
          </Card>
        )}
        {tab === 'pipeline' && (
          <>
            <h2>Right now</h2>
            <div className="grid g4">
              <Kpi label="Live ads" value={live.length} sub={live.filter((r) => r.stage === 'Scaling').length + ' scaling'} />
              <Kpi label="Need a decision" value={decisions.length} sub={decisions.length ? 'See the list below' : 'Nothing urgent'} />
              <Kpi
                label="This week"
                value={inr(
                  ads
                    .flatMap((r) => r.metrics || [])
                    .filter((m) => m.date >= monday(todayIST()) && m.date <= todayIST())
                    .reduce((n, r) => n + r.spend, 0),
                )}
                sub="Ad spend"
              />
              <Kpi
                label="Next week's tests"
                value={
                  ads.filter((r) => r.week === nextWeek && r.stage === 'Ready').length +
                  ' / ' +
                  ads.filter((r) => r.week === nextWeek).length +
                  ' ready'
                }
                sub={'Launch Monday ' + fmtD(nextWeek)}
              />
            </div>
          </>
        )}
        {tab === 'pipeline' && (
          <>
            {decisions.length > 0 && (
              <Card title="Decisions for today" className="flat">
                <Table rows={decisions} cols={liveCols} onRow={open} />
              </Card>
            )}
            <div className="kan" style={{ marginTop: 14 }}>
              {STAGES.map((s) => {
                const list = ads.filter((a) => a.stage === s)
                return (
                  <div key={s} className="col">
                    <h4>
                      {s} <Pill>{list.length}</Pill>
                    </h4>
                    {list.map((a) => (
                      <div key={a._id} className="kc">
                        <b onClick={() => open(a)}>{a.name}</b>
                        <span className="sub">
                          {a.segment} · {a.variable || 'variable?'} · ₹{a.budget || 0}/day
                        </span>
                        {a.liveVerdict && <Pill c={VERDICT_TONE[a.liveVerdict.code]}>{a.liveVerdict.code}</Pill>}
                      </div>
                    ))}
                  </div>
                )
              })}
            </div>
          </>
        )}
        {tab === 'monitor' && (
          <Card title="Live ads: verdicts recalculate after every metrics sync" sub="Verdicts only recommend; they never change a live ad.">
            <Table rows={live} cols={liveCols} onRow={open} empty="No ads in Testing or Scaling." />
          </Card>
        )}
        {tab === 'plan' && (
          <PageState loading={plan.loading} error={plan.error}>
            {plan.data && (
              <div className="grid g21">
                <Card title={`Tests for the week of ${fmtD(plan.data.week)}`}>
                  <Table
                    rows={ads.filter((a) => a.week === plan.data.week && a.stage !== 'Stopped')}
                    onRow={open}
                    cols={[
                      { k: 'name', l: 'Test' },
                      { k: 'segment', l: 'Segment' },
                      { k: 'variable', l: 'Variable' },
                      { k: 'hypothesis', l: 'Hypothesis' },
                      { k: 'budget', l: '₹/day', n: 1 },
                      { k: 'stage', l: 'Stage' },
                    ]}
                    empty="No tests planned for next week yet (Tuesday: write 3 to 5 briefs)."
                  />
                </Card>
                <Card title="Plan checks">
                  {plan.data.checks.map((c) => (
                    <div key={c.text} className="row sm">
                      <span>{c.ok ? '✅' : '❌'}</span>
                      {c.text}
                    </div>
                  ))}
                </Card>
              </div>
            )}
          </PageState>
        )}
        {tab === 'review' && <ReviewTrend ads={ads} />}
        {tab === 'review' && (
          <Card title="Weekly review: decide Scale up, Keep running, Iterate or Stop, with a one-line learning">
            <Table
              rows={live}
              onRow={open}
              cols={[
                ...liveCols.slice(0, 5),
                {
                  k: 'd',
                  l: 'This week',
                  render: (a) =>
                    a.decision?.week === monday(todayIST()) ? <Pill c="good">{a.decision.decision}</Pill> : <Pill c="warn">Decide</Pill>,
                },
              ]}
            />
          </Card>
        )}
        {tab === 'learn' && (
          <Card title="Ad learnings library">
            <Table
              rows={learn.data?.items}
              cols={[
                { k: 'week', l: 'Week', render: (r) => fmtD(r.week) },
                { k: 'notes', l: 'Test' },
                { k: 'variable', l: 'Variable' },
                { k: 'decision', l: 'Decision' },
                { k: 'cpql', l: 'CPQL', n: 1, render: (r) => inr(r.cpql) },
                { k: 'text', l: 'Learning' },
              ]}
            />
          </Card>
        )}
      </PageState>
      {params.ad && <AdDrawer id={params.ad} onClose={() => go('adeng', { tab })} onChanged={reload} />}
      {add && (
        <FormModal
          title="New ad test"
          initial={{ week: nextWeek, segment: 'S4', budget: 1000 }}
          onClose={() => setAdd(false)}
          onSubmit={async (v) => {
            const r = await api.post('/ads', v)
            reload()
            go('adeng', { ad: r.item._id })
          }}
          fields={[
            { k: 'name', l: 'Ad name: Month | Audience | Variable | Version', full: 1 },
            { k: 'segment', l: 'Segment', t: 'sel', o: SEGMENTS },
            { k: 'variable', l: 'Variable (one)' },
            { k: 'hypothesis', l: 'Hypothesis', t: 'area' },
            { k: 'budget', l: 'Daily budget ₹', t: 'number' },
            { k: 'targetCpql', l: 'Target CPQL ₹', t: 'number' },
            { k: 'week', l: 'Sprint week', t: 'date' },
          ]}
        />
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
      <p className="sub">
        One row per ad per day: ad name or id, date (YYYY-MM-DD), spend, impressions, 3-second views, link clicks, leads, qualified,
        frequency.
      </p>
      <textarea style={{ minHeight: 180 }} value={text} onChange={(e) => setText(e.target.value)} />
      {res && (
        <div className="note info">
          {res.written} rows saved. {res.errors.join(' ')}
        </div>
      )}
      <div className="row end">
        <button
          className="btn pri"
          onClick={async () => {
            const r = await act(() => api.post('/ads/metrics/csv', { csv: text }))
            if (r) {
              setRes(r)
              onDone()
            }
          }}
        >
          Import
        </button>
      </div>
    </Modal>
  )
}
export function Sprint() {
  const { can } = useAuth()
  const [tab, set] = useState('next'),
    [id, open] = useState(null),
    [add, show] = useState(false)
  const mon = monday(todayIST()),
    nx = addDays(mon, 7)
  const [week, select] = useState(nx)
  const { data, loading, error, reload } = useApi('/ads')
  const learn = useApi(tab === 'res' ? '/work/library/adlearning' : null)
  const rows = data?.items || [],
    next = rows.filter((a) => a.week === nx),
    live = rows.filter((a) => ['Testing', 'Scaling'].includes(a.stage)),
    ready = next.filter((a) => a.stage === 'Ready')
  const edit = can('aplan', 'e') && can('adeng', 'e')
  return (
    <PageState loading={loading} error={error}>
      <div className="grid g4">
        <Kpi label="Tests for next week" value={next.length} sub="Target 3 to 5 a week" />
        <Kpi
          label="Next week ready"
          value={next.length ? Math.round((ready.length / next.length) * 100) + '%' : '—'}
          sub={'Approved and ready to launch on ' + fmtD(nx)}
        />
        <Kpi label="Live tests" value={live.length} sub="Day-3 read or weekly decision pending" />
        <Kpi label="Decisions due" value={live.filter((r) => r.decision?.week !== mon).length} sub="For the Monday review" />
      </div>
      <Tabs
        tabs={[
          ['next', 'Tests by week'],
          ['pipe', 'Pipeline'],
          ['res', 'Results & learnings'],
          ['rhythm', 'Weekly rhythm'],
        ]}
        value={tab}
        onChange={set}
      />
      {tab === 'next' && (
        <>
          <div className="row" style={{ marginBottom: 12 }}>
            {[addDays(mon, -7), mon, nx].map((w, i) => (
              <button key={w} className={'btn sm ' + (week === w ? 'pri' : '')} onClick={() => select(w)}>
                {['Last week', 'This week (live)', 'Next week'][i]} · {fmtD(w)}
              </button>
            ))}
            {edit && (
              <button className="btn sm pri" onClick={() => show(true)}>
                ＋ New ad test
              </button>
            )}
          </div>
          <Card>
            <Table
              rows={rows.filter((a) => a.week === week)}
              onRow={(r) => open(r._id)}
              empty="No tests in this week."
              cols={[
                { k: 'name', l: 'Test' },
                { l: 'Type', render: (r) => r.format || r.variable },
                { k: 'stage', l: 'Step now' },
                { l: 'Budget', n: 1, render: (r) => inr(r.budget) },
                { l: 'CPQL', n: 1, render: (r) => inr(r.totals.cpql) },
              ]}
            />
          </Card>
        </>
      )}
      {tab === 'pipe' && (
        <div className="kan">
          {STAGES.map((s) => (
            <div key={s} className="col">
              <h4>{s}</h4>
              {rows
                .filter((a) => a.stage === s)
                .map((a) => (
                  <div key={a._id} className="kc" onClick={() => open(a._id)}>
                    <b>{a.name}</b>
                    <div className="sub">
                      {fmtD(a.week)} · {a.variable}
                    </div>
                  </div>
                ))}
            </div>
          ))}
        </div>
      )}
      {tab === 'res' && (
        <PageState loading={learn.loading} error={learn.error}>
          <Card title="Learnings library">
            <Table
              rows={learn.data?.items}
              cols={['week', 'notes', 'variable', 'decision', 'cpql', 'text'].map((k, i) => ({
                k,
                l: ['Week', 'Test', 'Variable', 'Decision', 'CPQL', 'Learning'][i],
                render: (r) => (k === 'week' ? fmtD(r[k]) : k === 'cpql' ? inr(r[k]) : r[k]),
              }))}
            />
          </Card>
        </PageState>
      )}
      {tab === 'rhythm' && (
        <div className="grid g2">
          <Card title="Weekly sprint (launch every Monday)">
            {rhythm.map(([d, t, who]) => (
              <div key={d} style={{ marginBottom: 8 }}>
                <b>{d}</b> <span className="sub">{who}</span>
                <div className="sm">{t}</div>
              </div>
            ))}
          </Card>
          <Card title="Why one week ahead">
            <p className="sm">
              Ads need fresh tests every week and answers within days, so a month plan goes stale. Content is planned a month ahead, ads a
              week ahead. Doctor ad clips are shot in the same shoot batches as content, so the doctor's time is used once.
            </p>
            <p className="sm">
              Every ad passes the same gates as content: copy checklist (Meta health policy), doctor claims check, final approval, launch
              checklist (naming, UTM, pixel).
            </p>
          </Card>
        </div>
      )}
      {add && edit && (
        <FormModal
          title="New ad test"
          initial={{ week, segment: 'S4', budget: 1000, format: FORMATS[0] }}
          fields={[
            { k: 'name', l: 'Test', required: true },
            { k: 'format', l: 'Type', t: 'sel', o: FORMATS },
            { k: 'segment', l: 'Segment', t: 'sel', o: SEGMENTS },
            { k: 'variable', l: 'Variable' },
            { k: 'hypothesis', l: 'Hypothesis', t: 'area' },
            { k: 'budget', l: 'Daily budget ₹', t: 'number' },
            { k: 'targetCpql', l: 'Target CPQL ₹', t: 'number' },
          ]}
          onClose={() => show(false)}
          onSubmit={async (v) => {
            const r = await api.post('/ads', v)
            await reload()
            open(r.item._id)
          }}
        />
      )}
      {id && <AdDrawer id={id} onClose={() => open(null)} onChanged={reload} readOnly={!edit} />}
    </PageState>
  )
}
function Diagnose() {
  const [path, set] = useState(['start'])
  const node = TREE[path.at(-1)]
  return (
    <Card title="Diagnose">
      <div className="stack">
        <h3>{node.q}</h3>
        {node.o?.map(([label, key]) => (
          <button className="btn" key={key} onClick={() => set([...path, key])}>
            {label}
          </button>
        ))}
        {node.a?.map((t) => (
          <div className="sev info" key={t}>
            {t}
          </div>
        ))}
        {path.length > 1 && (
          <div className="row">
            <button className="btn" onClick={() => set(path.slice(0, -1))}>
              Back
            </button>
            <button className="btn" onClick={() => set(['start'])}>
              Start again
            </button>
          </div>
        )}
      </div>
    </Card>
  )
}
function MessageHouse() {
  return (
    <div className="stack">
      <Card title="Message house">
        <h2>Growth that starts from within. A structured path toward your child's most independent life.</h2>
      </Card>
      <h2>The Neuro-Ayurveda Development System</h2>
      <div className="grid g3">
        {PILLARS.map(([n, l, t]) => (
          <Card key={n} title={l}>
            <div className="sub">PILLAR {n}</div>
            <p className="sm">{t}</p>
          </Card>
        ))}
      </div>
      <h2>The belief shift every ad makes</h2>
      <div className="grid g2">
        {guides.slice(0, 2).map((g, i) => (
          <Guide key={i} title={i ? 'What we help them see' : 'What parents have been told'} entries={g} />
        ))}
      </div>
      <Card title='"Kitne time mein kitna result?" — the honest answer'>
        <p className="sm">
          {
            '"Every child is different, so no honest doctor can promise a timeline. What we do promise is clarity: after the assessment we set goals for each phase, review progress with you every month, and adjust the plan. You will always know where your child stands."'
          }
        </p>
      </Card>
      <h2>Who we speak to</h2>
      <div className="grid g2">
        {SEG.map((s) => (
          <Card key={s.id} title={s.id + ' · ' + s.n} actions={<Pill>{s.share}</Pill>}>
            <p>{s.who}</p>
            {['voice', 'fear', 'need', 'angles', 'proof', 'obj', 'cta'].map((k, i) => (
              <p className="sm" key={k}>
                <b>{['Inner voice', 'Fear', 'Need', 'Angles', 'Proof', 'Objection', 'CTA'][i]}: </b>
                {String(s[k])}
              </p>
            ))}
          </Card>
        ))}
      </div>
      <h2>Safe-claim rules</h2>
      <div className="grid g2">
        <Guide title="Say" entries={guides[2]} />
        <Guide title="Never say" entries={guides[3]} />
      </div>
      <Guide title="Targeting notes" entries={guides[4]} />
    </div>
  )
}
function Ideas({ reload, ads, open, edit }) {
  const [v, set] = useState({ segment: 'S4', angle: ANGLES[0], format: FORMATS[0], hookType: HOOKTYPES[0], name: '' })
  const [ideas, suggest] = useState([])
  const seg = SEG.find((s) => s.id === v.segment)
  const update = (k, x) => set((prev) => ({ ...prev, [k]: x }))
  const save = async () => {
    const r = await act(() => api.post('/ads', v), 'Idea saved')
    if (r) {
      await reload()
      update('name', '')
    }
  }
  return (
    <>
      <div className="grid g2">
        <Card title="Idea Lab">
          <div className="fgrid">
            {[
              ['segment', 'Who (segment)', SEGMENTS],
              ['angle', 'Angle', ANGLES],
              ['format', 'Format', FORMATS],
              ['hookType', 'Hook type', HOOKTYPES],
              ['name', 'Idea in one line'],
            ].map(([k, l, o]) => (
              <Field key={k} f={{ k, l, o, t: o ? 'sel' : 'text', req: true }} value={v[k]} onChange={update} />
            ))}
          </div>
          {edit && (
            <div className="row">
              <button className="btn pri" disabled={!v.name.trim()} onClick={save}>
                Save idea
              </button>
              <button
                className="btn ai"
                onClick={async () => {
                  const result = await act(() => api.post('/leads/workspace/ideas', v))
                  if (result) suggest(result)
                }}
              >
                Suggest 5 ideas with Claude
              </button>
            </div>
          )}
          {ideas.map((item, i) => (
            <button key={i} className="btn" onClick={() => update('name', item)}>
              {item}
            </button>
          ))}
        </Card>
        <Card title={seg.id + ' · ' + seg.n}>
          <p>
            <b>Inner voice:</b> {seg.voice}
          </p>
          <p>
            <b>Need:</b> {seg.need}
          </p>
          <p>
            <b>CTA:</b> {seg.cta}
          </p>
        </Card>
      </div>
      <IdeaBank rows={ads.filter((a) => a.stage === 'Idea')} edit={edit} open={open} reload={reload} />
    </>
  )
}
const guides = [
  [
    '"Autism has no treatment. You have to live with it."',
    '"Only therapy. Small results. Settle for that."',
    '"Try this, try that." Years and money spent, no clear direction.',
  ],
  [
    'Look at the whole child, from within: brain nourishment, gut, neural readiness, sensory, behaviour.',
    'A structured system with phase goals, not trial and error.',
    'Progress you can see in a monthly review. Honest, tracked, hand-held.',
  ],
  [
    '"Supports development from within"',
    '"A structured, doctor-led system"',
    '"Alongside your child\'s therapy"',
    '"Phase goals reviewed every month"',
    '"Formulations prepared for each child under a doctor\'s supervision"',
    '"Many parents of children with autism tell us…"',
  ],
  [
    'Cure, reverse, recover fully, permanent, miracle, guaranteed, 100%',
    'Any timeline ("in 3 months")',
    '"Does your child have autism?" or "your child\'s ADHD" (Meta personal attributes)',
    '"Stop therapy" or "instead of therapy"',
    'Before/after comparisons, "best" or "No. 1" without proof',
    'Medicine claims in ads (advertise the consultation and the system)',
  ],
  [
    'Meta no longer allows detailed targeting on health conditions. Use broad audiences (parents 25 to 45, your cities and online across India) and let the creative choose the parent: the first line names the segment.',
    'Build retargeting pools from video viewers (50%+), page visitors and lead-form openers; send them proof and process content.',
    'Exclude existing patients and recent leads.',
    'Feed qualified-lead and patient events back to Meta (Conversions API) so it learns which parents to find.',
  ],
]
function Guide({ title, entries }) {
  return (
    <Card title={title}>
      <ul className="sm">
        {entries?.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </Card>
  )
}
function ReviewTrend({ ads }) {
  const days = Array.from({ length: 14 }, (_, i) => addDays(todayIST(), i - 13))
  const rows = ads.flatMap((a) => a.metrics || [])
  const series = (k) => days.map((d) => rows.filter((r) => r.date === d).reduce((s, r) => s + (r[k] || 0), 0))
  return (
    <div className="grid g2">
      {[
        ['spend', 'Spend ₹'],
        ['qualified', 'Qualified leads'],
      ].map(([k, title]) => (
        <Card key={k} title={title} actions={<span className="sub">Last 14 days</span>}>
          <LineChart series={[{ v: series(k), c: 'var(--c1)', n: title }]} labels={days.map(fmtD)} h={156} />
        </Card>
      ))}
    </div>
  )
}
function IdeaBank({ rows, edit, open, reload }) {
  const { user } = useAuth()
  const score = (r) => (r.impact || 5) * (r.confidence || 5) * (r.ease || 5)
  const change = async (r, k, v) => {
    if (Number(v) === r[k]) return
    await act(() => api.patch('/ads/' + r._id, { [k]: Number(v) }), 'Score saved')
    await reload()
  }
  const [selected, promote] = useState(null)
  const allowed = edit && user.role !== 'writer'
  return (
    <Card title="Idea bank" sub="Impact × Confidence × Ease">
      <Table
        rows={[...rows].sort((a, b) => score(b) - score(a))}
        cols={[
          {
            l: 'Idea',
            render: (r) => (
              <button className="btn sm" onClick={() => open(r)}>
                {r.name}
              </button>
            ),
          },
          { k: 'segment', l: 'Segment' },
          { l: 'Angle · format', render: (r) => [r.angle, r.format].join(' · ') },
          ...['impact', 'confidence', 'ease'].map((k) => ({
            l: k[0].toUpperCase(),
            n: 1,
            render: (r) => (
              <input
                key={r._id + r.updatedAt}
                type="number"
                min="1"
                max="10"
                aria-label={k + ' score'}
                style={{ width: 56 }}
                disabled={!allowed}
                defaultValue={r[k] || 5}
                onBlur={(e) => change(r, k, e.target.value)}
              />
            ),
          })),
          { l: 'ICE', render: score, n: 1 },
          { l: 'Status', render: () => <Pill>New</Pill> },
          {
            l: 'Action',
            render: (r) =>
              allowed && (
                <button className="btn sm" onClick={() => promote(r)}>
                  Make it a test
                </button>
              ),
          },
        ]}
      />
      {selected && (
        <FormModal
          title="Make it a test"
          initial={{
            segment: selected.segment,
            week: addDays(monday(todayIST()), 7),
            variable: selected.variable || 'Hook',
            hypothesis: selected.hypothesis || '',
          }}
          fields={[
            { k: 'segment', l: 'Segment', t: 'sel', o: SEGMENTS, req: true, required: true },
            { k: 'variable', l: 'One variable', required: true },
            { k: 'hypothesis', l: 'Hypothesis', t: 'area', required: true, minLength: 15 },
            { k: 'week', l: 'Sprint week', t: 'date', required: true },
          ]}
          onClose={() => promote(null)}
          onSubmit={async (v) => {
            await api.patch('/ads/' + selected._id, v)
            await api.post('/ads/' + selected._id + '/stage', { stage: 'Brief' })
            await reload()
          }}
        />
      )}
    </Card>
  )
}
