import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Card, Field, PageState, Pill, toast, useApi } from '../components/ui.jsx'

function importSettings(current, value) {
  if (Array.isArray(current)) {
    if (!Array.isArray(value) || value.some((x) => typeof x !== 'string' && typeof x !== 'number'))
      throw Error('Invalid list in settings file')
    return value
  }
  if (current && typeof current === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid settings object')
    return Object.fromEntries(
      Object.entries(current).map(([k, v]) => [k, Object.hasOwn(value, k) ? importSettings(v, value[k]) : v]),
    )
  }
  if (typeof current !== typeof value || (value === null && current !== null)) throw Error('Invalid setting type')
  return value
}

function downloadJSON(value, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

function DataTools({ data, edit, setS, reload, dirty }) {
  const { user } = useAuth()
  const owner = edit && user.role === 'owner'
  const status = useApi('/admin/data/status')
  const refreshStatus = status.reload
  const [pending, confirm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, showError] = useState('')
  const [connected, connect] = useState(navigator.onLine)
  useEffect(() => {
    const online = () => {
      connect(true)
      refreshStatus()
    }
    const offline = () => connect(false)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
    }
  }, [refreshStatus])
  const live = connected && !!status.data && !status.error
  const { days = 0, campaigns = 0, proposals = 0 } = status.data || {}
  const samples = days + campaigns + proposals > 0
  async function run(fn) {
    setBusy(true)
    showError('')
    try {
      await fn()
    } catch (e) {
      showError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function backup() {
    const file = await api.get('/admin/data/export')
    downloadJSON(file, 'manovaidya-marketing-os-' + file.createdAt.replace(/[:.]/g, '-'))
    return file.revision
  }
  async function upload(file) {
    if (!file) return
    await run(async () => {
      if (file.size > 42 * 1024 * 1024) throw Error('Choose a Marketing backup under 42 MB.')
      let payload
      try {
        payload = JSON.parse(await file.text())
      } catch {
        throw Error('That file could not be read. Choose a JSON backup.')
      }
      if (payload?.version === 1 && payload.settings) {
        setS(importSettings(data.settings, payload.settings))
        toast('Imported for review. Save settings to apply.')
        return
      }
      if (
        !owner ||
        payload?.version !== 'manovaidya-marketing-v1' ||
        !payload.signature ||
        !payload.data ||
        !Number.isInteger(payload.records)
      )
        throw Error('Choose a Marketing OS export from this workspace.')
      confirm({ action: 'import', backup: payload, revision: await backup() })
    })
  }
  const execute = () =>
    run(async () => {
      const { action } = pending
      if (action === 'clear-sample') {
        const result = await api.post('/admin/data/clear-sample', { confirm: action })
        toast(result.removed + ' sample rows removed')
      } else {
        await api.post('/admin/data/replace', { ...pending, confirm: action })
        setS(null)
        await reload()
        toast(action === 'reset' ? 'Marketing reset to the starting version' : 'Data imported')
      }
      confirm(null)
      window.dispatchEvent(new Event('mv:review-changed'))
      await status.reload()
    })
  const cancel = (
    <button
      type="button"
      className="btn sm"
      disabled={busy}
      onClick={() => {
        confirm(null)
        showError('')
      }}
    >
      Cancel
    </button>
  )
  const accept = (label) => (
    <button type="button" className="btn sm" style={{ color: 'var(--bad)' }} disabled={busy || !live} onClick={execute}>
      {label}
    </button>
  )
  const blocked = busy || !!pending || !live
  return (
    <div className="grid g2 settings-data" style={{ marginBottom: 14 }}>
      <Card
        title="Your data"
        actions={
          <Pill c={live && !dirty ? 'good' : 'warn'}>
            {live
              ? dirty
                ? 'Unsaved settings'
                : 'Saved · live sync'
              : status.loading
                ? 'Checking connection…'
                : 'Check connection'}
          </Pill>
        }
      >
        <p className="sm">
          {live
            ? 'Saved entries are shared through the Marketing API and survive reloads.'
            : status.loading
              ? 'Checking the shared store…'
              : 'The shared store is unavailable. Check your connection before making changes.'}
        </p>
        {status.error && (
          <button className="btn sm" onClick={refreshStatus}>
            Retry connection
          </button>
        )}
        <div className="stack" style={{ marginTop: 12 }}>
          {owner ? (
            <div className="row">
              <button
                className="btn"
                disabled={blocked}
                onClick={() =>
                  run(async () => {
                    await backup()
                    toast('Export ready')
                  })
                }
              >
                <svg
                  aria-hidden="true"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth="2"
                  fill="none"
                >
                  <path d="M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6" />
                </svg>
                Export all data (JSON)
              </button>
              <label className="btn">
                Import data
                <input
                  type="file"
                  accept=".json,application/json"
                  disabled={blocked}
                  hidden
                  onChange={(e) => {
                    upload(e.target.files[0])
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
          ) : (
            <p className="sub">Only the Marketing Owner can export, replace or clear shared data.</p>
          )}
          {pending?.action === 'import' && (
            <div className="sev warn">
              <div>
                <b>Replace shared Marketing data?</b>
                <p className="sm">
                  The selected backup contains {pending.backup.records} records. Check that the current backup
                  downloaded before continuing. Unsaved settings will be discarded.
                </p>
                <div className="row">
                  {accept('Yes, import data')}
                  {cancel}
                </div>
              </div>
            </div>
          )}
          <div className={'sev ' + (samples ? 'warn' : 'good')}>
            <div>
              <b>
                {!live
                  ? 'Sample count unavailable'
                  : days
                    ? days === 1
                      ? '1 day of sample numbers is in the log'
                      : days + ' days of sample numbers are in the log'
                    : 'No sample numbers in the log'}
              </b>
              <span className="sm">Sample days show as “Sample”. Clear them once you have real data.</span>
              {live && (
                <div className="sub">
                  {campaigns} sample campaigns · {proposals} sample proposals
                </div>
              )}
              {pending?.action === 'clear-sample' ? (
                <>
                  <p className="sm">
                    Remove sample numbers, campaigns and proposals? Manually corrected daily entries are retained.
                  </p>
                  <div className="row">
                    {accept('Yes, clear sample data')}
                    {cancel}
                  </div>
                </>
              ) : (
                <button
                  className="btn sm"
                  style={{ marginTop: 6 }}
                  disabled={!owner || !samples || blocked}
                  onClick={() => confirm({ action: 'clear-sample' })}
                >
                  Clear sample data
                </button>
              )}
            </div>
          </div>
          <div className="sev bad">
            <div>
              <b>Reset everything</b>
              <span className="sm">
                Returns the shared Marketing workspace to its starting version. Replaces working records and settings
                with defaults, sample numbers and starter records.
              </span>
              {pending?.action === 'reset' ? (
                <>
                  <p className="sm">
                    This affects all Marketing users. Verify the backup downloaded before continuing.
                  </p>
                  <div className="row">
                    {accept('Yes, reset everything')}
                    {cancel}
                  </div>
                </>
              ) : (
                <button
                  className="btn sm"
                  style={{ marginTop: 6 }}
                  disabled={!owner || blocked}
                  onClick={() => run(async () => confirm({ action: 'reset', revision: await backup() }))}
                >
                  Reset…
                </button>
              )}
            </div>
          </div>
          {busy && (
            <div className="sub" role="status">
              Processing Marketing data…
            </div>
          )}
          {(error || status.error) && (
            <div className="note bad" role="alert">
              {error || status.error}
            </div>
          )}
          <div className="sub">
            Backup and reset cover Marketing working data only. Accounts, permissions, audit and job history, compliance
            rules, task templates, brand voice, uploaded files and other CRM modules stay separate. Keep exports
            private. Restore requires the same workspace and backup key.
          </div>
        </div>
      </Card>
      <Card title="What is live and what comes next">
        <div className="stack sm">
          <div className="sev good">
            <div>
              <b>Working now</b>Daily data entry and dashboards, platform tasks and scorecards, content calendar and
              pipeline, SEO tracker, ads hub with approvals, testimonials and consent, partnerships and events, SOPs,
              roles and My Day, reports and the claim checker.
            </div>
          </div>
          <div className="sev info">
            <div>
              <b>Developer build</b>Automatic feeds from Meta Ads, Google Ads, Analytics, Search Console and the CRM
              depend on connector setup. Claude assistance requires a server API key. Check Integrations & Agents for
              connection and job status.
            </div>
          </div>
          <details>
            <summary style={{ cursor: 'pointer' }}>Marketing settings only</summary>
            <div className="row" style={{ marginTop: 10 }}>
              <button
                className="btn sm"
                onClick={() => downloadJSON({ version: 1, settings: data.settings }, 'manovaidya-marketing-settings')}
              >
                Export settings (JSON)
              </button>
              {edit && (
                <>
                  <button
                    className="btn sm"
                    disabled={blocked}
                    onClick={() => {
                      setS({ ...data.settings, ...data.defaults })
                      toast('Defaults loaded for review. Save settings to apply.')
                    }}
                  >
                    Reset settings
                  </button>
                  <button className="btn sm" onClick={() => setS(null)}>
                    Discard changes
                  </button>
                </>
              )}
            </div>
            <p className="sub">Use Import data for a settings-only file. Review values below before saving.</p>
          </details>
        </div>
      </Card>
    </div>
  )
}

const GROUPS = [
  [
    'Brand proof ladder',
    [
      ['proofPatients', 'Patients treated'],
      ['proofReviews', 'Google reviews'],
      ['proofRating', 'Average rating out of 5'],
      ['proofMedia', 'Media features'],
      ['proofCases', 'Published case studies'],
    ],
  ],
  [
    'Targets',
    [
      ['targetQualPerDay', 'Target qualified leads per day'],
      ['targetCpql', 'Target CPQL ₹'],
      ['targetCpl', 'Target CPL ₹'],
      ['targetQualRate', 'Target qualified rate %'],
      ['totalDailyBudget', 'Total daily budget ₹'],
      ['metaShareCap', 'Meta share cap %'],
      ['budgetApprovalLimit', 'Budget change the Head may approve (₹/month)'],
    ],
  ],
  [
    'Task engine',
    [
      ['verifyPct', 'Verification sample %'],
      ['burstCount', 'Burst: ticks'],
      ['burstWindowSec', 'Burst: within seconds'],
      ['eodDueTime', 'End-of-day report due (HH:MM)', 'text'],
    ],
  ],
  [
    'Content pipeline',
    [
      ['fastLaneDays', 'Fast lane days per step'],
      ['fastLaneMaxPct', 'Fast lane alert above % of output'],
      ['readyTargetPct', 'Ready to post target %'],
      ['weeklyWriterTarget', 'Writer pieces per week'],
      ['editorSeparate', 'Video Editor is a separate role', 'check'],
    ],
  ],
  [
    'SEO',
    [
      ['siteAuthority', 'Site authority (0–100)'],
      ['sitemapPages', 'Pages in sitemap'],
      ['indexedPages', 'Pages indexed (until Search Console is connected)'],
    ],
  ],
  [
    'AI',
    [
      ['aiMonthlyCapUsd', 'Claude monthly cost cap (USD)'],
      [
        'aiMode',
        'Autopilot mode',
        'sel',
        [
          ['writer_finishes', 'Writer finishes'],
          ['no_writer', 'No writer (auto-submit at 80%)'],
        ],
      ],
    ],
  ],
]
const STEP_DAYS = [
  ['topic', 'Topic'],
  ['kw', 'Keywords'],
  ['script', 'Script'],
  ['sappr', 'Script approval'],
  ['shoot', 'Shoot'],
  ['make', 'Make video'],
  ['design', 'Design'],
  ['edit', 'Edit'],
  ['final', 'Final approval'],
  ['sched', 'Schedule'],
  ['posted', 'Posted'],
]

export default function Settings() {
  const { can } = useAuth()
  const { data, loading, error, reload } = useApi('/admin/settings')
  const [draft, setS] = useState(null)
  const s = draft ?? data?.settings
  const edit = can('settings', 'e')
  const set = (k, v) => setS((o) => ({ ...(o ?? s), [k]: v }))
  return (
    <PageState loading={loading || !s} error={error}>
      {data && <DataTools data={data} edit={edit} setS={setS} reload={reload} dirty={!!draft} />}
      {s && (
        <fieldset disabled={!edit} style={{ border: 0, padding: 0, margin: 0 }}>
          <div className="grid g2">
            {GROUPS.map(([g, fields]) => (
              <Card key={g} title={g}>
                <div className="fgrid">
                  {fields.map(([k, l, t, o]) => (
                    <Field key={k} f={{ k, l, t: t || 'number', o, req: 1 }} value={s[k]} onChange={set} />
                  ))}
                </div>
              </Card>
            ))}
            <Card title="Owner dashboard targets" sub="Planned shares of qualified leads should total 100%.">
              <div className="fgrid">
                <Field
                  f={{ k: 'finalQualPerDay', l: 'Final goal per day', t: 'number' }}
                  value={s.finalQualPerDay}
                  onChange={set}
                />
                {Object.entries({
                  meta: 'Meta Ads',
                  google: 'Google Ads',
                  seo: 'SEO',
                  social: 'Social',
                  ref: 'Partners',
                  events: 'Events',
                }).map(([k, l]) => (
                  <Field
                    key={k}
                    f={{ k, l: l + ' %', t: 'number' }}
                    value={s.channelMix?.[k]}
                    onChange={(a, v) => set('channelMix', { ...s.channelMix, [a]: v })}
                  />
                ))}
              </div>
            </Card>
            <Card title="Step deadlines (days before posting)">
              <div className="fgrid">
                {STEP_DAYS.map(([k, l]) => (
                  <Field
                    key={k}
                    f={{ k, l, t: 'number' }}
                    value={s.stepDays?.[k]}
                    onChange={(a, v) => set('stepDays', { ...s.stepDays, [a]: v })}
                  />
                ))}
              </div>
            </Card>
            <Card title="Organic rates and platform split">
              <div className="fgrid">
                {Object.keys(s.organicRates || {}).map((k) => (
                  <Field
                    key={k}
                    f={{ k, l: k, t: 'number' }}
                    value={s.organicRates[k]}
                    onChange={(a, v) => set('organicRates', { ...s.organicRates, [a]: v })}
                  />
                ))}
                {Object.keys(s.platformShare || {}).map((k) => (
                  <Field
                    key={k}
                    f={{ k, l: `Share ${k} %`, t: 'number' }}
                    value={s.platformShare[k]}
                    onChange={(a, v) => set('platformShare', { ...s.platformShare, [a]: v })}
                  />
                ))}
              </div>
            </Card>
          </div>
          {edit && (
            <div className="row end">
              <button
                className="btn pri"
                type="button"
                onClick={async () => {
                  if (await act(() => api.put('/admin/settings', s), 'Settings saved')) {
                    await reload()
                    setS(null)
                  }
                }}
              >
                Save settings
              </button>
            </div>
          )}
        </fieldset>
      )}
    </PageState>
  )
}
