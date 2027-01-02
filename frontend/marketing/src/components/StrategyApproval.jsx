import { Fragment, useState } from 'react'
import { api } from '../api/client.js'
import { announceUpdate } from '../api/checkSaves.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, fmtDT, go, Modal, PageState, Pill, useApi } from './ui.jsx'

// Business OS: Marketing Strategy (Head) → Strategy Approval (Owner) → Planning opens.
// Every strategy is written and approved on its own. The hint is the "क्या भरेगा?" column of the Business OS table.
const FIELDS = [
  ['strategyPeriod', 'Strategy Period', 'किस महीने/Quarter के लिए'],
  ['businessObjectives', 'Business Objectives', 'Leads, Appointments, Awareness, Growth'],
  ['targetAudience', 'Target Audience', 'किस प्रकार के Parents और Concerns'],
  ['positioningMessaging', 'Positioning & Messaging', 'किन Core Messages पर Focus'],
  ['platformStrategy', 'Platform Strategy', 'Meta, Google, YouTube, SEO, Social'],
  ['campaignPriorities', 'Campaign Priorities', 'कौन-से Campaigns/Test चलाने हैं'],
  ['contentDirection', 'Content Direction', 'Content Pillars और Priority Topics'],
  ['proposedBudget', 'Proposed Budget', 'Channel-wise Budget Direction'],
  ['successMetrics', 'Success Metrics', 'Qualified Leads, CPQL, Traffic, Reach आदि'],
  ['expectedActions', 'Expected Actions', 'Department-wise Main Initiatives'],
]
const KEYS = ['title', ...FIELDS.map(([k]) => k)]
const MIN_REASON = 10
const MAX_TEXT = 3000
const MAX_TITLE = 200
const TONE = { Draft: '', 'Pending Approval': 'warn', 'Sent Back': 'bad', Approved: 'good' }
// Status line on the card. After an approved strategy is changed, the card shows the change's own status until it is approved again.
const STATUS_HINT = {
  Draft: 'Draft: open to fill in and submit',
  'Pending Approval': 'Waiting for the Owner',
  'Sent Back': 'Sent back: open to revise',
  Approved: 'Approved',
}
const CHANGE_HINT = {
  Draft: 'Changes in draft: open to edit and submit',
  'Pending Approval': 'Changes waiting for the Owner',
  'Sent Back': 'Changes sent back: open to revise',
  Approved: 'Approved again',
}
const statusHint = (s) => (s.changedAfterApproval ? CHANGE_HINT : STATUS_HINT)[s.status]

// Tailwind classes. Config uses the `tw-` prefix; colours come from the theme variables in index.css.
const C = {
  line: 'tw-border-[color:var(--line)]',
  accent: 'tw-border-[color:var(--accent)]',
  bad: 'tw-border-[color:var(--bad)]',
  good: 'tw-border-[color:var(--good)]',
}
const LIST = 'tw-mt-1 tw-grid tw-grid-cols-[repeat(auto-fill,minmax(300px,1fr))] tw-gap-3'
const ACTIONS = 'tw-mt-2.5 tw-flex tw-flex-wrap tw-gap-2'
const FIELD = 'tw-flex tw-min-w-0 tw-flex-col tw-gap-1'
const LABEL = 'tw-text-[13px] tw-font-semibold'
const MUTED_SM = 'tw-text-[12.5px] tw-text-[color:var(--ink3)]'
const TD = 'tw-border-0 tw-border-b tw-border-solid tw-border-[color:var(--line)] tw-px-2.5 tw-py-[9px] tw-text-left tw-align-top'
// Each step's box and number badge, keyed by its state from flowFor().
const STEP_BOX = {
  todo: C.line,
  current: C.accent,
  back: C.bad,
  done: C.good,
  locked: `${C.line} tw-opacity-75`,
}
const STEP_NUM = {
  todo: 'tw-bg-[color:var(--line)] tw-text-[color:var(--ink)]',
  locked: 'tw-bg-[color:var(--line)] tw-text-[color:var(--ink)]',
  current: 'tw-bg-[color:var(--accent-soft)] tw-text-[color:var(--accent)]',
  back: 'tw-bg-[color:var(--bad-soft)] tw-text-[color:var(--bad)]',
  done: 'tw-bg-[color:var(--good-soft)] tw-text-[color:var(--good)]',
}
// Pills on the card's mini progress line.
const MINI = {
  todo: `${C.line} tw-text-[color:var(--ink3)]`,
  locked: `${C.line} tw-text-[color:var(--ink3)] tw-opacity-60`,
  current: `${C.accent} tw-text-[color:var(--accent)]`,
  back: `${C.bad} tw-text-[color:var(--bad)]`,
  done: `${C.good} tw-text-[color:var(--good)]`,
}

