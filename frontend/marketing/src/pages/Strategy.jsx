import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import {
  act,
  addDays,
  Card,
  fmtD,
  FormModal,
  PageState,
  Pill,
  PLATFORM_LABEL,
  Table,
  Tabs,
  todayIST,
  useApi,
  useRoute,
  toast,
} from '../components/ui.jsx'
import { fields, sum } from './leadHelpers.js'
import CrudList from '../components/CrudList.jsx'
import StrategyApproval from '../components/StrategyApproval.jsx'
import Libraries from './Libraries.jsx'

const details = [
  ['who', 'Who'],
  ['pain', 'Pain'],
  ['trigger', 'Trigger'],
  ['objections', 'Objections'],
  ['message', 'Core message'],
  ['proof', 'Proof needed'],
  ['channels', 'Best channels'],
]
const segmentFields = fields([
  ['name', 'Segment'],
  ['status', 'Status', 'sel', ['Active', 'Launching', 'Planned']],
  ['goal', 'Goal: qualified leads per day', 'number'],
  ...details.map(([k, l]) => [k, l, 'area']),
])
const proofLabels = {
  patients: 'Patients treated',
  reviews: 'Google reviews',
  rating: 'Average rating',
  videos: 'Consented video stories',
  media: 'Media features',
  cases: 'Published case studies',
}
function Editor({ path, title, row, columns, close, reload, transform = (v) => v }) {
  return (
    <FormModal
      title={title}
      initial={row}
      fields={columns}
      onClose={close}
      onSubmit={async (values) => {
        const body = transform(Object.fromEntries(columns.map((f) => [f.k, values[f.k]])))
        if (row._id) await api.patch(path + '/' + row._id, body)
        else await api.post(path, body)
        await reload()
        toast('Saved')
      }}
      onDelete={
        row._id
          ? async () => {
              if (!window.confirm('Delete this record?')) return null
              await api.del(path + '/' + row._id)
              await reload()
            }
          : undefined
      }
    />
  )
}
function Segments({ target, edit }) {
  const path = '/strategy/segments'
  const { data, loading, error, reload } = useApi(path)
  const [row, set] = useState(null)
  const rows = data?.items || [],
    total = sum(rows, 'goal')
  return (
    <PageState loading={loading} error={error}>
      <div className="note info" style={{ marginBottom: 14 }}>
        Daily goal split: <b>{total}</b> of {target} qualified leads per day allocated{' '}
        <Pill c={total === target ? 'good' : 'warn'}>
          {total === target ? 'Balanced' : (total > target ? 'Over by ' : 'Under by ') + Math.abs(total - target)}
        </Pill>
        . Autism, ADHD and neurodevelopment is the engine today. Others launch one by one using the New Segment Launch
        SOP.
      </div>
      {edit && (
        <div className="row" style={{ marginBottom: 12 }}>
          <button className="btn sm pri" onClick={() => set({ status: 'Planned', goal: 0 })}>
            ＋ Add segment
          </button>
        </div>
      )}
      <div className="grid g2">
        {rows.map((r) => (
          <Card
            key={r._id}
            title={r.name}
            actions={
              <>
                <Pill c={r.status === 'Active' ? 'good' : r.status === 'Launching' ? 'info' : ''}>{r.status}</Pill>
                {edit && (
                  <button className="btn sm" onClick={() => set(r)}>
                    Edit
                  </button>
                )}
              </>
            }
          >
            <div className="row" style={{ marginBottom: 8 }}>
              <b style={{ fontSize: 22, fontFamily: 'var(--f-display)' }}>{r.goal}</b>
              <span className="sub">qualified leads per day goal</span>
            </div>
            <div className="stack sm">
              {details.map(([k, l]) => (
                <div key={k}>
                  <span className="mut">{l}: </span>
                  {r[k]}
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
      {row && (
        <Editor
          title={row._id ? 'Edit segment' : 'Add segment'}
          path={path}
          columns={segmentFields}
          row={row}
          close={() => set(null)}
          reload={reload}
        />
      )}
    </PageState>
  )
}
function Proof({ data, edit, reload }) {
  const [draft, set] = useState(null)
  const values = draft || data.proof
  return (
    <div className="grid g2">
      <Card title="Positioning">
        <p style={{ font: '600 17px/1.4 var(--f-display)' }}>{data.positioning[0]}</p>
        <p className="sm mut" style={{ marginTop: 10 }}>
          {data.positioning[1]}
        </p>
        <div className="stack" style={{ marginTop: 12 }}>
          {data.pillars.map((text, i) => (
            <div key={text} className="row">
              <Pill c="acc">{i + 1}</Pill>
              {text}
            </div>
          ))}
        </div>
      </Card>
      <Card title="Proof ladder" actions={<span className="sub">Fill in real numbers</span>}>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault()
            if (await act(() => api.put('/strategy/proof', values), 'Saved')) {
              await reload()
              set(null)
            }
          }}
        >
          {Object.entries(proofLabels).map(([k, l]) => (
            <label key={k} className="row sm" style={{ justifyContent: 'space-between' }}>
              {l}
              <input
                type="number"
                min="0"
                step={k === 'rating' ? 0.1 : 1}
                max={k === 'rating' ? 5 : undefined}
                disabled={!edit}
                value={values[k] ?? ''}
                onChange={(e) => set({ ...values, [k]: e.target.value === '' ? '' : Number(e.target.value) })}
              />
            </label>
          ))}
          {draft && edit && <button className="btn sm pri">Save changes</button>}
        </form>
        <p className="sub" style={{ marginTop: 10 }}>
          Use only verified numbers to support public claims.
        </p>
      </Card>
    </div>
  )
}
function Messaging({ data }) {
  return (
    <div className="grid g2">
      <Card title="Words to use">
        <div className="stack sm">
          {data.voice.map(({ tone, label, value }) => (
            <div key={label} className={'sev ' + tone}>
              <div>
                <b>{label}</b>
                {value}
              </div>
            </div>
          ))}
        </div>
      </Card>
      <Card title="Message house">
        <div className="stack sm">
          {data.messages.map(({ label, value }) => (
            <div key={label}>
              <b>{label}: </b>
              {value}
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}
function Audiences({ edit }) {
  const [tab, set] = useState('seg')
  const { data, loading, error, reload } = useApi('/strategy/overview')
  return (
    <>
      <Tabs
        value={tab}
        onChange={set}
        tabs={[
          ['seg', 'Segments & audiences'],
          ['funnel', 'Funnel map'],
          ['brand', 'Brand & proof'],
          ['voice', 'Voice & messaging'],
        ]}
      />
      <PageState loading={loading} error={error}>
        {data && (
          <>
            {tab === 'seg' && <Segments target={data.target} edit={edit} />}
            {tab === 'funnel' && (
              <>
                <StrategyApproval />
                <Card>
                  <Table
                    rows={data.funnel}
                    rowKey={(r) => r.stage}
                    cols={[
                      {
                        l: 'Stage',
                        render: (r) => (
                          <>
                            <b>{r.stage}</b>
                            <div className="sub">{r.section}</div>
                          </>
                        ),
                      },
                      { k: 'who', l: 'Who' },
                      { k: 'content', l: 'Content and campaigns' },
                      { k: 'measure', l: 'Measure' },
                      { k: 'campaignCount', l: 'Campaigns', n: 1 },
                      { k: 'contentCount', l: 'Content items', n: 1 },
                    ]}
                  />
                </Card>
                <p className="sub" style={{ marginTop: 8 }}>
                  If a stage shows zero, that part of the journey has no plan. The goal is at least one active campaign
                  and a steady content stream for every stage.
                </p>
              </>
            )}
            {tab === 'brand' && <Proof data={data} edit={edit} reload={reload} />}
            {tab === 'voice' && <Messaging data={data} />}
          </>
        )}
      </PageState>
    </>
  )
}
function MarketWatch() {
  const { data, loading, error } = useApi('/strategy/watch')
  return (
    <PageState loading={loading} error={error}>
      <div className="grid g3">
        {data?.items.map(({ title, body }) => (
          <Card key={title} title={title}>
            <p className="sm mut">{body}</p>
          </Card>
        ))}
      </div>
    </PageState>
  )
}
function Market({ edit }) {
  const [tab, set] = useState('comp')
  return (
    <>
      <Tabs
        value={tab}
        onChange={set}
        tabs={[
          ['comp', 'Competitors'],
          ['voice', 'Voice of the parent'],
          ['watch', 'Market watch'],
        ]}
      />
      {tab === 'comp' && (
        <CrudList
          key="comp"
          title="Competitor tracker"
          sub="The first four rows are research jobs. Replace each with real names after the first market scan (SOP: Competitor and market scan)."
          path="/strategy/competitors"
          canEdit={edit}
          addLabel="＋ Add competitor"
          defaults={{ category: 'Direct', threat: 'Medium', checked: todayIST() }}
          fields={fields([
            ['name', 'Name'],
            ['category', 'Type', 'sel', ['Direct', 'Adjacent', 'Attention']],
            ['threat', 'Threat', 'sel', ['Low', 'Medium', 'High']],
            ['site', 'Website'],
            ['social', 'Instagram / YouTube'],
            ['strengths', 'Strengths', 'area'],
            ['gap', 'Gaps we can use', 'area'],
            ['keywords', 'Keywords where they rank higher', 'area'],
            ['checked', 'Last checked', 'date'],
          ])}
          cols={[
            {
              l: 'Name',
              render: (r) => (
                <>
                  <b>{r.name}</b>
                  <div className="sub">
                    {r.site} {r.social}
                  </div>
                </>
              ),
            },
            { l: 'Type', k: 'category' },
            { l: 'Strengths', render: (r) => r.strengths || 'Not yet reviewed' },
            {
              l: 'Gaps we can use',
              render: (r) => (
                <>
                  {r.gap}
                  {r.keywords && <div className="sub">Keywords: {r.keywords}</div>}
                </>
              ),
            },
            {
              l: 'Threat',
              render: (r) => (
                <Pill c={r.threat === 'High' ? 'bad' : r.threat === 'Medium' ? 'warn' : ''}>{r.threat}</Pill>
              ),
            },
            { l: 'Last checked', render: (r) => fmtD(r.checked) },
          ]}
        />
      )}
      {tab === 'voice' && (
        <CrudList
          key="voc"
          title="Voice of the parent"
          path="/work/library/voc"
          addLabel="＋ Add question"
          sub="Counsellors log the questions and objections they hear. Each one becomes a reel, a blog or an FAQ."
          canEdit={edit}
          defaults={{ heardFrom: 'Sales call', timesHeard: 1, stage: 'Needs content' }}
          toForm={(r) => ({ ...r, stage: r.contentMade ? 'Content made' : 'Needs content' })}
          fromForm={(v) => ({
            text: v.text,
            heardFrom: v.heardFrom,
            timesHeard: v.timesHeard,
            contentMade: v.stage === 'Content made',
          })}
          fields={fields([
            ['text', 'Question or objection', 'area'],
            [
              'heardFrom',
              'Heard from',
              'sel',
              [
                'Sales call',
                'Clinic visit',
                'WhatsApp',
                'Instagram comment',
                'Review',
                'Other',
                'Sales',
                'Doctor',
                'Parents',
                'Comments',
              ],
            ],
            ['timesHeard', 'Times heard', 'number'],
            ['stage', 'Content', 'sel', ['Needs content', 'Content made']],
          ])}
          cols={[
            { k: 'text', l: 'Question or objection' },
            { k: 'heardFrom', l: 'Heard from' },
            { k: 'timesHeard', l: 'Times heard', n: 1 },
            {
              l: 'Content',
              render: (r) => (
                <Pill c={r.contentMade ? 'good' : 'warn'}>{r.contentMade ? 'Content made' : 'Needs content'}</Pill>
              ),
            },
          ]}
        />
      )}
      {tab === 'watch' && <MarketWatch />}
    </>
  )
}

const lanes = ['Backlog', 'Running', 'Analysed', 'Adopted', 'Dropped']
const lane = (r) =>
  r.status === 'Concluded' ? r.outcome || 'Analysed' : r.status === 'Running' ? 'Running' : 'Backlog'
const platforms = Object.entries(PLATFORM_LABEL)
function Experiments({ edit }) {
  const path = '/work/experiments'
  const { data, loading, error, reload } = useApi(path)
  const [row, set] = useState(null)
  const columns = fields([
    ['title', 'Name'],
    ['hypothesis', 'Hypothesis', 'area'],
    ['platform', 'Platform', 'sel', platforms],
    ['lane', 'Status', 'sel', lanes],
    ['metric', 'Metric that decides it'],
    ['start', 'Start', 'date'],
    ['end', 'End', 'date'],
    ['result', 'Result and learning', 'area'],
  ])
  return (
    <PageState loading={loading} error={error}>
      <div className="hd">
        <span className="sub">
          One change at a time, one metric, one end date. Adopt what wins, drop what does not.
        </span>
        {edit && (
          <button className="btn sm pri" onClick={() => set({ platform: 'ig', lane: 'Backlog' })}>
            ＋ New experiment
          </button>
        )}
      </div>
      <div className="kan">
        {lanes.map((l) => {
          const rows = data?.items.filter((x) => lane(x) === l) || []
          return (
            <div className="col" key={l}>
              <h4>
                {l} <Pill>{rows.length}</Pill>
              </h4>
              {rows.map((r) => (
                <button
                  className="kc"
                  style={{ width: '100%', textAlign: 'left', color: 'inherit', cursor: edit ? 'pointer' : 'default' }}
                  disabled={!edit}
                  key={r._id}
                  onClick={() => set({ ...r, lane: l })}
                >
                  <b>{r.title}</b>
                  <span className="sm mut">{r.hypothesis}</span>
                  <span className="sub">Metric: {r.metric}</span>
                  <span className="row">
                    <Pill>{PLATFORM_LABEL[r.platform] || r.platform}</Pill>
                    {r.end && <span className="sub">ends {fmtD(r.end)}</span>}
                  </span>
                  {r.result && (
                    <div className="sm">
                      <b>Result:</b> {r.result}
                    </div>
                  )}
                </button>
              ))}
            </div>
          )
        })}
      </div>
      {row && (
        <Editor
          row={row}
          path={path}
          title={row._id ? 'Edit experiment' : 'New experiment'}
          columns={columns}
          reload={reload}
          close={() => set(null)}
          transform={({ lane: stage, ...v }) => {
            if (!v.hypothesis?.trim()) throw Error('Enter a hypothesis.')
            if (v.start && v.end && v.end < v.start) throw Error('End must be on or after the start date.')
            const status = stage === 'Backlog' ? 'Planned' : stage === 'Running' ? 'Running' : 'Concluded'
            return { ...v, status, outcome: status === 'Concluded' ? stage : '' }
          }}
        />
      )}
    </PageState>
  )
}
const ideaPath = '/work/library/idea'
const initial = { impact: 5, confidence: 5, ease: 5, source: 'Team' }
function Brainstorm({ reload }) {
  const { data, error } = useApi('/strategy/audiences')
  const [platform, choose] = useState('ig'),
    [audience, select] = useState(''),
    [ideas, set] = useState([]),
    [busy, wait] = useState(false)
  const current = audience || data?.items[0]?.name
  const run = async () => {
    wait(true)
    const result = await act(() => api.post('/strategy/brainstorm', { platform, audience: current }))
    if (result) set(result.items)
    wait(false)
  }
  const save = async (idea) => {
    wait(true)
    if (
      await act(
        () =>
          api.post(ideaPath, {
            ...initial,
            text: idea.title,
            platform,
            source: 'Claude',
            format: idea.format,
            pillar: idea.pillar,
            notes: [idea.hook, idea.why].join(' '),
          }),
        'Added to idea bank',
      )
    ) {
      set((prev) => prev.filter((i) => i !== idea))
      await reload()
    }
    wait(false)
  }
  return (
    <div style={{ marginTop: 14 }}>
      <Card
        title="Brainstorm with Claude"
        actions={
          <>
            <select
              aria-label="Platform"
              value={platform}
              disabled={busy}
              onChange={(e) => {
                choose(e.target.value)
                set([])
              }}
            >
              {platforms.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              aria-label="Audience"
              disabled={busy}
              value={current || ''}
              onChange={(e) => {
                select(e.target.value)
                set([])
              }}
            >
              {data?.items.map((r) => (
                <option key={r._id}>{r.name}</option>
              ))}
            </select>
            <button className="btn ai sm" disabled={busy || !current} onClick={run}>
              ✦ Suggest 5 ideas
            </button>
          </>
        }
      >
        {error && <p className="note bad">{error}</p>}
        {ideas.map((idea, i) => (
          <div className="sev info" key={i}>
            <div>
              <b>{idea.title}</b>
              <p className="sm">
                Hook: {idea.hook} · {idea.format} · {idea.pillar}
              </p>
              <p className="sub">{idea.why}</p>
              <button disabled={busy} className="btn sm" onClick={() => save(idea)}>
                Add to idea bank
              </button>
            </div>
          </div>
        ))}
      </Card>
    </div>
  )
}
const score = (r) => Math.round((((r.impact ?? 5) + (r.confidence ?? 5) + (r.ease ?? 5)) * 10) / 3) / 10
function IdeaBank({ edit }) {
  const { user, can } = useAuth()
  const { data, error, loading, reload } = useApi(ideaPath)
  const [row, set] = useState(null),
    [busy, wait] = useState(false)
  const rows = [...(data?.items || [])].sort((a, b) => score(b) - score(a))
  const calendar = can('cprod', 'e') && ['owner', 'head', 'writer'].includes(user.role)
  const move = async (r, test) => {
    wait(true)
    if (test)
      await act(
        () =>
          api.post('/work/experiments', {
            title: r.text,
            hypothesis: 'Test whether this idea improves engagement: ' + r.text,
            platform: 'ig',
            status: 'Planned',
          }),
        'Added to Experiments',
      )
    else
      await act(
        () =>
          api.post('/content/items', {
            title: r.text,
            platform: 'ig',
            format: 'reel',
            pillar: 'Education',
            productionType: 'faceless',
            funnel: 'Awareness',
            postDate: addDays(todayIST(), 7),
          }),
        'Added to the content calendar as an idea',
      )
    wait(false)
  }
  return (
    <PageState error={error} loading={loading}>
      <Card
        title="Idea bank, ranked by score"
        actions={
          edit && (
            <button className="btn sm pri" onClick={() => set(initial)}>
              ＋ Add idea
            </button>
          )
        }
      >
        <p className="sub">
          Score = average of Impact, Confidence and Ease (1 to 10). The top ideas become experiments or content.
        </p>
        <Table
          rows={rows}
          cols={[
            {
              l: 'Idea',
              render: (r) =>
                edit && (['owner', 'head'].includes(user.role) || r.createdBy?._id === user._id) ? (
                  <button
                    style={{
                      cursor: 'pointer',
                      background: 'none',
                      border: 0,
                      padding: 0,
                      font: 'inherit',
                      color: 'inherit',
                      textAlign: 'left',
                    }}
                    onClick={() => set(r)}
                  >
                    <b>{r.text}</b>
                  </button>
                ) : (
                  <b>{r.text}</b>
                ),
            },
            { k: 'source', l: 'Source' },
            { k: 'impact', l: 'Impact', n: 1 },
            { k: 'confidence', l: 'Conf.', n: 1 },
            { k: 'ease', l: 'Ease', n: 1 },
            {
              l: 'Score',
              n: 1,
              render: (r) => <Pill c={score(r) >= 7.5 ? 'good' : score(r) >= 6 ? 'warn' : ''}>{score(r)}</Pill>,
            },
            ...(edit
              ? [
                  {
                    k: 'actions',
                    l: '',
                    render: (r) => (
                      <div className="row">
                        {calendar && (
                          <button className="btn sm" disabled={busy} onClick={() => move(r, false)}>
                            To calendar
                          </button>
                        )}
                        <button className="btn sm" disabled={busy} onClick={() => move(r, true)}>
                          Test it
                        </button>
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Card>
      {edit && <Brainstorm reload={reload} />}
      {row && (
        <Editor
          row={row}
          path={ideaPath}
          reload={reload}
          close={() => set(null)}
          title={row._id ? 'Edit idea' : 'Add idea'}
          columns={fields([
            ['text', 'Idea', 'area'],
            ['source', 'Source'],
            ['impact', 'Impact (1-10)', 'number'],
            ['confidence', 'Confidence (1-10)', 'number'],
            ['ease', 'Ease (1-10)', 'number'],
          ])}
          transform={(v) => {
            if (['impact', 'confidence', 'ease'].some((k) => !Number.isInteger(v[k]) || v[k] < 1 || v[k] > 10))
              throw Error('Enter whole scores from 1 to 10.')
            return v
          }}
        />
      )}
    </PageState>
  )
}
export default function Strategy() {
  const { page } = useRoute()
  const { can } = useAuth()
  const [tab, set] = useState('exp')
  const edit = can(page, 'e')
  if (page === 'strategy') return <Audiences edit={edit} />
  if (page === 'intel') return <Market edit={edit} />
  return (
    <>
      <Tabs
        value={tab}
        onChange={set}
        tabs={[
          ['exp', 'Experiments'],
          ['ideas', 'Idea bank'],
          ['libraries', 'Libraries'],
        ]}
      />
      {tab === 'exp' ? <Experiments edit={edit} /> : tab === 'ideas' ? <IdeaBank edit={edit} /> : <Libraries />}
    </>
  )
}
