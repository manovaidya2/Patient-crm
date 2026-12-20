import { useState } from 'react'
import { api } from '../api/client.js'
import { act, Card, PageState, Bar, FormModal, useApi } from '../components/ui.jsx'
const compliance = [
  'No cure, guarantee or "permanent" claim anywhere in the creative or caption',
  'No before and after images or videos unless written consent and policy check done',
  'Written consent saved for every name, face, voice or story',
  'No wording that tells the viewer they have a condition (personal attributes)',
  'Superlatives ("best", "No.1") have evidence we can show',
  'Medical reviewer has checked facts and signed off',
  'Disclaimer present: results vary; consult a doctor',
  'Ayurveda advertising rules reviewed for the claims used',
  'Platform policy (Meta health and wellness, Google healthcare) checked',
]
export function Checklist({ title, items: defaults, settings, edit, save }) {
  const items = settings.checklist || defaults
  const [editing, setEditing] = useState(false)
  const reset = () => Object.fromEntries(items.map((_, i) => ['check' + i, false]))
  const count = items.filter((_, i) => settings['check' + i]).length
  return (
    <Card
      title={title}
      sub={count + ' of ' + items.length + ' complete'}
      actions={
        edit && (
          <div className="row">
            <button className="btn sm" onClick={() => setEditing(true)}>
              Edit checklist
            </button>
            <button className="btn sm" disabled={!count} onClick={() => act(() => save(reset()))}>
              Reset ticks
            </button>
          </div>
        )
      }
    >
      {editing && (
        <FormModal
          title="Edit checklist"
          initial={{ text: items.join('\n') }}
          fields={[{ k: 'text', l: 'One item per line', t: 'area', required: true }]}
          onClose={() => setEditing(false)}
          onSubmit={(v) => {
            const checklist = [
              ...new Set(
                v.text
                  .split('\n')
                  .map((x) => x.trim())
                  .filter(Boolean),
              ),
            ]
            const checked = new Set(items.filter((_, i) => settings['check' + i]))
            return save({
              ...reset(),
              checklist,
              ...Object.fromEntries(checklist.map((s, i) => ['check' + i, checked.has(s)])),
            })
          }}
        />
      )}
      <Bar p={(100 * count) / items.length} />
      <div className="stack" style={{ marginTop: 12 }}>
        {items.map((item, i) => (
          <label className="row" key={item}>
            <input
              disabled={!edit}
              type="checkbox"
              checked={!!settings['check' + i]}
              onChange={(e) => act(() => save({ ['check' + i]: e.target.checked }))}
            />
            {item}
          </label>
        ))}
      </div>
    </Card>
  )
}
export function Compliance({ edit }) {
  const path = '/publishing/approve',
    { data, loading, error, reload } = useApi(path)
  return (
    <PageState loading={loading} error={error}>
      <Checklist
        title="Before anything goes live"
        items={compliance}
        settings={data?.settings || {}}
        edit={edit}
        save={async (patch) => {
          await api.patch(path, patch)
          await reload()
        }}
      />
    </PageState>
  )
}
export function ClaimChecker() {
  const [text, set] = useState(''),
    [result, show] = useState(null)
  return (
    <Card title="Claim checker" sub="Check a script, ad or caption before approval.">
      <div className="stack">
        <textarea
          aria-label="Text to check"
          rows={6}
          value={text}
          onChange={(e) => {
            set(e.target.value)
            show(null)
          }}
        />
        <button
          className="btn pri"
          disabled={!text.trim()}
          onClick={async () => show(await act(() => api.post('/work/claims/scan', { text })))}
        >
          Check claims
        </button>
        {result &&
          (result.issues.length ? (
            result.issues.map((r, i) => (
              <div key={i} className={'note ' + (r.severity === 'block' ? 'bad' : 'warn')}>
                <b>{r.matches.join(', ')}</b> · {r.reason || r.label}
              </div>
            ))
          ) : (
            <div className="note good">No flagged phrases. Medical review still applies.</div>
          ))}
      </div>
    </Card>
  )
}
