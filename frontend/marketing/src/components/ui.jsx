/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api/client.js'
import { toast } from './notify.jsx'
import { useInView } from './useInView.js'

export const STEP_LABEL = { topic: 'Topic', kw: 'Keywords', script: 'Script', sappr: 'Script approval', shoot: 'Shoot', make: 'Make video', design: 'Design', edit: 'Edit', final: 'Final approval', sched: 'Schedule', posted: 'Posted' }
/* ---------- formatting ---------- */
export const inr = (v) => (v === null || v === undefined || Number.isNaN(v) ? '–' : `₹${Math.round(v).toLocaleString('en-IN')}`)
export const num = (v, d = 0) => (v === null || v === undefined || Number.isNaN(v) ? '–' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: d }))
export const pct = (v, d = 0) => (v === null || v === undefined || Number.isNaN(v) ? '–' : `${Number(v).toFixed(d)}%`)
export const fmtD = (d) => (d ? new Date(`${String(d).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '–')
export const fmtDT = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–')
export const todayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)
export const addDays = (s, n) => {
  const d = new Date(`${s}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const nextMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}
export const ROLE_LABEL = {
  owner: 'Owner / Founder', head: 'Marketing Head', perf: 'Performance Marketer', seo: 'SEO & Content Strategist', social: 'Social & Community Manager',
  video: 'Video & Creative', editor: 'Video Editor', writer: 'Content Writer & Strategist', partner: 'Partnerships Executive', analyst: 'Marketing Analyst', med: 'Medical Reviewer',
}
export const PLATFORM_LABEL = { ig: 'Instagram', fb: 'Facebook', yt: 'YouTube', wa: 'WhatsApp', gbp: 'Google Business', web: 'Website & Blog', meta: 'Meta Ads', gads: 'Google Ads', rep: 'Reviews & Directories' }
export const FORMAT_LABEL = { reel: 'Reel / Short', carousel: 'Carousel', youtube: 'YouTube long video', blog: 'Blog article', post: 'Post', whatsapp: 'WhatsApp broadcast', story: 'Story', gbp: 'Google Business post' }
export const PROD_LABEL = { doctor: 'Doctor shoot', faceless: 'Faceless video', design: 'Design', text: 'Text', repurpose: 'Repurpose' }

/* ---------- routing (hash based: #/page?x=y) ---------- */
export const parseHash = () => {
  const raw = window.location.hash.replace(/^#\/?/, '')
  const [page, q] = raw.split('?')
  return { page: page || '', params: Object.fromEntries(new URLSearchParams(q || '')) }
}
export const go = (page, params) => {
  const q = params ? new URLSearchParams(params).toString() : ''
  window.location.hash = `/${page}${q ? `?${q}` : ''}`
}
export const useRoute = () => {
  const [r, setR] = useState(parseHash())
  useEffect(() => {
    const f = () => setR(parseHash())
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return r
}

/* ---------- data ---------- */
export function useApi(path) {
  const key = useMemo(() => ({ path }), [path])
  const [result, setResult] = useState(null)
  const requestId = useRef(0)
  const cancel = useCallback(() => { requestId.current++ }, [])
  const load = useCallback((fresh) => {
    if (!path) return
    const id = ++requestId.current
    return api.read(path, fresh).then(
      (data) => { if (requestId.current === id) setResult({ key, data, error: '' }) },
      (error) => { if (requestId.current === id) setResult({ key, data: null, error: error.message }) },
    )
  }, [key, path])
  useEffect(() => {
    load(false)
    return cancel
  }, [load, cancel])
  const reload = useCallback(() => load(true), [load])
  const updateData = useCallback((update) => {
    const cached = api.peek(path)
    setResult((previous) => {
      const data = previous?.key === key ? previous.data : cached
      return data == null ? previous : { key, data: update(data), error: '' }
    })
  }, [key, path])
  useEffect(() => {
    if (!path) return
    const onSave = ({ detail }) => {
      if (detail.path !== path) return
      if (detail.update) updateData(detail.update)
      else reload()
    }
    window.addEventListener('mv:save', onSave)
    return () => window.removeEventListener('mv:save', onSave)
  }, [path, reload, updateData])
  const current = result?.key === key ? result : null
  const cached = current ? undefined : api.peek(path)
  return { data: current?.data ?? cached ?? null, error: current?.error || '', loading: !!path && !current && cached === undefined, reload, updateData }
}

// Keep each row's pending action independent so several rows can save at once.
export function usePendingRows() {
  const active = useRef(new Set())
  const [pending, setPending] = useState(new Map())
  const save = async (id, value, action) => {
    if (active.current.has(id)) return
    active.current.add(id)
    setPending((rows) => new Map(rows).set(id, value))
    try {
      return await action()
    } finally {
      active.current.delete(id)
      setPending((rows) => {
        const next = new Map(rows)
        next.delete(id)
        return next
      })
    }
  }
  return { pending, save }
}

/* ---------- toast (see notify.jsx) ---------- */
export { toast, Toaster } from './notify.jsx'

// Run an API action, toast the result, and report errors.
export const act = async (fn, ok) => {
  try {
    const r = await fn()
    if (ok) toast(ok)
    return r
  } catch (e) {
    toast(e.message, 'error')
    return null
  }
}

/* ---------- building blocks ---------- */
export const Pill = ({ c = '', children }) => <span className={`pill ${c}`}>{children}</span>
export const Card = ({ title, actions, children, className = '', sub }) => (
  <div className={`card ${className}`}>
    {(title || actions) && (
      <div className="hd">
        <div>
          {title && <h3>{title}</h3>}
          {sub && <div className="sub">{sub}</div>}
        </div>
        {actions && <div className="row">{actions}</div>}
      </div>
    )}
    {children}
  </div>
)
export const Kpi = ({ label, value, sub, tone }) => (
  <div className="card kpi">
    <div className="l">{label}</div>
    <div className="v">{value}</div>
    <div className="s">
      {sub} {tone && <Pill c={tone[1]}>{tone[0]}</Pill>}
    </div>
  </div>
)
export const Bar = ({ p, c = '' }) => {
  const [ref, inView] = useInView()
  return (
    <div ref={ref} className="bar" role="progressbar" aria-valuenow={Math.round(p || 0)} aria-valuemin={0} aria-valuemax={100}>
      <i className={`${c} tw-origin-left ${inView ? '[@media(prefers-reduced-motion:no-preference)]:tw-animate-chart-bar' : ''}`} style={{ width: `${Math.max(0, Math.min(100, p || 0))}%` }} />
    </div>
  )
}
export function Ring({ p = 0, size = 54, col = 'var(--c1)' }) {
  const [ref, inView] = useInView()
  const r = size / 2 - 5
  const v = Math.max(0, Math.min(100, p))
  return (
    <span ref={ref} className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface2)" strokeWidth="5" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth="5" strokeLinecap="round" pathLength="100" strokeDasharray={`${v} 100`}
          className={inView ? '[@media(prefers-reduced-motion:no-preference)]:tw-animate-chart-ring' : ''} style={{ '--chart-v': v, '--chart-g': 100 }} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <span>{Math.round(v)}%</span>
    </span>
  )
}
export const tone = (v, good, warn, lowerIsBetter) => {
  if (v === null || v === undefined) return ''
  const a = lowerIsBetter ? v <= good : v >= good
  const b = lowerIsBetter ? v <= warn : v >= warn
  return a ? 'good' : b ? 'warn' : 'bad'
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([k, l]) => (
        <button key={k} role="tab" aria-selected={value === k} className={`tab ${value === k ? 'on' : ''}`} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  )
}

export function Table({ cols, rows, empty = 'Nothing here yet.', rowKey = (r, i) => r._id || i, onRow }) {
  if (!rows?.length) return <div className="empty">{empty}</div>
  return (
    <div className="tw">
      <table className="tbl">
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.k || c.l} className={c.n ? 'n' : ''}>
                {c.l}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)} onClick={onRow ? () => onRow(r) : undefined} style={onRow ? { cursor: 'pointer' } : undefined}>
              {cols.map((c) => (
                <td key={c.k || c.l} className={c.n ? 'n' : ''}>
                  {c.render ? c.render(r) : r[c.k]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export const Loading = () => <div className="empty">Loading…</div>
export const ErrorNote = ({ error }) => (error ? <div className="note bad">{error}</div> : null)
export const PageState = ({ loading, error, children }) => (error ? <ErrorNote error={error} /> : loading ? <Loading /> : children)

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const f = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [onClose])
  return (
    <div className="ovl" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="mod" role="dialog" aria-label={title} style={wide ? { maxWidth: 860 } : undefined}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h3>{title}</h3>
          <button className="btn ghost sm" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Drawer({ title, onClose, children, actions }) {
  useEffect(() => {
    const f = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [onClose])
  return (
    <>
      <div className="scrim on" style={{ display: 'block', position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 85 }} onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={title}>
        <div className="dhd">
          <h3 style={{ flex: 1 }}>{title}</h3>
          {actions}
          <button className="btn ghost sm" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="dbd">{children}</div>
      </aside>
    </>
  )
}

// Field: { k, l, t: text|number|area|sel|date|check|url, o: [[value,label]] | [value], full, ph }
export function Field({ f, value, onChange }) {
  const id = `f_${f.k}`
  const cls = f.full || f.t === 'area' ? 'full' : ''
  const set = (v) => onChange(f.k, v)
  if (f.t === 'checks') return (
    <fieldset className="full pb-formats">
      <legend>{f.l}</legend>
      {f.o.map(([key, label]) => (
        <label key={key}>
          <input type="checkbox" checked={value?.includes(key) || false}
            onChange={(e) => set(e.target.checked ? [...(value || []), key] : value.filter((v) => v !== key))} />
          {label}
        </label>
      ))}
    </fieldset>
  )
  if (f.t === 'check')
    return (
      <label className={`${cls} row`} style={{ flexDirection: 'row', alignItems: 'center' }}>
        <input type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked)} /> {f.l}
      </label>
    )
  const inputType = ['number', 'date', 'time', 'url', 'email', 'password'].includes(f.t) ? f.t : 'text'
  return (
    <label className={cls} htmlFor={id}>
      {f.l}
      {f.t === 'area' ? (
        <textarea id={id} required={f.required} minLength={f.minLength} value={value ?? ''} placeholder={f.ph} onChange={(e) => set(e.target.value)} />
      ) : f.t === 'sel' ? (
        <select id={id} required={f.required} value={value ?? ''} onChange={(e) => set(e.target.value)}>
          {!f.req && <option value="">–</option>}
          {f.o.map((o) => {
            const [v, l] = Array.isArray(o) ? o : [o, o]
            return (
              <option key={v} value={v}>
                {l}
              </option>
            )
          })}
        </select>
      ) : (
        <input id={id} type={inputType} step="any" required={f.required} minLength={f.minLength} autoComplete={f.autoComplete} value={value ?? ''} placeholder={f.ph} onChange={(e) => set(f.t === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />
      )}
    </label>
  )
}

export function FormModal({ title, fields, initial = {}, onSubmit, onClose, onDelete, submitLabel = 'Save', note }) {
  const [v, setV] = useState(initial)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k, x) => setV((o) => ({ ...o, [k]: x }))
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      await onSubmit(v)
      onClose()
    } catch (ex) {
      setErr(ex.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        {note && <div className="note info">{note}</div>}
        <div className="fgrid">
          {fields.map((f) => (
            <Field key={f.k} f={f} value={v[f.k]} onChange={set} />
          ))}
        </div>
        {err && <div className="err">{err}</div>}
        <div className="row end">
          {onDelete && (
            <button type="button" className="btn" style={{ marginRight: 'auto', color: 'var(--bad)' }} onClick={async () => (await act(onDelete, 'Deleted')) !== null && onClose()}>
              Delete
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" type="submit" disabled={busy}>
            {busy ? 'Saving…' : submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/* ---------- charts ---------- */
const niceMax = (v) => {
  const p = 10 ** Math.floor(Math.log10(v || 1))
  const f = v / p
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p
}
export function LineChart({ labels, series, target, targetLabel = 'Target', h = 230, aria = 'Line chart' }) {
  const [ref, inView] = useInView()
  // Full class names are written out literally so Tailwind generates them.
  const reveal = (delayMs, animClass = '[@media(prefers-reduced-motion:no-preference)]:tw-animate-chart-fade') => ({
    className: inView ? animClass : '',
    style: { animationDelay: `${delayMs}ms` },
  })
  const W = 720
  const L = 42
  const R = 14
  const T = 14
  const B = 26
  const n = labels.length
  const mx = niceMax(Math.max(...series.flatMap((s) => s.v), target || 0, 1) * 1.08)
  const x = (i) => L + (n < 2 ? 0 : (i * (W - L - R)) / (n - 1))
  const y = (v) => T + (h - T - B) * (1 - v / mx)
  const step = Math.ceil(n / 7)
  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${h}`} width="100%" role="img" aria-label={aria} style={{ display: 'block', maxWidth: '100%', height: 'auto' }}>
      {[0, 1, 2, 3, 4].map((i) => {
        const v = (mx * i) / 4
        return (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="1" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end">
              {Math.round(v)}
            </text>
          </g>
        )
      })}
      {labels.map((l, i) =>
        i % step === 0 || i === n - 1 ? (
          <text key={i} x={x(i)} y={h - 8} textAnchor="middle">
            {l}
          </text>
        ) : null
      )}
      {target ? (
        <g {...reveal(400)}>
          <line x1={L} x2={W - R} y1={y(target)} y2={y(target)} stroke="var(--accent)" strokeWidth="1.6" strokeDasharray="6 5" />
          <text x={W - R} y={y(target) - 5} textAnchor="end" style={{ fill: 'var(--accent)', fontWeight: 600 }}>
            {targetLabel} {target}
          </text>
        </g>
      ) : null}
      {series.map((s, si) => {
        const pts = s.v.map((v, i) => [x(i), y(v)])
        const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
        const e = pts[pts.length - 1]
        return (
          <g key={s.n}>
            {s.area && pts.length > 0 && (
              <g {...reveal(900 + si * 150)}>
                <path d={`${d} L${e[0]} ${y(0)} L${pts[0][0]} ${y(0)} Z`} fill={s.c} opacity=".13" />
              </g>
            )}
            <path d={d} fill="none" stroke={s.c} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round"
              pathLength="100" strokeDasharray="100" {...reveal(si * 200, '[@media(prefers-reduced-motion:no-preference)]:tw-animate-chart-draw')} />
            {e && (
              <g {...reveal(1100 + si * 150)}>
                {/* Live pulse on the latest point, playing while the chart is on screen */}
                <circle cx={e[0]} cy={e[1]} r="4" fill={s.c}
                  className={inView ? '[@media(prefers-reduced-motion:no-preference)]:tw-animate-chart-pulse' : ''} style={{ transformBox: 'fill-box', transformOrigin: 'center' }} />
                <circle cx={e[0]} cy={e[1]} r="4" fill={s.c} stroke="var(--surface)" strokeWidth="2" />
              </g>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export const Legend = ({ items }) => (
  <div className="legend">
    {items.map((i) => (
      <span key={i.n}>
        <i className="dot" style={{ background: i.c }} />
        {i.n}
      </span>
    ))}
  </div>
)

export const VERDICT_TONE = { Stop: 'bad', Fix: 'warn', Refresh: 'warn', Scale: 'good', Keep: 'info', Learning: '' }
