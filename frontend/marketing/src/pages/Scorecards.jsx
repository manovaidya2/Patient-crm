import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Bar, Card, FormModal, num, PageState, Pill, ROLE_LABEL, Ring, Table, Tabs, useApi, useRoute, go } from '../components/ui.jsx'

const BAND = { good: 'var(--good)', warn: 'var(--warn)', bad: 'var(--bad)', none: 'var(--ink3)' }

export function ScoreCard({ card, onManual }) {
  return (
    <Card title={`${card.user.name} · ${ROLE_LABEL[card.user.role]}`} actions={card.score === null ? <Pill>No data</Pill> : <Ring p={card.score} col={BAND[card.band]} />}>
      <div className="stack">
        {card.kras.map((k) => (
          <div key={k.name}>
            <div className="row sm" style={{ justifyContent: 'space-between' }}><b>{k.name} ({k.weight})</b><span>{k.score === null ? 'No data' : `${k.score}%`}</span></div>
            <Bar p={k.score || 0} c={k.score === null ? '' : k.score >= 85 ? 'good' : k.score >= 65 ? 'warn' : 'bad'} />
          </div>
        ))}
        <Table rows={card.kpis} rowKey={(r) => r.name} cols={[
          { k: 'name', l: 'KPI', render: (r) => <>{r.name} {r.key === 'manual' && <Pill>manual</Pill>}</> },
          { k: 'target', l: 'Target', n: 1, render: (r) => `${r.dir === 'min' ? '≥' : '≤'} ${num(r.target)}` },
          { k: 'actual', l: 'Actual', n: 1, render: (r) => (r.actual === null ? <span className="mut">No data</span> : num(r.actual, 1)) },
          { k: 'att', l: 'Score', n: 1, render: (r) => (r.attainment === null ? '–' : `${Math.round(r.attainment)}%`) },
          ...(onManual ? [{ k: 'm', l: '', render: (r) => r.key === 'manual' && <button className="btn sm" onClick={() => onManual(card, r)}>Enter</button> }] : []),
        ]} />
      </div>
    </Card>
  )
}

export default function Scorecards() {
  const { user, can } = useAuth()
  const boss = ['owner', 'head'].includes(user.role)
  const [tab, setTab] = useState(boss ? 'team' : 'me')
  const { params } = useRoute()
  const me = useApi(tab === 'me' ? '/work/scorecards/me' : null)
  const team = useApi(tab === 'team' ? '/work/scorecards/team' : null)
  const [manual, setManual] = useState(null)
  return (
    <>
      <p className="sub" style={{ marginBottom: 10 }}>Scores are always calculated from the data, never typed. A missing value shows “No data” and is left out of the average.</p>
      {boss && <Tabs value={tab} onChange={setTab} tabs={[['team', 'Team'], ['me', 'Mine']]} />}
      {tab === 'me' && <PageState loading={me.loading} error={me.error}>{me.data && (me.data.kpis.length ? <ScoreCard card={me.data} /> : <Card><div className="empty">No KRAs or KPIs are defined for your role.</div></Card>)}</PageState>}
      {tab === 'team' && params.person && <button className="btn sm" onClick={() => go('score')}>Show full team</button>}
      {tab === 'team' && <PageState loading={team.loading} error={team.error}><div className="grid g2">{team.data?.cards.filter(c => !params.person || params.person === c.user._id).map((c) => <ScoreCard key={c.user._id} card={c} onManual={can('score', 'e') ? (card, k) => setManual({ card, k }) : undefined} />)}</div></PageState>}
      {manual && can('score', 'e') && (
        <FormModal title={`${manual.card.user.name}: ${manual.k.name}`} initial={{ value: manual.k.actual ?? '' }} onClose={() => setManual(null)} note={`Period starting ${manual.k.from}. Replace with the automatic source when it exists.`}
          onSubmit={async (v) => { await act(() => api.post('/work/scorecards/manual', { userId: manual.card.user._id, kpi: manual.k.name, value: v.value, note: v.note }), 'Saved'); team.reload() }}
          fields={[{ k: 'value', l: 'Value', t: 'number' }, { k: 'note', l: 'Note', t: 'area' }]} />
      )}
    </>
  )
}
