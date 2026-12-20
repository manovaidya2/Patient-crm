import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import {
  act,
  Card,
  FormModal,
  Kpi,
  PageState,
  Pill,
  ROLE_LABEL,
  Ring,
  Table,
  Tabs,
  fmtD,
  go,
  todayIST,
  toast,
  useApi,
  useRoute,
} from '../components/ui.jsx'
import { Records } from './Outreach.jsx'
import Tech from './Tech.jsx'
import { Checklist } from './OperatingChecks.jsx'

const rhythm = [
  [
    'Every day',
    '10 minutes',
    "Stand-up at 10:30 AM: yesterday's numbers, today's content, blockers. Everyone submits an end-of-day report.",
  ],
  [
    'Every week',
    '45 minutes (Monday)',
    'Weekly marketing review: leads, quality, cost per patient, experiments, content calendar. Three priorities with owners.',
  ],
  [
    'Every month',
    '2 hours',
    'Strategy review: budgets, segments, hiring, partnerships, brand proof, competitor findings. Owner attends.',
  ],
]
const split = [
  ['Strategy and brand', 'Marketing Head, founder, Dr. Garg', 'Research, options, drafts', '—'],
  [
    'Ad management',
    'Approves changes and new campaigns',
    'Daily review, proposals, copy, reports',
    'Alerts, pacing, limits',
  ],
  ['SEO', 'SEO owner approves pages', 'Keyword research, briefs, drafts, audits, schema', 'Rank and indexing tracking'],
  [
    'Written content',
    'Medical reviewer signs off',
    'Blogs, captions, scripts, WhatsApp copy',
    'Calendar and reminders',
  ],
  [
    'Video and photos',
    'Videographer, doctor, parents',
    'Scripts, hooks, shot lists, thumbnails briefs',
    'Pipeline tracking',
  ],
  ['Posting and community', 'Community manager', 'Reply drafts, trend notes', 'Scheduling'],
  ['Reviews and testimonials', 'Care team collects consent', 'Request and reply drafts', 'Review request flow'],
  [
    'Partnerships and events',
    'Partnership executive',
    'Pitches, event plans, follow-up drafts',
    'Pipeline and event metrics',
  ],
  ['Reporting', 'Reads and decides', 'Writes the daily, weekly, monthly summary', 'Pulls the numbers'],
]
const starterSkills = [
  'Content writing',
  'Video storytelling',
  'Reel editing',
  'Meta Ads',
  'Google Ads',
  'SEO and analytics',
  'Compliance and claims',
  'Parent communication',
  'Reporting',
]
const onboarding = {
  perf: [
    'Meta and Google account tour; read the policy for health ads',
    'Shadow the daily number routine; enter numbers independently',
    'Launch a first approved test; present the result',
  ],
  seo: [
    'Search Console access; read the indexing report',
    'Fix first 5 technical items; publish first blog',
    'Own the keyword list and a weekly ranking update',
  ],
  social: [
    'Learn the brand voice and claim rules; read the platform checklists',
    'Post for a week with review; start the reply routine',
    'Own the weekly plan and the growth log',
  ],
  video: [
    'Meet Dr. Garg; learn the script template and shot list',
    'Deliver first 3 reels with review',
    'Run the weekly production slot alone',
  ],
  writer: [
    'Read the brand, claims, 5 pillars and Voice of the parent',
    'Write 5 scripts and 1 blog; get review notes',
    'Run the weekly brainstorm and the monthly plan',
  ],
  partner: [
    'Learn the offer, referral kit and event SOP',
    'Contact first 10 partners; hold one meeting',
    'Run one event end to end',
  ],
  analyst: [
    'Learn the metrics library and the tracking stack',
    'Enter numbers and tag quality daily; send the daily report',
    'Own dashboards and the weekly report',
  ],
  med: [
    'Learn the compliance checklist and claim checker',
    'Review the backlog; agree turnaround time',
    'Sign off weekly with zero misses',
  ],
  head: [
    'Review all SOPs and the scorecards',
    'Run the first weekly review and monthly plan',
    'Own targets, budget and the team rhythm',
  ],
}
const templates = [
  [
    'Reel script template',
    'HOOK (0-3s): the parent\'s exact worry, in their words\nPROBLEM (3-10s): what they notice at home\nINSIGHT (10-35s): one useful, true explanation (doctor)\nPROOF (35-45s): process, 5 pillars, or consented story\nNEXT STEP (45-55s): "Free assessment on WhatsApp, link in bio"\n\nCaption: 2 lines + 3 hashtags + disclaimer\nCheck: no cure / guarantee / before-after',
  ],
  [
    'Content brief template',
    'Topic:\nPlatform and format:\nAudience (segment, age, concern):\nFunnel stage:\nPillar:\nParent question it answers:\nKey message (one sentence):\nProof used:\nCall to action:\nOwner / due / reviewer:',
  ],
  [
    'Weekly review agenda',
    '1. Numbers: qualified leads vs target, cost per patient, consistency\n2. Quality: fake rate, feedback from counsellors\n3. Platforms: scorecards, missed tasks, updates found\n4. Experiments: finished, running, next\n5. Content: next 7 days ready? approvals pending?\n6. Three priorities with owner and date',
  ],
]
const health = [
  ['t1', 'SSL certificate valid and auto-renewing'],
  ['t2', 'Mobile page speed acceptable on home and top 3 pages'],
  ['t3', 'Contact and assessment forms reach the CRM with UTM'],
  ['t4', 'WhatsApp and call buttons work on mobile'],
  ['t5', 'Meta Pixel and GA4 events fire (test weekly)'],
  ['t6', 'Sitemap and robots valid; no accidental noindex'],
  ['t7', 'Backups run and a restore was tested'],
  ['t8', 'Uptime monitoring alerts the right person'],
  ['t9', 'No broken links or 404 on key pages'],
  ['t10', 'Plugins, theme and server updates applied'],
]
const plan = [
  [
    'A. Import now (works today)',
    'Export a report from Meta Ads Manager or Google Ads as CSV, then import it in Paid Ads Hub → Import data. Fills daily numbers, campaigns or creatives in a minute.',
    'Cost: none. Effort: 5 minutes a day.',
  ],
  [
    'B. Reporting connector (fast, paid)',
    'Third-party services such as Supermetrics or Windsor.ai connect Meta, Google, GA4, Instagram and YouTube and pass the data on. Found in the Claude connector directory; none is connected. Check price, data handling and availability for India first.',
    'Cost: monthly subscription. Effort: days.',
  ],
  [
    'C. Developer build (best long term)',
    "Your developer builds direct connectors using each platform's API and the CRM webhook, and writes into this OS on a schedule. Needs account verification and some API approvals.",
    'Cost: development time. Effort: weeks.',
  ],
]
const agents = [
  [
    'Ads agent',
    'Reads Meta and Google results daily, proposes budget, pause and creative changes, applies only approved changes within the Guardrails.',
    'Needs: Meta Ads and Google Ads feeds, Conversions API',
    'Guardrails page (Paid Ads Hub). Human approval for new campaigns, budget increases and any new claim.',
    'Planned',
  ],
  [
    'SEO monitor agent',
    'Pulls Search Console weekly, tracks indexing and rankings, audits the site, writes briefs for the content writer.',
    'Needs: Search Console and GA4 feeds',
    'Never edits the live site; creates tasks and briefs.',
    'Planned',
  ],
  [
    'Reporting agent',
    'Builds the daily, weekly and monthly report and the Owner Dashboard summary; flags problems.',
    'Works today from numbers entered; automatic once feeds connect',
    'Read only.',
    'Working today',
  ],
  [
    'Reputation agent',
    'Watches new reviews and mentions, drafts replies, alerts the responsible person within the deadline.',
    'Needs: Google Business Profile feed (manual logging works today)',
    'Drafts only. A person posts every reply.',
    'Partly working',
  ],
  [
    'Content assistant',
    'Brainstorms ideas, writes scripts and captions, repurposes, checks claims.',
    "Working today inside Lab, Writers' desk, Claim checker",
    'Medical reviewer signs off before posting.',
    'Working today',
  ],
  [
    'Lead quality analyst',
    'Compares quality by source, campaign and creative using Sales feedback; recommends where to shift spend.',
    'Needs: CRM feed with source, campaign and stage',
    'Recommends; does not change budgets.',
    'Planned',
  ],
]
const scale = [
  'Brand kit: logo, colours, tone, photography rules, one-page guide',
  'Template library: reels, carousels, posters, WhatsApp, consent forms',
  'City and branch landing page template',
  'Google Business Profile per branch with consistent naming',
  'Branch-wise filter on every dashboard and report',
  'Local ads structure: one account, one campaign set per city',
  'Branch marketing onboarding SOP and a 30-day checklist',
  'Central team shared across branches; local person for events and partners',
  'Franchise rules: what branches can post, what needs central approval',
  'Reputation and review system per branch',
]
const labels = {
  team: ['Roles & KPIs', 'Operating rhythm', 'Human vs Claude vs system'],
  training: ['Skills matrix', 'Training plan', 'Feedback', '30-60-90 onboarding'],
  sops: ['SOP library', 'Templates & tools'],
  assets: ['Brand and creative assets', 'Tool stack and access', 'Learning library'],
  tech: ['Project board', 'Health checks', 'Completed'],
  connect: ['Data sources', 'How to connect', 'Agents'],
}
const lines = (s) =>
  (s || '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
const copy = (value) =>
  act(async () => {
    await navigator.clipboard.writeText(value)
    toast('Copied')
  })
const percent = (a, b) => (b ? Math.round((100 * a) / b) : 0)
function Stats({ values }) {
  return (
    <div className="grid g4">
      {Object.entries(values).map(([k, v]) => (
        <Kpi key={k} label={k} value={v} />
      ))}
    </div>
  )
}
function Team({ tab, tables, settings, edit, reload }) {
  const { can } = useAuth()
  if (tab === 1)
    return (
      <>
        <div className="grid g3">
          {rhythm.map(([t, sub, text]) => (
            <Card key={t} title={t} sub={sub}>
              {text}
            </Card>
          ))}
        </div>
        <Card title="Reporting rules">
          Every task has an owner and a date; nothing is "someone's job". Daily numbers are entered by 10:30 AM. A
          missing entry is a red flag on the Owner Dashboard. Every post goes through Approval before it is scheduled.
          Every platform scanned weekly for updates; decisions logged. The founder reviews the Owner Dashboard in 2
          minutes and the approvals inbox, nothing else, on a normal day.
        </Card>
      </>
    )
  if (tab === 2)
    return (
      <Card title="Human, Claude agent, or automatic">
        <Table
          rows={split}
          cols={['Work', 'Human decides or does', 'Claude does', 'System does'].map((l, i) => ({
            l,
            render: (r) => r[i],
          }))}
        />
      </Card>
    )
  const table = tables.member,
    people = table.items
  return (
    <>
      <div className="note info">
        Hire in two waves. Wave 1 ({people.filter((p) => p.phase === '1').length} roles) · Wave 2 (
        {people.filter((p) => p.phase === '2').length} roles) · {people.filter((p) => p.st === 'Open').length} open
      </div>
      <Records
        kind="member"
        {...{ table, edit, reload }}
        defaults={{ role: 'social', phase: '2' }}
        actions={
          can('score') && (
            <button className="btn sm" onClick={() => go('score')}>
              Scorecards and KPIs
            </button>
          )
        }
      >
        {(open) => (
          <div className="grid g2">
            {people.map((r) => {
              const { done, total } = settings.progress[r.role] || { done: 0, total: 0 }
              return (
                <Card
                  key={r._id}
                  title={r.title}
                  actions={
                    <div className="row">
                      <Pill>Wave {r.phase}</Pill>
                      <Pill c={r.st === 'Filled' ? 'good' : 'warn'}>{r.st}</Pill>
                      {open && (
                        <button className="btn sm" onClick={() => open(r)}>
                          Edit
                        </button>
                      )}
                    </div>
                  }
                >
                  <div className="row">
                    Person <b>{r.who || '—'}</b>
                  </div>
                  <p className="sm">
                    <b>Owns:</b> {r.kra}
                  </p>
                  <b>KPIs</b>
                  <ul className="sm">
                    {lines(r.kpi).map((k, i) => (
                      <li key={i}>{k}</li>
                    ))}
                  </ul>
                  <div className="row">
                    <Ring size={40} p={percent(done, total)} />
                    <span className="sub">
                      Daily tasks done today: {done} of {total}
                    </span>
                  </div>
                </Card>
              )
            })}
          </div>
        )}
      </Records>
    </>
  )
}
function Training({ tab, tables, settings, edit, reload, save }) {
  const [editing, set] = useState(false)
  const { people, skills = starterSkills } = settings
  if (tab === 3)
    return (
      <div className="grid g3">
        {Object.entries(onboarding).map(([role, steps]) => (
          <Card key={role} title={ROLE_LABEL[role]}>
            {steps.map((s, i) => (
              <p key={s} className="sm">
                <b>{['First 30 days', 'Days 31–60', 'Days 61–90'][i]}</b>
                <br />
                {s}
              </p>
            ))}
          </Card>
        ))}
      </div>
    )
  if (tab === 0)
    return (
      <Card
        title="Skills matrix"
        sub="Rate 1 (new) to 5 (expert). The gaps decide what to train next."
        actions={
          edit && (
            <button className="btn sm" onClick={() => set(true)}>
              Edit skills
            </button>
          )
        }
      >
        {people.length ? (
          <Table
            rows={skills}
            cols={[
              { l: 'Skill', render: (s) => s },
              ...people.map((r) => ({
                k: r._id,
                l: r.who || r.title,
                render: (s) => {
                  const k =
                    'skill_' +
                    r._id +
                    '_' +
                    btoa(encodeURIComponent(s)).replaceAll('/', '_').replaceAll('+', '-').replaceAll('=', '')
                  return (
                    <select
                      disabled={!edit}
                      aria-label={s + ' for ' + (r.who || r.title)}
                      value={settings[k] || 0}
                      onChange={(e) => act(() => save({ [k]: Number(e.target.value) }))}
                    >
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <option key={i} value={i}>
                          {i || '—'}
                        </option>
                      ))}
                    </select>
                  )
                },
              })),
            ]}
          />
        ) : (
          <p>Mark team members as Filled under Team & KPIs to rate them.</p>
        )}
        {editing && (
          <FormModal
            title="Edit skills"
            initial={{ list: skills.join('\n') }}
            fields={[{ k: 'list', l: 'Skills (one per line)', t: 'area', required: true }]}
            onClose={() => set(false)}
            onSubmit={(v) => save({ skills: [...new Set(lines(v.list))] })}
          />
        )}
      </Card>
    )
  const f = tables.fbk.items,
    rated = f.filter((r) => r.rt)
  const table = {
    ...tables.fbk,
    cols: tables.fbk.cols.map((c) =>
      c[0] === 'to' && people.length
        ? [
            'to',
            'To',
            'sel',
            [...new Set([...people.map((p) => p.who || p.title), ...f.map((r) => r.to).filter(Boolean)])],
          ]
        : c,
    ),
  }
  return tab === 1 ? (
    <Records kind="train" table={tables.train} {...{ edit, reload }} defaults={{ for: 'head', due: '' }} />
  ) : (
    <>
      <Stats
        values={{
          'Feedback entries': f.length,
          'Open actions': f.filter((r) => r.st === 'Open').length,
          'Average rating': rated.length ? (rated.reduce((n, r) => n + r.rt, 0) / rated.length).toFixed(1) : '—',
          'This month': f.filter((r) => r.d.startsWith(todayIST().slice(0, 7))).length,
        }}
      />
      <Records kind="fbk" {...{ table, edit, reload }} defaults={{ ty: 'Coaching' }} />
    </>
  )
}
function Tools() {
  const [v, set] = useState({
    'Page URL': 'https://manovaidya.org/autism-treatment-india/',
    Source: 'instagram',
    Medium: 'reel',
    Campaign: 'early-signs-oct',
    Content: 'hook-doctor',
  })
  let link = ''
  try {
    const url = new URL(v['Page URL'])
    if (['http:', 'https:'].includes(url.protocol)) {
      for (const [k, s] of Object.entries(v).slice(1))
        if (s.trim()) url.searchParams.set('utm_' + k.toLowerCase(), s.trim().toLowerCase().replace(/\s+/g, '-'))
      link = url.href
    }
  } catch {
    link = ''
  }
  return (
    <div className="grid g2">
      <Card title="UTM link builder">
        <div className="stack">
          {Object.entries(v).map(([k, s]) => (
            <label className="sm" key={k}>
              {k}
              <input style={{ width: '100%' }} value={s} onChange={(e) => set({ ...v, [k]: e.target.value })} />
            </label>
          ))}
          <code style={{ overflowWrap: 'anywhere' }}>{link || 'Enter a valid page URL'}</code>
          <button className="btn sm" disabled={!link} onClick={() => copy(link)}>
            Copy link
          </button>
        </div>
      </Card>
      {templates.map(([title, text]) => (
        <Card
          title={title}
          key={title}
          actions={
            <button className="btn sm" onClick={() => copy(text)}>
              Copy
            </button>
          }
        >
          <pre
            style={{
              whiteSpace: 'pre-wrap',
              background: 'var(--surface2)',
              padding: 10,
              borderRadius: 8,
              font: '13px/1.55 var(--f-body)',
            }}
          >
            {text}
          </pre>
        </Card>
      ))}
    </div>
  )
}
function Sops({ tab, tables, edit, reload }) {
  const [q, setQ] = useState('')
  if (tab) return <Tools />
  const table = tables.sop
  return (
    <Records
      kind="sop"
      {...{ table, edit, reload }}
      defaults={{ o: 'head', f: 'Weekly' }}
      actions={
        <>
          <input
            type="search"
            aria-label="Search SOPs"
            placeholder="Search SOPs"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <span className="sub">{table.items.length} SOPs.</span>
        </>
      }
    >
      {(open) => (
        <div className="stack">
          {table.items
            .filter((r) => [r.t, r.p, r.st].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
            .map((r) => (
              <details key={r._id} className="acc-i">
                <summary style={{ cursor: 'pointer' }}>
                  <b>{r.t}</b> <Pill>{r.f}</Pill> <Pill c="info">{ROLE_LABEL[r.o]}</Pill>
                </summary>
                <p className="sm mut">{r.p}</p>
                <ol>
                  {lines(r.st).map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
                <p>
                  <b>Measure:</b> {r.k}
                </p>
                <div className="row">
                  <button
                    className="btn sm"
                    onClick={() => copy([r.t, ...lines(r.st).map((s) => '☐ ' + s)].join('\n'))}
                  >
                    Copy as checklist
                  </button>
                  {open && (
                    <button className="btn sm" onClick={() => open(r)}>
                      Edit
                    </button>
                  )}
                </div>
              </details>
            ))}
        </div>
      )}
    </Records>
  )
}
function IT({ tab, tables, edit, reload, save, settings }) {
  const table = tables.tech
  if (tab === 1) {
    const n = health.filter(([k]) => settings[k]?.status === 'ok').length
    return (
      <Card title="Website and tracking health" sub={n + ' of ' + health.length + ' verified OK'}>
        <Table
          rows={health}
          cols={[
            { l: 'Check', render: (r) => r[1] },
            {
              l: 'Status',
              render: ([k, t]) => (
                <select
                  disabled={!edit}
                  aria-label={t}
                  value={settings[k]?.status || 'unknown'}
                  onChange={(e) => act(() => save({ [k]: e.target.value }))}
                >
                  <option value="unknown">Not checked</option>
                  <option value="ok">OK</option>
                  <option value="issue">Issue</option>
                </select>
              ),
            },
            { l: 'Last checked', render: ([k]) => fmtD(settings[k]?.date) },
          ]}
        />
        <p className="sub">Check weekly. Any Issue should become a task on the board.</p>
      </Card>
    )
  }
  if (tab === 2)
    return (
      <Records
        kind="tech"
        table={{ ...table, title: 'Completed work', items: table.items.filter((r) => r.st === 'Done') }}
        edit={edit}
        reload={reload}
        defaults={{ ow: 'analyst', st: 'Done' }}
      />
    )
  const stages = table.cols.find((c) => c[0] === 'st')[3]
  const move = async (r, st) => {
    if (await act(() => api.patch('/publishing/records/tech/' + r._id, { st }))) reload()
  }
  return (
    <Records kind="tech" {...{ table, edit, reload }} defaults={{ pr: 'Medium', ow: 'analyst', due: '' }}>
      {(open) => (
        <div className="kan">
          {stages.map((st, i) => {
            const rows = table.items.filter((r) => r.st === st)
            return (
              <section key={st} className="col">
                <h4>
                  {st}
                  <Pill>{rows.length}</Pill>
                </h4>
                {rows.map((r) => (
                  <div key={r._id} className="kc">
                    <b>{r.t}</b>
                    <div className="row">
                      <Pill c={r.pr === 'High' ? 'bad' : 'info'}>{r.pr}</Pill>
                      {r.ty}
                    </div>
                    <span className="sub">
                      {r.area} · {r.who || ROLE_LABEL[r.ow]} · {fmtD(r.due)}
                    </span>
                    {open && (
                      <div className="row">
                        {i > 0 && (
                          <button className="btn sm" aria-label="Move back" onClick={() => move(r, stages[i - 1])}>
                            ←
                          </button>
                        )}
                        <button className="btn sm" onClick={() => open(r)}>
                          Edit
                        </button>
                        {i < stages.length - 1 && (
                          <button className="btn sm" aria-label="Move forward" onClick={() => move(r, stages[i + 1])}>
                            →
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </section>
            )
          })}
        </div>
      )}
    </Records>
  )
}
function Connect({ tab, tables, edit, reload }) {
  const { can } = useAuth()
  const table = tables.integ,
    rows = table.items,
    count = (st) => rows.filter((r) => r.st === st).length
  if (tab === 1)
    return (
      <>
        <div className="grid g3">
          {plan.map(([title, ...body]) => (
            <Card key={title} title={title}>
              {body.join(' ')}
            </Card>
          ))}
        </div>
        <Card title="Recommended order">
          Start with CSV imports and daily entries. Verify tracking, connect read-only feeds, then enable reviewed
          proposals.
        </Card>
        <Card title="Why not connect directly from this page?">
          Keep credentials on the server. The data source register tracks setup and ownership.
        </Card>
      </>
    )
  if (tab === 2)
    return (
      <>
        <div className="grid g2">
          {agents.map(([t, body, needs, limits, status]) => (
            <Card key={t} title={t} actions={<Pill>{status}</Pill>}>
              <p>{body}</p>
              <p className="sub">{needs}</p>
              <div className="note info">{limits}</div>
            </Card>
          ))}
        </div>
        <Card
          title="Ready-made options in the Claude connector directory"
          sub="Reference options for evaluation. Account connections and availability are unverified."
        >
          <Table
            rows={[
              [
                'Supermetrics, Windsor.ai',
                'Pull Meta Ads, Google Ads, GA4, Instagram and YouTube data into Claude or a sheet',
              ],
              ['Adspirer', 'An agent that plans, launches and runs Google and Meta campaigns'],
              ['OpenSEO, OpenRush', 'SEO audits, rank tracking and competitor analysis'],
              ['Local Falcon', 'Local search visibility and map rankings (useful for Noida)'],
              ['vidIQ', 'YouTube keyword and channel research'],
              ['Google Sheets, Google Drive', 'Read and write sheets and files; a simple bridge for exported reports'],
            ]}
            cols={[
              { l: 'Connector', render: (r) => r[0] },
              { l: 'Purpose', render: (r) => r.slice(1).join(' · ') },
            ]}
          />
        </Card>
      </>
    )
  return (
    <>
      <Stats
        values={{
          'Data sources': rows.length,
          Connected: count('Connected'),
          'Not started': count('Not started'),
          'In progress': count('In progress'),
        }}
      />
      <Records kind="integ" {...{ table, edit, reload }} defaults={{ freq: 'Daily', ow: 'analyst' }} />
      {can('tech') && <Tech />}
    </>
  )
}
function Scale({ tables, settings, edit, reload, save }) {
  const items = settings.checklist || scale
  const count = items.filter((_, i) => settings['check' + i]).length
  return (
    <>
      <div className="grid g21">
        <Records kind="branch" table={tables.branch} edit={edit} reload={reload} />
        <Card title="Franchise-ready marketing">
          <p>
            The goal is one central marketing engine (strategy, content, ads, SEO, reporting) that serves every branch,
            with a local partner executive in each city.
          </p>
          <Ring p={percent(count, items.length)} />
          <div className="sub">
            {count} of {items.length} foundations ready
          </div>
        </Card>
      </div>
      <Checklist title="Scale readiness checklist" items={scale} {...{ settings, save, edit }} />
    </>
  )
}
function Assets({ tab, tables, edit, reload }) {
  const kind = ['asset', 'tool', 'learn'][tab]
  return (
    <>
      <div className="note info">
        {
          [
            'One place for every logo, template and folder. Add the links.',
            'Track subscriptions and access holders. Never enter passwords or secret keys here.',
            'Assign learning resources by role and track deadlines.',
          ][tab]
        }
      </div>
      <Records
        key={kind}
        kind={kind}
        table={tables[kind]}
        {...{ edit, reload }}
        defaults={{ ow: 'head', for: 'head', due: '', ren: '', upd: '' }}
      />
    </>
  )
}
export default function Operating() {
  const { page } = useRoute(),
    { can } = useAuth(),
    [tab, setTab] = useState(0)
  const path = '/publishing/' + page,
    { data, loading, error, reload } = useApi(path)
  const View = { team: Team, training: Training, sops: Sops, assets: Assets, tech: IT, connect: Connect, scale: Scale }[
    page
  ]
  const save = async (v) => {
    await api.patch(path, v)
    await reload()
  }
  return (
    <div className="stack">
      {labels[page] && <Tabs tabs={labels[page].map((l, i) => [i, l])} value={tab} onChange={setTab} />}
      <PageState loading={loading} error={error}>
        {data && <View key={tab} {...data} {...{ tab, save, reload }} edit={can(page, 'e')} />}
      </PageState>
    </div>
  )
}
