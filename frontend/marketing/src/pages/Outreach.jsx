import { useState } from 'react'
import './publishing.css'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/client.js'
import {
  useRoute,
  useApi,
  PageState,
  Card,
  Table,
  LineChart,
  Tabs,
  Kpi,
  Pill,
  Bar,
  FormModal,
  act,
  ROLE_LABEL,
  num,
  inr,
  todayIST,
  fmtD,
  addDays,
  toast,
} from '../components/ui.jsx'
import { fields, rate, sum } from './leadHelpers.js'

const tabs = {
  social: ['Growth by platform', 'Weekly log'],
  growth: ['Referral and retention', 'PR and media', 'Creators', 'Landing pages'],
  orm: ['Reviews inbox', 'Ratings', 'Reply templates', 'Crisis playbook'],
  pr: ['PR pipeline', 'Media contacts', 'Coverage log', 'Story angles', 'Media readiness'],
}
const ready = [
  'Dr. Garg bio, photo and 3 lines of credentials ready',
  'Three talking points on Neuro-Ayurveda, approved by the medical reviewer',
  'Anonymised, consented story examples ready',
  'One-page fact sheet: clinic, approach, 5 pillars, contact',
  'A holding statement for sensitive questions',
  'Media list of 20 relevant outlets and creators',
  'A clear rule: no cure, no guarantee in any interview',
]
const templates = [
  [
    'Positive review',
    "Namaste [Name] ji, thank you for your kind words and for trusting Manovaidya with [child]'s care. We are glad the guidance is helping. Please stay in touch with the team. Wishing your family good health.",
  ],
  [
    'Neutral or mixed',
    'Namaste [Name] ji, thank you for sharing your feedback. We would like to understand how we can serve you better. Please call us on [clinic number] so we can listen and help.',
  ],
  [
    'Critical review',
    'Namaste [Name] ji, we are sorry that your experience did not meet your expectations. Your concern matters to us. Please call [clinic number] so the senior team can listen and resolve this with you personally.',
  ],
  [
    'Question in a review or comment',
    'Thank you for asking, [Name] ji. The best way to answer this properly is a short conversation with our team. You can book a free assessment on WhatsApp: [link].',
  ],
]
const intro = {
  refer:
    'Happy families are the cheapest, most trusted source of new patients. Ask at milestone moments, thank every referrer, and track what happens to each referral.',
  pr: 'Media features, podcasts and guest articles build the proof that "leading Neuro-Ayurveda clinic" needs, and they help Google trust the website.',
  cr: 'Parenting and special-needs creators reach the same families. Start with small collaborations and measure enquiries.',
  lp: 'Every ad and post lands on a page. Track visitors, leads and one test per page.',
}
const crisis = [
  'Do not delete or argue; take a screenshot and log it',
  'Medical team checks facts and the patient record',
  'Reply publicly within 24 hours: empathy, no medical details, offer to talk offline',
  'Call the family and resolve; record the outcome',
  'Learn: update SOP or script if it points to a process gap',
  'Escalate to the owner if legal, safety or media is involved',
]
const today = todayIST()
function Stats({ values }) {
  return (
    <div className="grid g4">
      {Object.entries(values).map(([k, v]) => (
        <Kpi key={k} label={k} value={v} />
      ))}
    </div>
  )
}
export function Records({ kind, table, edit, reload, children, defaults, actions }) {
  const [row, set] = useState(null)
  const path = '/publishing/records/' + kind
  const form = fields(table.cols.map(([k, l, t, o]) => [k, l, t, o === 'ROLES' ? Object.entries(ROLE_LABEL) : o]))
  const initial = Object.fromEntries(form.map((f) => [f.k, f.t === 'sel' ? f.o[0] : f.t === 'date' ? today : '']))
  if (kind === 'orm') Object.assign(initial, { ow: 'social', due: addDays(today, 1) })
  if (kind === 'prpipe') initial.ow = 'head'
  if (kind === 'cwcamp') initial.m = today.slice(0, 7)
  Object.assign(initial,defaults)
  const stages = table.cols.find(([k]) => k === 'st')?.[3]
  const move = async (r, st) => {
    if (await act(() => api.patch(path + '/' + r._id, { st }), 'Stage updated')) reload()
  }
  const cols = form.map(({ k, l, t }) => ({
    k,
    l,
    n: t === 'number',
    render: (r) =>
      k === 'ow'||k==='for' ? ROLE_LABEL[r[k]] : k==='link'&&/^https?:\/\//i.test(r[k])?<a href={r[k]} onClick={e=>e.stopPropagation()} target="_blank" rel="noreferrer">Open link</a>: k === 'st' ? <Pill>{r[k]}</Pill> : t === 'date' ? fmtD(r[k]) : r[k],
  }))
  if (kind === 'lp') cols.push({ l: 'Conversion', render: (r) => rate(r.ld, r.vis) })
  if (kind === 'orm' && edit)
    cols.push({
      l: 'Reply',
      render: (r) => (
        <button
          className="btn sm ai"
          onClick={async (e) => {
            e.stopPropagation()
            const out = await act(() => api.post('/publishing/orm/' + r._id + '/draft'))
            if (out) set({ ...r, resp: out.reply })
          }}
        >
          Draft reply
        </button>
      ),
    })
  return (
    <Card
      title={table.title}
      actions={
        <div className="row">{actions}{edit && (
          <button className="btn pri sm" onClick={() => set(initial)}>
            {table.add}
          </button>
        )}</div>
      }
    >
      {children ? children(edit?set:null) : kind === 'prpipe' ? (
        <div className="pub-board">
          {stages.map((st, i) => {
            const items = table.items.filter((r) => r.st === st)
            return (
              <section key={st}>
                <b>
                  {st} · {items.length}
                </b>
                {items.map((r) => (
                  <article key={r._id}>
                    <button type="button" disabled={!edit} onClick={() => set(r)}>
                      {r.t}
                    </button>
                    <div className="sub">
                      {r.ty} · {ROLE_LABEL[r.ow]} {fmtD(r.due)}
                    </div>
                    {edit && (
                      <div className="row">
                        {i > 0 && (
                          <button className="btn sm" onClick={() => move(r, stages[i - 1])}>
                            ←
                          </button>
                        )}
                        {i < 4 && (
                          <button className="btn sm" onClick={() => move(r, stages[i + 1])}>
                            →
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </section>
            )
          })}
        </div>
      ) : (
        <Table rows={table.items} cols={cols} onRow={edit ? set : undefined} />
      )}
      {row && (
        <FormModal
          title={row._id ? table.title : table.add}
          fields={form}
          initial={row}
          onClose={() => set(null)}
          onSubmit={async (v) => {
            if (row._id) await api.patch(path + '/' + row._id, v)
            else await api.post(path, v)
            await reload()
          }}
          onDelete={
            row._id
              ? async () => {
                  if (window.confirm('Delete this record?')) {
                    await api.del(path + '/' + row._id)
                    await reload()
                  }
                }
              : undefined
          }
        />
      )}
    </Card>
  )
}
function Social({ table }) {
  return (
    <div className="grid g2">
      {table.cols[1][3].map((pl) => {
        const all = table.items.filter((r) => r.pl === pl).reverse(),
          last = all.at(-1),
          rows = all.filter((r) => r.d >= addDays(today, -30) && r.d <= today),
          first = rows[0] || all[0],
          org = sum(rows, 'org'),
          paid = sum(rows, 'paid')
        return (
          <Card
            key={pl}
            title={pl}
            actions={all.some((r) => r.seedKey) && <Pill c="acc">Sample</Pill>}
            sub={last && 'Updated ' + fmtD(last.d)}
          >
            {!last ? (
              <p className="empty">Add weekly numbers in Weekly log.</p>
            ) : (
              <>
                <div className="grid g3">
                  <Kpi label="Followers now" value={num(last.fol)} />
                  <Kpi
                    label="Growth (30 days)"
                    value={first.fol ? num((100 * (last.fol - first.fol)) / first.fol, 1) + '%' : '–'}
                  />
                  <Kpi label="Enquiries (30 days)" value={num(sum(rows, 'enq'))} />
                </div>
                <LineChart
                  h={145}
                  labels={all.map((r) => fmtD(r.d))}
                  series={[{ n: 'Followers', c: '#197969', v: all.map((r) => r.fol || 0) }]}
                />
                <div className="row">
                  Organic {num(org)} · {rate(org, org + paid)} <Pill>Paid {num(paid)}</Pill>
                </div>
                <Bar p={(100 * org) / (org + paid || 1)} />
                <p className="sub">
                  Engagement rate{' '}
                  {sum(rows, 'reach') ? num((100 * sum(rows, 'eng')) / sum(rows, 'reach'), 1) + '%' : '–'} · Cost per
                  paid follower {paid ? inr(sum(rows, 'sp') / paid) : '–'}
                </p>
              </>
            )}
          </Card>
        )
      })}
    </div>
  )
}
export default function Outreach() {
  const { page } = useRoute(),
    { can } = useAuth(),
    edit = can(page, 'e')
  const [tab, change] = useState(0),
    [rating, setRating] = useState(null)
  const path = '/publishing/' + page
  const { data, loading, error, reload } = useApi(path)
  if (!data) return <PageState loading={loading} error={error} />
  const { tables, settings } = data,
    kind = Object.keys(tables)[page === 'social' ? tab - 1 : tab],
    table = tables[kind],
    rows = table?.items || []
  const open = rows.filter((r) => ['New', 'Escalated'].includes(r.st)),
    rated = rows.filter((r) => r.rt)
  const save = async (v) => {
    await api.patch(path, v)
    await reload()
  }
  const ratingFields = [
    ['reviews', 'Reviews now'],
    ['rating', 'Rating now'],
    ['goal', 'New reviews goal / month'],
  ]
  return (
    <div className="stack">
      <Tabs tabs={tabs[page].map((t, i) => [i, t])} value={tab} onChange={change} />
      {page === 'growth' && <div className="note info">{intro[kind]}</div>}
      {page === 'social' && !tab && <Social table={tables.soc} />}
      {kind === 'orm' && (
        <Stats
          values={{
            'New / escalated': open.length,
            Overdue: open.filter((r) => r.due && r.due < today).length,
            'Negative unresolved': rows.filter((r) => r.sent === 'Negative' && r.st !== 'Resolved').length,
            'Average rating': rated.length ? (sum(rated, 'rt') / rated.length).toFixed(1) : '–',
          }}
        />
      )}
      {kind === 'cover' && (
        <Stats
          values={{
            'Coverage pieces': rows.length,
            'Estimated reach': num(sum(rows, 'reach')),
            'Positive tone': rate(rows.filter((r) => r.sent === 'Positive').length, rows.length),
            'This month': rows.filter((r) => r.d?.startsWith(today.slice(0, 7))).length,
          }}
        />
      )}
      {kind === 'refer' && (
        <Stats
          values={{
            Referrals: rows.length,
            ...(settings.partnerReferrals != null ? { 'Partner referrals': settings.partnerReferrals } : {}),
            'Became patient': rows.filter((r) => r.st === 'Became patient').length,
            Conversion: rate(rows.filter((r) => r.st === 'Became patient').length, rows.length),
          }}
        />
      )}
      {table && <Records key={kind} {...{ kind, table, edit, reload }} />}
      {page === 'pr' && tab === 4 && (
        <Card title="Media readiness checklist">
          <div className="stack">
            {ready.map((s, i) => (
              <label key={s}>
                <input
                  type="checkbox"
                  disabled={!edit}
                  checked={!!settings['ready' + i]}
                  onChange={(e) => act(() => save({ ['ready' + i]: e.target.checked }))}
                />{' '}
                {s}
              </label>
            ))}
          </div>
        </Card>
      )}
      {page === 'orm' && tab === 1 && (
        <Card title="Ratings">
          <Table
            rows={['Google', 'Practo', 'Justdial', 'Facebook', 'YouTube'].map((pl, i) => ({ pl, i }))}
            onRow={edit ? setRating : undefined}
            cols={[
              { k: 'pl', l: 'Platform' },
              ...ratingFields.map(([k, l]) => ({ l, render: (r) => settings[k + r.i] ?? '–' })),
            ]}
          />
          {rating && (
            <FormModal
              title={rating.pl}
              fields={ratingFields.map(([k, l]) => ({ k: k + rating.i, l, t: 'number' }))}
              initial={Object.fromEntries(ratingFields.map(([k]) => [k + rating.i, settings[k + rating.i] || 0]))}
              onClose={() => setRating(null)}
              onSubmit={(v) => save(Object.fromEntries(Object.entries(v).map(([k, n]) => [k, Number(n)])))}
            />
          )}
        </Card>
      )}
      {page === 'orm' &&
        tab === 2 &&
        templates.map(([title, body]) => (
          <Card
            key={title}
            title={title}
            actions={
              <button
                className="btn sm"
                onClick={() =>
                  act(async () => {
                    await navigator.clipboard.writeText(body)
                    toast('Copied')
                  })
                }
              >
                Copy
              </button>
            }
          >
            {body}
          </Card>
        ))}
      {page === 'orm' && tab === 3 && (
        <div className="grid g2">
          <Card title="Negative review or crisis">
            <ol className="stack">
              {crisis.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </Card>
          <Card title="Who handles what">
            <div className="stack">
              <div className="note info">
                <b>Normal review</b>
                <br />
                Community manager replies within 24 hours.
              </div>
              <div className="note warn">
                <b>Critical review</b>
                <br />
                Marketing Head replies the same day after speaking to the care team.
              </div>
              <div className="note bad">
                <b>Legal, safety or media</b>
                <br />
                Owner and Dr. Garg decide. Do not reply publicly until they do.
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}