const blank = () => Object.fromEntries(KEYS.map((k) => [k, '']))
const pick = (s) => (s ? Object.fromEntries(KEYS.map((k) => [k, s[k] || ''])) : blank())
const title = (s) => s.title || 'Untitled strategy'

// Each step's state (todo, current, back, done, locked) and the note under it, for one strategy.
function flowFor(s) {
  const reopened = s.changedAfterApproval || s.revisionOf
  const revised = reopened || s.status === 'Sent Back' || s.log?.some((entry) => entry.action === 'Sent back')
  const written = { Draft: ['current', 'Draft, not submitted'], 'Sent Back': ['back', 'Sent back: revise and resubmit'], 'Pending Approval': ['done', 'Submitted'], Approved: ['done', 'Written and submitted'] }[s.status] || ['todo', 'Not started']
  const approvedOn = s.decidedAt ? `Approved ${fmtDT(s.decidedAt)}` : 'Approved by the Owner'
  const approval = reopened
    ? ['done', 'Approved earlier']
    : revised
      ? ['done', 'Owner requested changes']
      : ({ 'Pending Approval': ['current', 'Waiting for the Owner'], Approved: ['done', approvedOn] }[s.status] || ['todo', 'After submission'])
  const planning = s.status === 'Approved' ? ['done', 'Plans can get final approval'] : ['locked', 'Opens after approval']
  const steps = [
    { title: 'Strategy', owner: 'Marketing Head', state: revised ? 'done' : written[0], note: revised ? 'Originally submitted' : written[1] },
    { title: 'Approval', owner: 'Owner / Management', state: approval[0], note: approval[1] },
  ]
  if (revised) {
    const change = {
      Draft: ['current', 'Changes in draft'],
      'Sent Back': ['back', 'Revise and resubmit'],
      'Pending Approval': ['current', 'Changes waiting for the Owner'],
      Approved: ['done', 'Changes submitted'],
    }[s.status] || ['todo', 'Changes']
    steps.push({ title: 'Changes', owner: 'Marketing Head', state: change[0], note: change[1] })
    if (s.status === 'Approved') {
      steps.push({ title: 'Approved', owner: 'Owner / Management', state: 'done', note: approvedOn })
    }
  }
  steps.push({ title: 'Planning', owner: 'Marketing Head', state: planning[0], note: planning[1] })
  return steps
}

