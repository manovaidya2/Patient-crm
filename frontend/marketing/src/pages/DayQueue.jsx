import { useState } from 'react'
import { api } from '../api/client.js'
import ContentItemDrawer from '../components/ContentItemDrawer.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Card, fmtD, FORMAT_LABEL, FormModal, go, Pill, PLATFORM_LABEL, PROD_LABEL, STEP_LABEL, toast } from '../components/ui.jsx'

const actionLabels = {
  topic: 'Add topic', kw: 'Add keywords', script: 'Paste doc link', shoot: 'Mark shot',
  make: 'Mark done', design: 'Mark done', edit: 'Mark done', sched: 'Mark scheduled', posted: 'Add live link',
}

function ReviewLinks({ item }) {
  const { can } = useAuth()
  const links = item.stage === 'sappr' ? [['Script', item.scriptLink]]
    : item.stage === 'edit' ? [['Raw footage', item.files?.raw]]
    : item.stage === 'final' ? [['Final file', item.files?.final], ['Thumbnail A', item.files?.thumbA], ['Thumbnail B', item.files?.thumbB]] : []
  return <div className="row">
    {links.map(([name, href]) => /^https?:\/\//i.test(href) && <a key={name} href={href} target="_blank" rel="noreferrer">{name}</a>)}
    {item.stage === 'sappr' && item.studioPiece && can('wdesk') &&
      <button type="button" className="btn sm" onClick={() => go('wdesk', { piece: item.studioPiece })}>Review Studio script</button>}
  </div>
}

export default function DayQueue({ queue, date, reload }) {
  const { user, can } = useAuth()
  const [piece, setPiece] = useState(null)
  const [dialog, setDialog] = useState(null)
  const review = ['cprod', 'approve', 'rdesk'].some(page => can(page, 'a'))
  const edit = ['cprod', 'cplan', 'rdesk', 'wdesk'].some(page => can(page, 'e'))
  const plans = queue.plans || []
  if (!['cprod', 'approve', 'rdesk', 'cplan', 'wdesk'].some(page => can(page))) return null
  if (!queue.count && !plans.length && !['writer','video','editor','social','seo','owner','head','med'].includes(user.role)) return null

  const studio = async item => {
    const id = item.studioPiece || (await act(() => api.post('/studio', { contentItem: item._id })))?.item._id
    if (id) go('wdesk', { piece: id })
  }
  const decide = (item, back) => {
    const previous = item.route.slice(0, item.route.indexOf(item.stage))
    const thumbs = item.stage === 'final' && item.format === 'youtube'
    setDialog({
      title: back ? 'Send back with feedback' : item.stage === 'final' ? 'Approve final file' : 'Approve script',
      note: <><b>{item.title}</b><ReviewLinks item={item} /></>,
      submitLabel: back ? 'Send back' : 'Approve',
      initial: back ? { to: previous.at(-1) } : {},
      fields: back ? [
        { k: 'to', l: 'Send back to', t: 'sel', o: previous.map(s => [s, STEP_LABEL[s]]), req: true },
        { k: 'reason', l: 'Feedback (at least 10 characters)', t: 'area', required: true, minLength: 10 },
      ] : thumbs ? [{ k: 'thumbChoice', l: 'Choose thumbnail', t: 'sel', o: ['A','B'], required: true }] : [],
      onSubmit: async values => {
        await api.post('/content/items/' + item._id + (back ? '/sendback' : '/approve'), values)
        toast(back ? 'Sent back with feedback' : 'Approved')
        await reload()
      },
    })
  }
  const book = item => setDialog({
    title: 'Book shoot', note: item.title, submitLabel: 'Save shoot',
    initial: { date: item.deadline < date ? date : item.deadline, ...item.work?.shoot },
    fields: [{ k: 'date', l: 'Shoot date', t: 'date', required: true }, { k: 'time', l: 'Time (IST)', t: 'time', required: true },
      { k: 'place', l: 'Place', required: true }, { k: 'minutes', l: 'Minutes', t: 'number', required: true }],
    onSubmit: async ({ date: day, time, place, minutes }) => {
      if (day < date || day > item.postDate || !(minutes > 0) || !place.trim()) throw new Error('Choose a date from today through posting, a location and a positive duration.')
      await api.patch('/content/items/' + item._id, { work: { date: day, time, place, minutes } })
      toast('Shoot saved')
      await reload()
    },
  })

  return <Card title="Content production: your queue" className="dw-gap day-queue"
    sub={<>{queue.count} open · {queue.dueToday} due today · {queue.overdue ? <strong className="err">{queue.overdue} overdue</strong> : 'nothing overdue'}</>}
    actions={<div className="row">
      {can('approve') && <button className="btn sm" onClick={() => go('approve')}>Approvals</button>}
      {can('cplan') && !plans.length && <button className="btn sm" onClick={() => go('cplan')}>Review plan</button>}
      {can('cprod') && <button className="btn sm" onClick={() => go('cprod')}>Open production</button>}
    </div>}>
    {plans.map(p => <div key={p.month} className={'sev ' + (p.due < date ? 'bad' : 'warn')}>
      <div className="work-main">
        <b>Approve the content plan for {new Date(p.month + '-01T00:00:00').toLocaleDateString('en-IN', { month:'long', year:'numeric' })}</b>
        <span className="sm">{p.filled} of {p.total} topics filled · approve by {fmtD(p.due)}{p.due < date && ' (late: scripts are waiting)'}</span>
      </div>
      <button className="btn sm pri" onClick={() => go('cplan', { month: p.month })}>Review plan</button>
    </div>)}
    {!queue.count && <p className="mut">Nothing waiting for you.</p>}
    {queue.top.map(item => {
      const step = item.stage
      const approval = ['sappr','final'].includes(step)
      const feedback = item.sendBacks?.at(-1)
      const plan = step === 'topic' && item.title && can('cplan')
      const shoot = item.work?.shoot
      return <div key={item._id} className={'sev ' + (item.lane === 'fast' || item.overdue ? 'bad' : item.deadline === date ? 'warn' : 'info')}>
        <div className="work-main">
          <button className="day-title" onClick={() => setPiece(item._id)}>{item.lane === 'fast' ? '⚡ ' : item.lane === 'ad' ? '📣 Ad · ' : ''}{item.title || 'Empty slot: ' + (FORMAT_LABEL[item.format] || item.format)}</button>
          <span className="sm">{item.stageLabel} · {PLATFORM_LABEL[item.platform] || item.platform} {FORMAT_LABEL[item.format] || item.format} · {PROD_LABEL[item.productionType]} · due {fmtD(item.deadline)}{item.overdue && <strong> (overdue)</strong>} · posts {fmtD(item.postDate)}</span>
          {feedback?.to === step && <span className="sm err">Feedback · {feedback.reason}</span>}
          <ReviewLinks item={item} />
        </div>
        <div className="row">
          {item.checksTotal > 0 && <button className="btn sm" title="Platform checklist" onClick={() => setPiece(item._id)}>☑ {item.checksDone}/{item.checksTotal}</button>}
          {approval && review && (item.author === user._id ? <Pill c="warn">Another reviewer required</Pill> : <>
            <button className="btn sm pri" onClick={() => decide(item, false)}>{item.owner === 'med' ? 'Doctor approves' : 'Approve'}</button>
            <button className="btn sm" onClick={() => decide(item, true)}>Send back</button>
          </>)}
          {step === 'shoot' && edit && <button className="btn sm" onClick={() => book(item)}>{shoot?.date ? 'Booked ' + fmtD(shoot.date) + ' · ' + shoot.time : 'Book shoot'}</button>}
          {step === 'script' && can('wdesk', item.studioPiece ? 'v' : 'e') && <button className="btn sm pri" onClick={() => studio(item)}>{item.studioPiece ? 'Open in Studio' : 'Write in Studio'}</button>}
          {!approval && edit && <button className="btn sm pri" onClick={() => plan ? go('cplan', { month: item.month }) : setPiece(item._id)}>{plan ? 'Review plan' : actionLabels[step] || 'Open'}</button>}
        </div>
      </div>
    })}
    {piece && <ContentItemDrawer id={piece} onClose={() => setPiece(null)} onChanged={reload} />}
    {dialog && <FormModal {...dialog} onClose={() => setDialog(null)} />}
  </Card>
}
