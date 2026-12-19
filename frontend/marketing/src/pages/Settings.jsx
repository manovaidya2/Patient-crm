import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Card, Field, PageState, useApi } from '../components/ui.jsx'

const GROUPS = [
  ['Brand proof ladder', [['proofPatients', 'Patients treated'], ['proofReviews', 'Google reviews'], ['proofRating', 'Average rating out of 5'], ['proofMedia', 'Media features'], ['proofCases', 'Published case studies']]],
  ['Targets', [['targetQualPerDay', 'Target qualified leads per day'], ['targetCpql', 'Target CPQL ₹'], ['targetCpl', 'Target CPL ₹'], ['targetQualRate', 'Target qualified rate %'], ['totalDailyBudget', 'Total daily budget ₹'], ['metaShareCap', 'Meta share cap %'], ['budgetApprovalLimit', 'Budget change the Head may approve (₹/month)']]],
  ['Task engine', [['verifyPct', 'Verification sample %'], ['burstCount', 'Burst: ticks'], ['burstWindowSec', 'Burst: within seconds'], ['eodDueTime', 'End-of-day report due (HH:MM)', 'text']]],
  ['Content pipeline', [['fastLaneDays', 'Fast lane days per step'], ['fastLaneMaxPct', 'Fast lane alert above % of output'], ['readyTargetPct', 'Ready to post target %'], ['weeklyWriterTarget', 'Writer pieces per week'], ['editorSeparate', 'Video Editor is a separate role', 'check']]],
  ['SEO', [['siteAuthority', 'Site authority (0–100)'], ['sitemapPages', 'Pages in sitemap'], ['indexedPages', 'Pages indexed (until Search Console is connected)']]],
  ['AI', [['aiMonthlyCapUsd', 'Claude monthly cost cap (USD)'], ['aiMode', 'Autopilot mode', 'sel', [['writer_finishes', 'Writer finishes'], ['no_writer', 'No writer (auto-submit at 80%)']]]]],
]
const STEP_DAYS = [['topic', 'Topic'], ['kw', 'Keywords'], ['script', 'Script'], ['sappr', 'Script approval'], ['shoot', 'Shoot'], ['make', 'Make video'], ['design', 'Design'], ['edit', 'Edit'], ['final', 'Final approval'], ['sched', 'Schedule'], ['posted', 'Posted']]

export default function Settings() {
  const { can } = useAuth()
  const { data, loading, error, reload } = useApi('/admin/settings')
  const [s, setS] = useState(null)
  useEffect(() => {
    if (data) setS(data.settings)
  }, [data])
  const edit = can('settings', 'e')
  const set = (k, v) => setS((o) => ({ ...o, [k]: v }))
  return (
    <PageState loading={loading || !s} error={error}>
      {s && (
        <fieldset disabled={!edit} style={{ border: 0, padding: 0, margin: 0 }}>
          <div className="grid g2">
            {GROUPS.map(([g, fields]) => (
              <Card key={g} title={g}>
                <div className="fgrid">{fields.map(([k, l, t, o]) => <Field key={k} f={{ k, l, t: t || 'number', o, req: 1 }} value={s[k]} onChange={set} />)}</div>
              </Card>
            ))}
            <Card title="Owner dashboard targets" sub="Planned shares of qualified leads should total 100%.">
              <div className="fgrid">
                <Field f={{ k: 'finalQualPerDay', l: 'Final goal per day', t: 'number' }} value={s.finalQualPerDay} onChange={set} />
                {Object.entries({ meta: 'Meta Ads', google: 'Google Ads', seo: 'SEO', social: 'Social', ref: 'Partners', events: 'Events' }).map(([k, l]) =>
                  <Field key={k} f={{ k, l: l + ' %', t: 'number' }} value={s.channelMix?.[k]} onChange={(a, v) => set('channelMix', { ...s.channelMix, [a]: v })} />)}
              </div>
            </Card>
            <Card title="Step deadlines (days before posting)">
              <div className="fgrid">{STEP_DAYS.map(([k, l]) => <Field key={k} f={{ k, l, t: 'number' }} value={s.stepDays?.[k]} onChange={(a, v) => set('stepDays', { ...s.stepDays, [a]: v })} />)}</div>
            </Card>
            <Card title="Organic rates and platform split">
              <div className="fgrid">
                {Object.keys(s.organicRates || {}).map((k) => <Field key={k} f={{ k, l: k, t: 'number' }} value={s.organicRates[k]} onChange={(a, v) => set('organicRates', { ...s.organicRates, [a]: v })} />)}
                {Object.keys(s.platformShare || {}).map((k) => <Field key={k} f={{ k, l: `Share ${k} %`, t: 'number' }} value={s.platformShare[k]} onChange={(a, v) => set('platformShare', { ...s.platformShare, [a]: v })} />)}
              </div>
            </Card>
          </div>
          {edit && <div className="row end"><button className="btn pri" type="button" onClick={async () => (await act(() => api.put('/admin/settings', s), 'Settings saved')) && reload()}>Save settings</button></div>}
        </fieldset>
      )}
    </PageState>
  )
}