function Steps({ s }) {
  const flow = flowFor(s)
  return (
    <ol className="tw-m-0 tw-mb-3 tw-mt-1 tw-flex tw-list-none tw-items-stretch tw-gap-2 tw-p-0 max-[720px]:tw-flex-col">
      {flow.map((step, i) => (
        <Fragment key={step.title}>
          {i > 0 && (
            <li aria-hidden="true" className="tw-flex tw-flex-none tw-items-center max-[720px]:tw-hidden">
              <FlowArrow />
            </li>
          )}
          <li
            className={`tw-relative tw-flex tw-min-w-0 tw-flex-1 tw-flex-col tw-gap-[3px] tw-rounded-[10px] tw-border tw-border-solid tw-bg-[color:var(--surface)] tw-pb-2.5 tw-pl-11 tw-pr-3 tw-pt-3 ${STEP_BOX[step.state]}`}
          >
            <span
              className={`tw-absolute tw-left-3 tw-top-3 tw-grid tw-h-[22px] tw-w-[22px] tw-place-items-center tw-rounded-full tw-text-xs tw-font-semibold ${STEP_NUM[step.state]}`}
            >
              {i + 1}
            </span>
            <b>{step.title}</b>
            <span className="sub">{step.owner}</span>
            <span className="tw-text-[12.5px] tw-text-[color:var(--ink)]">{step.note}</span>
          </li>
        </Fragment>
      ))}
    </ol>
  )
}

// The Head's form: strategy name and the ten fields.
function Fields({ value, onChange }) {
  return (
    <div className="tw-my-2 tw-grid tw-grid-cols-2 tw-gap-3 max-[720px]:tw-grid-cols-1">
      <label className={`${FIELD} tw-col-span-full`}>
        <span className={LABEL}>Strategy name</span>
        <input className="tw-w-full" value={value.title} maxLength={MAX_TITLE} onChange={(e) => onChange('title', e.target.value)} />
      </label>
      {FIELDS.map(([k, label, hint]) => (
        <label key={k} className={FIELD}>
          <span className={LABEL}>{label}</span>
          <span className="sub">{hint}</span>
          <textarea className="tw-w-full" rows={3} maxLength={MAX_TEXT} value={value[k]} onChange={(e) => onChange(k, e.target.value)} />
        </label>
      ))}
    </div>
  )
}

