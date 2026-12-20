import { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/client.js'
import {
  useApi,
  PageState,
  Card,
  Kpi,
  Table,
  Tabs,
  Pill,
  FormModal,
  act,
  todayIST,
  fmtD,
  addDays,
} from '../components/ui.jsx'
import SeoCommand from './SeoCommand.jsx'
const tasks = [
  ['Pull Search Console data and update rankings', 'Weekly · Mon', 'Auto', 3],
  ['Find opportunities (page-2 keywords, low-CTR titles, falling pages)', 'Weekly · Mon', 'Auto', 3],
  ['Choose next keywords from the map', 'Weekly · Mon', 'Auto', 2],
  ['Write content briefs', '2 a week', 'Auto', 4],
  ['Write article drafts', '2 a week', 'Auto + review', 16],
  ['Doctor medical review of drafts', '2 a week, 15 min each', 'Person', 2],
  ['On-page SEO check (keyword placement, meta, links, FAQ, schema)', 'Every article', 'Auto', 4],
  ['Internal link suggestions', 'Every article', 'Auto', 2],
  ['Publish to the website', '2 a week', 'Auto + approve', 3],
  ['Request indexing / submit sitemap', 'Every article', 'Auto', 1],
  ['Rewrite titles and meta for low-CTR pages', 'Monthly', 'Auto + approve', 2],
  ['Refresh 3 older articles', 'Monthly', 'Auto + review', 4],
  ['Google Business posts', 'Weekly', 'Auto + approve', 2],
  ['Reply to Google reviews', 'Daily, 5 min', 'Auto + approve', 3],
  ['Citation and directory listings', 'Monthly', 'Person', 3],
  ['Backlink outreach emails (drafted)', 'Weekly', 'Auto + approve', 4],
  ['Backlink relationships, PR, podcasts', 'Monthly', 'Person', 3],
  ['Technical health check (speed, errors, broken links)', 'Weekly', 'Auto', 2],
  ['Monthly SEO report', 'Monthly', 'Auto', 3],
  ['Strategy review with Marketing Head', 'Monthly, 30 min', 'Person', 1],
]
const road = [
  [
    'Month 1',
    'Fix the foundation',
    'Search Console verified, all service pages indexed, Dr. Garg author page, medical-review line on every page, Google Business complete, 10 citations (same name, address, phone everywhere), sitemap clean, page speed 70+ on mobile.',
    '2 articles a week · GBP post weekly',
  ],
  [
    'Months 2–3',
    'Local + money pages',
    'Create "Autism treatment in Noida" and "Neuro-Ayurveda Development System" pages; strengthen the 6 service pages; first 2 clusters (Ayurveda & neurodevelopment, Local) fully covered.',
    '2 to 3 articles a week · 8 links a month',
  ],
  [
    'Months 4–6',
    'Topical authority',
    'Autism, ADHD and Speech clusters: 12 to 15 articles each, all linking to the pillar page. Start refreshing month-1 articles. YouTube videos embedded in articles.',
    '3 articles a week · 10 links a month · refresh 3 a month',
  ],
  [
    'Months 7–12',
    'Scale and defend',
    'Parent guidance cluster, comparison and question pages, consented case-style stories, PR and podcasts with Dr. Garg; city pages for Ghaziabad, Gurugram, Delhi (only with real local value).',
    '3 articles a week · 12 links a month · refresh 5 a month',
  ],
]
const tabs = [
  ['auto', 'Autopilot'],
  ['road', '12-month plan'],
  ['kw', 'Keyword map'],
  ['art', 'Content engine'],
  ['cal', 'Publishing calendar'],
  ['opp', 'Opportunities'],
  ['links', 'Backlinks'],
  ['tech', 'Technical & local'],
  ['setup', 'Automation setup'],
]
const today = todayIST(),
  mon = addDays(today, -((new Date(today).getUTCDay() + 6) % 7))
export default function SeoAutopilot() {
  const [tab, set] = useState('auto'),
    [form, open] = useState(null)
  const { can } = useAuth(),
    edit = can('seoap', 'e')
  const path = '/publishing/seoap',
    { data, loading, error, reload } = useApi(path)
  const keywords = useApi('/seo/keywords')
  const s = data?.settings || {},
    items = keywords.data?.items || [],
    per = s.perWeek || 2
  const save = async (v) => {
    await api.patch(path, v)
    await reload()
  }
  const done = (i) => 'run' + i + '_' + mon
  const check = (k) => (
    <input
      aria-label={'Complete ' + k}
      type="checkbox"
      disabled={!edit}
      checked={!!s[k]}
      onChange={(e) => act(() => save({ [k]: e.target.checked }))}
    />
  )
  const planned = items.filter((k) => !['Published', 'Live'].includes(k.status))
  return (
    <div className="stack">
      <Tabs tabs={tabs} value={tab} onChange={set} />
      <PageState loading={loading} error={error}>
        {['auto', 'setup'].includes(tab) && (
          <>
            <div className="grid g4">
              <Kpi label="Keywords" value={items.length} />
              <Kpi label="Ranking in top 10" value={items.filter((k) => k.ranks?.at(-1)?.position <= 10).length} />
              <Kpi label="Articles / week" value={per} />
              <Kpi label="This week" value={tasks.filter((_, i) => s[done(i)]).length + ' / ' + tasks.length} />
            </div>
            <Card
              title={tab === 'auto' ? 'This week · ' + fmtD(mon) : 'Automation setup'}
              sub="Modes describe the plan. Confirm completed work here after running it in the connected tool."
              actions={
                edit && (
                  <button
                    className="btn sm"
                    onClick={() =>
                      open({
                        title: 'Publishing calendar',
                        fields: [{ k: 'perWeek', l: 'Articles / week', t: 'number', required: true }],
                        initial: { perWeek: per },
                      })
                    }
                  >
                    Edit cadence
                  </button>
                )
              }
            >
              <Table
                rows={tasks.map(([task, frequency, mode, hours], i) => ({ task, frequency, mode, hours, i }))}
                cols={[
                  { l: 'Done', render: (r) => check(done(r.i)) },
                  { k: 'task', l: 'Task' },
                  { k: 'frequency', l: 'Frequency' },
                  { l: 'Mode', render: (r) => <Pill>{r.mode}</Pill> },
                  { k: 'hours', l: 'Hours' },
                  {
                    l: '',
                    render: (r) => {
                      const dest = /link|citation/i.test(r.task)
                        ? 'links'
                        : /google business|technical|speed/i.test(r.task)
                          ? 'tech'
                          : /keyword|rank/i.test(r.task)
                            ? 'kw'
                            : /opportun|search console/i.test(r.task)
                              ? 'opp'
                              : 'art'
                      return (
                        <button className="btn sm" onClick={() => set(dest)}>
                          Open
                        </button>
                      )
                    },
                  },
                ]}
              />
            </Card>
          </>
        )}
        {tab === 'road' && (
          <div className="stack">
            {road.map(([m, t, body, sub], i) => (
              <Card key={m} title={m + ' · ' + t} sub={sub} actions={check('road' + i)}>
                {body}
              </Card>
            ))}
          </div>
        )}
        {tab === 'cal' && (
          <PageState loading={keywords.loading} error={keywords.error}>
            <div className="grid g2">
              {Array.from({ length: 8 }, (_, i) => {
                const date = addDays(mon, 7 * i),
                  k = 'week' + date.replaceAll('-', ''),
                  text =
                    s[k] ??
                    planned
                      .slice(i * per, (i + 1) * per)
                      .map((r) => r.keyword)
                      .join('\n')
                return (
                  <Card
                    key={date}
                    title={'Week of ' + fmtD(date)}
                    actions={
                      edit && (
                        <button
                          className="btn sm"
                          onClick={() =>
                            open({
                              title: fmtD(date),
                              fields: [{ k, l: 'Planned articles', t: 'area' }],
                              initial: { [k]: text },
                            })
                          }
                        >
                          Edit
                        </button>
                      )
                    }
                  >
                    <div style={{ whiteSpace: 'pre-line' }}>{text || 'No articles planned'}</div>
                  </Card>
                )
              })}
            </div>
          </PageState>
        )}
        {tab === 'tech' && (
          <>
            <SeoCommand embeddedTab="pages" />
            <SeoCommand embeddedTab="gbp" />
          </>
        )}
        {['kw', 'opp', 'art', 'links'].includes(tab) && <SeoCommand key={tab} embeddedTab={tab} />}
        {form && (
          <FormModal
            {...form}
            onClose={() => open(null)}
            onSubmit={async (v) => {
              if ('perWeek' in v && (!Number.isInteger(v.perWeek) || v.perWeek < 1 || v.perWeek > 30))
                throw Error('Choose 1–30 articles per week')
              await save(v)
            }}
          />
        )}
      </PageState>
    </div>
  )
}