// The full submitted content, one row per filled field.
function SubmittedTable({ value }) {
  const rows = FIELDS.filter(([k]) => value?.[k])
  if (!rows.length) return <p className="sub">Nothing filled in yet.</p>
  return (
    <table className="tw-my-2 tw-mb-1 tw-w-full tw-border-collapse tw-text-[13.5px]">
      <thead>
        <tr>
          <th
            scope="col"
            className="tw-border-0 tw-border-b tw-border-solid tw-border-[color:var(--line)] tw-px-2.5 tw-py-[9px] tw-text-left tw-align-top tw-text-xs tw-font-semibold tw-uppercase tw-tracking-[0.04em] tw-text-[color:var(--ink3)]"
          >
            Strategy Field
          </th>
          <th
            scope="col"
            className="tw-border-0 tw-border-b tw-border-solid tw-border-[color:var(--line)] tw-px-2.5 tw-py-[9px] tw-text-left tw-align-top tw-text-xs tw-font-semibold tw-uppercase tw-tracking-[0.04em] tw-text-[color:var(--ink3)]"
          >
            Submitted
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([k, label]) => (
          <tr key={k}>
            <th scope="row" className={`${TD} tw-w-[34%] tw-font-semibold`}>
              {label}
            </th>
            <td className={`${TD} tw-whitespace-pre-wrap`}>{value[k]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// Every action goes through one place: it shows the result and refreshes the list.
function useStrategyActions(reload) {
  const [busy, setBusy] = useState(false)
  const run = async (fn, ok) => {
    setBusy(true)
    const result = await act(fn, ok)
    setBusy(false)
    if (result) {
      announceUpdate('/alerts')
      await reload()
    }
    return result
  }
  return {
    busy,
    create: (body) => run(() => api.post('/strategy/approvals', body), 'Strategy created.'),
    save: (id, body) => run(() => api.put(`/strategy/approvals/${id}`, body), 'Draft saved.'),
    submit: (id, body) => run(() => api.post(`/strategy/approvals/${id}/submit`, body), 'Submitted for approval.'),
    approve: (id) => run(() => api.post(`/strategy/approvals/${id}/approve`), 'Strategy approved. Planning is open.'),
    sendBack: (id, reason) => run(() => api.post(`/strategy/approvals/${id}/send-back`, { reason }), 'Sent back to the Head.'),
    remove: (id) => run(() => api.del(`/strategy/approvals/${id}`), 'Strategy deleted.'),
  }
}

// Card icons: small outline buttons. They stop the click from also opening the card.
const ICON_TONE = {
  edit: 'hover:tw-border-[color:var(--accent)] hover:tw-text-[color:var(--accent)]',
  delete: 'hover:tw-border-[color:var(--bad)] hover:tw-text-[color:var(--bad)]',
}
const ICON_BTN =
  'tw-grid tw-h-7 tw-w-7 tw-flex-none tw-place-items-center tw-rounded-lg tw-border tw-border-solid tw-border-[color:var(--line)] tw-bg-[color:var(--surface)] tw-text-[color:var(--ink2)]'
const IconBtn = ({ label, tone, onClick, children }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    onClick={(e) => {
      e.stopPropagation()
      onClick()
    }}
    className={`${ICON_BTN} ${ICON_TONE[tone]}`}
  >
    {children}
  </button>
)
const ICON_PROPS = { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
const PencilIcon = () => (
  <svg {...ICON_PROPS}>
    <path d="M11 2.5l2.5 2.5L6 12.5H3.5V10z" />
  </svg>
)
const TrashIcon = () => (
  <svg {...ICON_PROPS}>
    <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 8.5h6.6l.7-8.5" />
  </svg>
)
// Arrow between the steps of the flow.
const FlowArrow = () => (
  <svg {...ICON_PROPS} className="tw-flex-none tw-text-[color:var(--ink3)]">
    <path d="M3 8h10M9 4l4 4-4 4" />
  </svg>
)

// One card per strategy: title and icons on top, the flow with arrows, then the status and when it last changed.
function StrategyCard({ s, onOpen, onEdit, onDelete }) {
  const flow = flowFor(s)
  const filled = FIELDS.filter(([k]) => s[k]).length
  const last = s.log?.[s.log.length - 1]
  const open = () => onOpen(s.id)
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          open()
        }
      }}
      className="tw-flex tw-min-w-0 tw-cursor-pointer tw-flex-col tw-gap-2 tw-rounded-xl tw-border tw-border-solid tw-border-[color:var(--line)] tw-bg-[color:var(--surface)] tw-px-4 tw-py-3.5 tw-text-[14px] tw-text-[color:var(--ink)] hover:tw-border-[color:var(--accent)] focus-visible:tw-border-[color:var(--accent)] focus-visible:tw-outline-none"
    >
      <span className="tw-flex tw-min-w-0 tw-items-center tw-gap-2">
        <span className="tw-min-w-0 tw-flex-1 tw-truncate tw-font-semibold">
          #{s.version} · {title(s)}
        </span>
        <Pill c={TONE[s.status]}>{s.status}</Pill>
        {onEdit && (
          <IconBtn label="Edit strategy" tone="edit" onClick={onEdit}>
            <PencilIcon />
          </IconBtn>
        )}
        {onDelete && (
          <IconBtn label="Delete strategy" tone="delete" onClick={onDelete}>
            <TrashIcon />
          </IconBtn>
        )}
      </span>
      <span className={MUTED_SM}>
        {s.strategyPeriod || 'No period set'} · {filled} of {FIELDS.length} fields
      </span>
      <span className="tw-flex tw-flex-wrap tw-items-center tw-gap-1.5 tw-text-xs">
        {flow.map((step, i) => (
          <span key={step.title} className="tw-inline-flex tw-items-center tw-gap-1.5">
            {i > 0 && <FlowArrow />}
            <span className={`tw-rounded-full tw-border tw-border-solid tw-px-2.5 tw-py-0.5 ${MINI[step.state]}`}>{step.title}</span>
          </span>
        ))}
      </span>
      <span className="tw-flex tw-flex-wrap tw-items-baseline tw-justify-between tw-gap-x-3 tw-gap-y-1 tw-text-[12.5px]">
        <span>{statusHint(s)}</span>
        {s.status === 'Approved' && s.decidedAt ? (
          <span className="sub">Approved {fmtDT(s.decidedAt)}</span>
        ) : (
          last && <span className="sub">Updated {fmtDT(last.at)}</span>
        )}
      </span>
    </div>
  )
}

// Owner's approve or send-back for one strategy. The reason box keeps its own text.
function Decision({ busy, onApprove, onSendBack }) {
  const [reason, setReason] = useState('')
  return (
    <div className="tw-mt-2 tw-flex tw-flex-col tw-gap-2">
      <div className={ACTIONS}>
        <button className="btn pri" disabled={busy} onClick={onApprove}>
          Approve strategy
        </button>
      </div>
      <label className={FIELD}>
        <span className={LABEL}>Send back with a reason</span>
        <span className="sub">At least {MIN_REASON} characters. Say what the Head should change.</span>
        <textarea className="tw-w-full" rows={2} maxLength={MAX_TEXT} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <div className={ACTIONS}>
        <button className="btn ghost" disabled={busy || reason.trim().length < MIN_REASON} onClick={() => onSendBack(reason.trim())}>
          Send back to Head
        </button>
      </div>
    </div>
  )
}

// Full details of one strategy: flow, content, the Head's next step, the Owner's decision and history.
export function StrategyReview({ strategy, onClose }) {
  const actions = useStrategyActions(() => announceUpdate('/strategy/approvals'))
  return <StrategyDetails s={strategy} isOwner actions={actions} onClose={onClose} />
}

function StrategyDetails({ s, isHead, isOwner, actions, onEdit, onClose, startConfirm = false }) {
  const approve = async () => {
    if (await actions.approve(s.id)) onClose()
  }
  const sendBack = async (reason) => {
    if (await actions.sendBack(s.id, reason)) onClose()
  }
  const [confirmDelete, setConfirmDelete] = useState(startConfirm)
  const remove = async () => {
    if (await actions.remove(s.id)) onClose()
  }
  // Head and Owner can edit a draft or a sent-back strategy. Only the Owner deletes, and never an approved one.
  const canEdit = (isHead || isOwner) && onEdit && (s.status === 'Draft' || s.status === 'Sent Back' || s.status === 'Approved')
  const canDelete = isOwner
  return (
    <Modal title={`#${s.version} · ${title(s)}`} onClose={onClose} wide>
      <div className="tw-mb-2.5 tw-flex tw-flex-wrap tw-items-center tw-gap-2.5">
        <Pill c={TONE[s.status]}>{s.status}</Pill>
        {s.status === 'Pending Approval' && <span className="sub">Submitted {fmtDT(s.submittedAt)}</span>}
      </div>
      <Steps s={s} />
      {s.status === 'Sent Back' && (
        <div className="note bad tw-my-2">
          <b>Sent back by the Owner.</b> {s.reason}
        </div>
      )}
      <SubmittedTable value={s} />
      {canEdit && (
        <div className={ACTIONS}>
          <button className="btn pri" onClick={() => onEdit(s.id)}>
            {s.status === 'Sent Back' ? 'Edit to revise' : 'Edit strategy'}
          </button>
        </div>
      )}
      {isOwner && s.status === 'Pending Approval' && (
        <div className="tw-mt-2">
          <Decision busy={actions.busy} onApprove={approve} onSendBack={sendBack} />
        </div>
      )}
      {canDelete && (
        <div className={ACTIONS}>
          {confirmDelete ? (
            <>
              <span className="sub tw-self-center">
                {s.status === 'Approved'
                  ? 'Delete this approved strategy? Planning closes if no other strategy is approved.'
                  : 'Delete this strategy for good?'}
              </span>
              <button className="btn tw-border-[color:var(--bad)] tw-text-[color:var(--bad)]" disabled={actions.busy} onClick={remove}>
                Yes, delete
              </button>
              <button className="btn ghost" onClick={() => setConfirmDelete(false)}>
                Keep it
              </button>
            </>
          ) : (
            <button className="btn ghost tw-text-[color:var(--bad)]" onClick={() => setConfirmDelete(true)}>
              Delete strategy
            </button>
          )}
        </div>
      )}
      {s.log?.length > 0 && (
        <details className="tw-mt-3 tw-text-[13px]">
          <summary className="tw-cursor-pointer tw-text-[color:var(--ink)]">History ({s.log.length})</summary>
          {s.log.map((e, i) => (
            <div
              key={i}
              className="tw-flex tw-flex-wrap tw-items-center tw-gap-2 tw-border-0 tw-border-b tw-border-solid tw-border-[color:var(--line)] tw-py-1.5"
            >
              <b>{e.action}</b>
              <span className="sub">{e.byName}</span>
              <span className="sub">{fmtDT(e.at)}</span>
              {e.note && <span className="sub">{e.note}</span>}
            </div>
          ))}
        </details>
      )}
    </Modal>
  )
}

// The Head's form for one strategy. Opening starts from the saved text; closing without saving drops unsaved changes.
function StrategyForm({ s, actions, onClose, canSubmit }) {
  const [draft, setDraft] = useState(() => pick(s))
  const complete = KEYS.every((k) => draft[k].trim())
  const submit = async () => {
    if (await actions.submit(s.id, draft)) onClose()
  }
  return (
    <Modal title={`#${s.version}: ${s.status === 'Sent Back' ? 'Revise strategy' : 'Strategy form'}`} onClose={onClose} wide>
      <p className="sub">Save draft keeps your work. Cancel, Close or a click outside drops unsaved changes.</p>
      {s.status === 'Approved' && (
        <div className="note info tw-my-2">
          Saving changes sends this strategy back to draft on the same card. It goes live again only after the Owner approves the new text.
        </div>
      )}
      <Fields value={draft} onChange={(k, v) => setDraft((d) => ({ ...d, [k]: v }))} />
      {canSubmit && !complete && <p className="sub">Fill in the strategy name and all ten fields to submit.</p>}
      <div className={ACTIONS}>
        <button className="btn ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="btn ghost" disabled={actions.busy} onClick={() => actions.save(s.id, draft)}>
          Save draft
        </button>
        {canSubmit && (
          <button className="btn pri" disabled={actions.busy || !complete} onClick={submit}>
            {s.status === 'Sent Back' ? 'Resubmit for Approval' : 'Submit for Approval'}
          </button>
        )}
      </div>
    </Modal>
  )
}

// New strategy: only a name at first; the form opens right after.
function NewStrategy({ actions, onCreated, onClose }) {
  const [name, setName] = useState('')
  const create = async () => {
    const result = await actions.create({ title: name.trim() })
    // The list comes back newest first, so the strategy just created is the one with the highest version.
    const newest = result?.strategies?.reduce((a, b) => (b.version > a.version ? b : a))
    if (newest) onCreated(newest.id)
  }
  return (
    <Modal title="New strategy" onClose={onClose}>
      <p className="sub">Give it a name, then fill in the ten fields. Each strategy goes to the Owner for its own approval.</p>
      <label className={FIELD}>
        <span className={LABEL}>Strategy name</span>
        <input className="tw-w-full" autoFocus value={name} maxLength={MAX_TITLE} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className={ACTIONS}>
        <button className="btn ghost" onClick={onClose}>
          Cancel
        </button>
        <button className="btn pri" disabled={actions.busy || !name.trim()} onClick={create}>
          Create and fill in
        </button>
      </div>
    </Modal>
  )
}

export default function StrategyApproval({ compact = false }) {
  const { user } = useAuth()
  const { data, loading, error, reload } = useApi('/strategy/approvals')
  const actions = useStrategyActions(reload)
  const isHead = user?.role === 'head'
  const isOwner = user?.role === 'owner'
  const [openId, setOpenId] = useState(null)
  const [formId, setFormId] = useState(null)
  const [newOpen, setNewOpen] = useState(false)
  const [startConfirm, setStartConfirm] = useState(false)
  const closeDetails = () => {
    setOpenId(null)
    setStartConfirm(false)
  }
  const openDelete = (id) => {
    setOpenId(id)
    setStartConfirm(true)
  }
  // Icons a card shows: Edit for the Head and Owner on drafts and sent-back strategies (not on the Owner dashboard), Delete for the Owner except on approved ones.
  const cardActions = (s) => ({
    onEdit: !compact && (isHead || isOwner) && ['Draft', 'Sent Back', 'Approved'].includes(s.status) ? () => setFormId(s.id) : undefined,
    onDelete: isOwner ? () => openDelete(s.id) : undefined,
  })

  const all = data?.strategies || []
  const pending = all.filter((s) => s.status === 'Pending Approval')
  const opened = all.find((s) => s.id === openId)
  const formed = all.find((s) => s.id === formId)
  const editable = formed && (isHead || isOwner) && ['Draft', 'Sent Back', 'Approved'].includes(formed.status)

  if (compact) {
    return (
      <PageState loading={loading} error={error}>
        {data && (
          <section className="card">
            <div className="hd">
              <h3>Pending strategy approvals</h3>
              {pending.length > 0 && <Pill c="warn">{pending.length} waiting for you</Pill>}
            </div>
            {pending.length ? (
              <>
                <p className="sub">Click a strategy for its full details and decision.</p>
                <div className={LIST}>
                  {pending.map((s) => (
                    <StrategyCard key={s.id} s={s} onOpen={setOpenId} {...cardActions(s)} />
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className="sub">Nothing is waiting for approval.</p>
                <p className="sub">{data.planning.message}</p>
                <button className="btn sm ghost" onClick={() => go('strategy')}>
                  Open Strategy &amp; Audiences
                </button>
              </>
            )}
            {opened && (
              <StrategyDetails s={opened} isHead={isHead} isOwner={isOwner} actions={actions} startConfirm={startConfirm} onClose={closeDetails} />
            )}
          </section>
        )}
      </PageState>
    )
  }

  return (
    <PageState loading={loading} error={error}>
      {data && (
        <section className="card">
          <div className="hd">
            <h3>Strategies</h3>
            <span className="sub">
              {data.counts.approved} approved · {data.counts.pending} waiting for approval · {data.counts.draft + data.counts.sentBack} in draft
            </span>
            {(isHead || isOwner) && (
              <button className="btn pri sm" onClick={() => setNewOpen(true)}>
                New strategy
              </button>
            )}
          </div>
          <p className="note info tw-mb-3">{data.planning.message}</p>

          {all.length ? (
            <div className={LIST}>
              {all.map((s) => (
                <StrategyCard key={s.id} s={s} onOpen={setOpenId} {...cardActions(s)} />
              ))}
            </div>
          ) : (
            <p className="sub">No strategy yet.{isHead || isOwner ? ' Use New strategy to start one.' : ''}</p>
          )}

          {opened && (
            <StrategyDetails
              s={opened}
              isHead={isHead}
              isOwner={isOwner}
              actions={actions}
              startConfirm={startConfirm}
              onEdit={(id) => {
                closeDetails()
                setFormId(id)
              }}
              onClose={closeDetails}
            />
          )}
          {editable && <StrategyForm key={formed.id} s={formed} actions={actions} canSubmit={isHead} onClose={() => setFormId(null)} />}
          {newOpen && (
            <NewStrategy
              actions={actions}
              onCreated={(id) => {
                setNewOpen(false)
                setFormId(id)
              }}
              onClose={() => setNewOpen(false)}
            />
          )}
        </section>
      )}
    </PageState>
  )
}
