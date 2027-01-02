import { useEffect, useRef, useState } from 'react'
import './MarketingShell.css'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, fmtDT, go, toast, useApi } from './ui.jsx'
import { StrategyReview } from './StrategyApproval.jsx'

const leadIcons = {
  owner: 'M3 3h7v10H3zM14 3h7v5h-7zM3 17h7v4H3zM14 12h7v9h-7z',
  home: 'M3 10l9-8 9 8v11h-7v-8h-4v8H3z',
  rdesk: 'M3 7h18v14H3zM9 7V3h6v4M7 7v14M17 7v14',
  myday: 'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5',
  perfos: 'M2 19l7-7 4 4 9-10m-7 0h7v7',
  score: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M12 12h.1',
  insights: 'M3 3v18h18M8 16v-4m5 4V6m5 10V9',
  reports: 'M5 3h10l4 4v14H5zM9 12h6m-6 4h6',
  verify: 'M3 6l2 2 4-4M3 16l2 2 4-4m4-8h8m-8 10h8',
  partners:
    'M3 20v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2M6 7a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M17 4q6 3 0 6M18 14q4 1 3 6',
  team: 'M3 7h18v14H3zM9 7V3h6v4M7 7v14M17 7v14',
  training: 'M5 3h15v18H5a2 2 0 0 1 0-4h15M3 19V5a2 2 0 0 1 2-2',
  sops: 'M5 3h15v18H5a2 2 0 0 1 0-4h15M3 19V5a2 2 0 0 1 2-2',
  approve: 'M12 2l9 4v6q0 6-9 10Q3 18 3 12V6z',
  access: 'M12 2l9 4v6q0 6-9 10Q3 18 3 12V6z',
  assets: 'M12 22S3 15 3 10a9 9 0 0 1 18 0c0 5-9 12-9 12M9 10a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  scale: 'M12 22S3 15 3 10a9 9 0 0 1 18 0c0 5-9 12-9 12M9 10a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  settings: 'M5 3v8m0 4v6m7-18v3m0 4v11m7-18v11m0 4v3M2 11h6m1-5h6m1 8h6',
  tech: 'M5 3v8m0 4v6m7-18v3m0 4v11m7-18v11m0 4v3M2 11h6m1-5h6m1 8h6',
  connect: 'M13 2L3 14h8l-1 8 11-12h-9z',
  activity: 'M2 12h5l3-9 5 18 3-9h4',
  content: 'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18',
  cplan: 'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18',
  wdesk: 'M5 20V5q0-2 2-2h12v18H7q-4-1 0-4h12',
  pplay: 'M5 20V5q0-2 2-2h12v18H7q-4-1 0-4h12',
  cauto: 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
  cstrat:
    'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  cprod: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  orgeng: 'M2 18l7-7 4 4 9-9m-6 0h6v6',
  platforms: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  social: 'M2 18l7-7 4 4 9-9m-6 0h6v6',
  seo: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
  seoap: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6',
  trust: 'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  orm: 'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  pr: 'M5 2h9l5 5v15H5zM14 2v6h5M8 13h8M8 17h8',
  growth: 'M13 2L3 14h8l-1 8 11-12h-9z',
  strategy: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  intel: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6',
  lab: 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
  track: 'M2 12h5l3-9 5 18 3-9h4',
  engine:
    'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  ads: 'M13 2L3 14h8l-1 8 11-12h-9z',
  aplan: 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
  adeng: 'M13 2L3 14h8l-1 8 11-12h-9z',
  budget: 'M2 18l7-7 4 4 9-9m-6 0h6v6',
  bridge:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 3a4 4 0 0 1 0 8M18 15a4 4 0 0 1 4 4v2',
  smx: 'M2 18l7-7 4 4 9-9m-6 0h6v6',
}
const subtitles = {
  team: 'Roles, rhythm and accountability',
  training: 'Skills, training plans and feedback',
  sops: 'Processes everyone follows',
  assets: 'Files, subscriptions and skills in one place',
  tech: 'Website, tracking and automation projects',
  connect: 'How live data and agents connect',
  scale: 'One engine for every branch',
  approve: 'Nothing goes live unchecked',
  activity: 'Who added and changed what',
  access: 'Who can see and change what',
  settings: 'Export, import and reset',
  content: 'Plan, write, produce, approve, post',
  cauto: 'Claude fills empty topics and writes each planned piece in its platform format. People review and approve.',
  cstrat: 'Monthly plan that turns into daily writing targets',
  social: 'Followers, organic vs paid growth, engagement',
  seoap: 'The system picks keywords, writes briefs and drafts, checks them and finds opportunities',
  orm: 'Reviews, ratings and replies',
  pr: 'Stories, media, coverage',
  growth: 'Referrals, PR, creators and landing pages',
  partners: 'Referrals and events',
  strategy: 'Who we serve, what we say, where they are in the journey',
  intel: 'Know the field and the parent',
  lab: 'Test one thing at a time',
  engine: "From today's leads to 200 qualified a day",
  ads: 'Meta and Google, with human approval',
  aplan: "Ads run one week ahead: this week we build and approve next week's tests",
  adeng: 'Plan, build, launch, monitor and learn: every ad, every day',
  budget: 'What marketing costs and what it returns',
  bridge: 'Lead flow to Sales, quality feedback to Marketing',
  smx: 'Every lead from ad spend to patient, for Marketing and Sales together',
  perfos: 'KRAs, KPIs, daily reports, OKRs, growth, feedback, warnings, reviews and incentives · Marketing team',
  owner: 'Everything in marketing, on one page',
  home: 'Your day, your numbers, your next steps',
  pplay: 'What works on each platform, the weekly research log, and the checklist every role follows',
  rdesk: "Only your work: today's plan, your queue, files, research and how you do each step",
  myday: 'Tasks, checklists and reports for each role',
  reports: 'Daily, weekly and monthly, ready to send',
  track: 'Enter the numbers and define a good lead',
  insights: 'Results, what we learned and what we changed',
}

function Alerts() {
  const { can, user } = useAuth()
  const [open, setOpen] = useState(false)
  const [review, setReview] = useState(null)
  const { data, reload } = useApi('/alerts')
  const owner = user.role === 'owner' && can('strategy', 'e')
  const requests = owner ? data?.strategyRequests || [] : []
  useEffect(() => {
    if (!owner) return
    const refresh = () => { if (!document.hidden) reload() }
    const timer = setInterval(refresh, 15000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [owner, reload])
  const items = (data?.items || []).filter(({ link }) => !link || can(link.replace(/^#?\//, '').split(/[/?#]/, 1)[0]))
  const count = items.length + requests.length
  const toggle = () => {
    if (!open) reload()
    setOpen(!open)
  }
  const openRequest = async (id) => {
    const result = await act(() => api.read('/strategy/approvals', true))
    if (!result) return
    const strategy = result.strategies.find((s) => s.id === id && s.status === 'Pending Approval')
    if (!strategy) {
      toast('This strategy is no longer waiting for approval.')
      reload()
      return
    }
    setOpen(false)
    setReview(strategy)
  }
  const ack = async (a) => {
    await api.post(`/tasks/alerts/${a._id}/ack`).catch(() => null)
    reload()
  }
  return (
    <div className="bell tw-flex tw-items-center tw-gap-2">
      {requests.length > 0 && (
        <button className="btn sm pri" aria-live="polite" aria-expanded={open} onClick={toggle}>
          {requests.length} {requests.length === 1 ? 'approval' : 'approvals'} pending
        </button>
      )}
      <button className="btn sm" onClick={toggle} aria-expanded={open} aria-label={`${count} alerts`}>
        🔔 Alerts {count > 0 && <span className="ct">{count}</span>}
      </button>
      {owner && review && <StrategyReview strategy={review} onClose={() => setReview(null)} />}
      {open && (
        <div className="pop">
          {!count && <div className="empty">No open alerts.</div>}
          {requests.map((s) => (
            <div key={s._id} className="sev">
              <div className="tw-min-w-0 tw-flex-1 tw-break-words">
                <b>Strategy approval requested</b>
                <div>#{s.version} · {s.title}</div>
                <span className="sub">{fmtDT(s.submittedAt)}</span>
              </div>
              <button className="btn sm pri" onClick={() => openRequest(s._id)}>Review</button>
            </div>
          ))}
          {items.map((a) => (
            <div key={a._id} className={`sev ${a.severity}`}>
              <div style={{ flex: 1 }}>
                <b
                  style={{ cursor: a.link ? 'pointer' : 'default' }}
                  onClick={() => {
                    if (a.link) window.location.hash = a.link
                    setOpen(false)
                  }}
                >
                  {a.text}
                </b>
                <span className="sub">{fmtDT(a.createdAt)}</span>
              </div>
              <button className="btn sm" onClick={() => ack(a)}>
                Done
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const sections = {
  'Lead Engine': 'engine',
  Strategy: 'strategy',
  'Content & platforms': 'content',
  'Growth partners': 'partners',
  'Operating system': 'settings',
}
function MenuIcon({ name, size = 16 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={leadIcons[name] || leadIcons.owner} />
    </svg>
  )
}
function preference(key, initial) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? initial
  } catch {
    return initial
  }
}
function remember(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* Session only. */
  }
}
function MarketingSidebar({ session, page, pending, menu, setMenu, logout }) {
  const [pinned, pin] = useState(() => preference('marketing_sidebar_pinned', false))
  const [expanded, expand] = useState(() => preference('marketing_sidebar_groups', {}))
  const [hover, show] = useState(false)
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 767px)').matches)
  const timer = useRef(null)
  const compact = !mobile && !pinned && !hover
  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px)')
    const resize = () => {
      setMobile(query.matches)
      setMenu(false)
      show(false)
    }
    const close = (e) => {
      if (e.key === 'Escape') setMenu(false)
    }
    query.addEventListener('change', resize)
    document.addEventListener('keydown', close)
    return () => {
      clearTimeout(timer.current)
      query.removeEventListener('change', resize)
      document.removeEventListener('keydown', close)
    }
  }, [setMenu])
  const delayed = (value) => {
    clearTimeout(timer.current)
    if (!pinned && !mobile) timer.current = setTimeout(() => show(value), value ? 120 : 200)
  }
  const link = ([key, label]) => (
    <button
      key={key}
      className={'ni' + (page === key ? ' on' : '')}
      title={compact ? label : undefined}
      aria-label={label}
      aria-current={page === key ? 'page' : undefined}
      onClick={() => {
        clearTimeout(timer.current)
        show(false)
        setMenu(false)
        go(key)
      }}
    >
      <MenuIcon name={key} />
      {!compact && <span>{label}</span>}
      {key === 'approve' && pending > 0 && (
        <span className="mk-count">{compact ? '' : pending > 99 ? '99+' : pending}</span>
      )}
    </button>
  )
  return (
    <>
      <aside
        className={'side mk-rail' + (menu ? ' open' : '') + (compact ? ' compact' : '')}
        inert={mobile && !menu}
        onMouseEnter={() => delayed(true)}
        onMouseLeave={() => delayed(false)}
      >
        {!mobile && (
          <button
            className="mk-pin"
            aria-label={pinned ? 'Unpin sidebar (open on hover)' : 'Keep sidebar open'}
            onClick={() => {
              clearTimeout(timer.current)
              pin(!pinned)
              remember('marketing_sidebar_pinned', !pinned)
              show(false)
            }}
          >
            {pinned ? '‹' : '›'}
          </button>
        )}
        <div className="mk-brand">
          <span>M</span>
          {!compact && <b>Manovaidya Business OS</b>}
          {mobile && (
            <button aria-label="Close navigation" onClick={() => setMenu(false)}>
              ×
            </button>
          )}
        </div>
        <nav aria-label="Main">
          {session.nav.map(([group, pages]) => {
            if (compact || group === 'Overview' || session.nav.length === 1)
              return <div key={group}>{pages.map(link)}</div>
            const active = pages.some(([key]) => key === page)
            const open = active || !!expanded[group]
            return (
              <div key={group} className="mk-group">
                <button
                  className="ni"
                  aria-expanded={open}
                  onClick={() => {
                    const next = { ...expanded, [group]: !open }
                    expand(next)
                    remember('marketing_sidebar_groups', next)
                  }}
                >
                  <MenuIcon name={sections[group]} />
                  <span>{group}</span>
                  {!open && pending > 0 && pages.some(([k]) => k === 'approve') && (
                    <span className="mk-count">{pending > 99 ? '99+' : pending}</span>
                  )}
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d={open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
                  </svg>
                </button>
                {open && <div className="mk-links">{pages.map(link)}</div>}
              </div>
            )
          })}
        </nav>
        <div className="mk-account">
          {!compact && (
            <div>
              <b>{session.user.name}</b>
              <div>{session.user.roleName}</div>
            </div>
          )}
          <button onClick={logout} title="Sign out" aria-label="Sign out">
            ↪
          </button>
        </div>
      </aside>
      <div className={'scrim' + (menu ? ' on' : '')} onClick={() => setMenu(false)} />
    </>
  )
}
export default function Layout({ page, title, children, embedded = false, pending = 0 }) {
  const { session, logout, can, viewAs } = useAuth()
  const [switching, setSwitching] = useState(false)
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [page])
  const switchRole = async (event) => {
    const role = event.target.value
    if (switching || role === session.user.role) return
    if (embedded) {
      setSwitching(true)
      try {
        const next = await viewAs(role)
        if (next?.landing) go(next.landing)
      } catch (error) {
        toast(error.message, 'error')
      } finally {
        setSwitching(false)
      }
      return
    }
    sessionStorage.setItem('mv_switch_role', role)
    logout()
  }
  return (
    <div className={`app marketing-shell ${embedded ? 'embedded' : ''}`}>
      {!embedded && <MarketingSidebar {...{ session, page, pending, menu, setMenu, logout }} />}
      <main className="main">
        <div className="top">
          {!embedded && (
            <button className="btn sm menu" onClick={() => setMenu(true)} aria-label="Open menu">
              ☰
            </button>
          )}
          {subtitles[page] ? (
            <div>
              <h1>
                <MenuIcon name={page} size={20} />
                {title}
              </h1>
              <div className="sub">
                {subtitles[page]} · Your access:{' '}
                {can(page, 'a') ? 'Approve' : can(page, 'e') ? 'Full edit' : 'View only'}
              </div>
            </div>
          ) : (
            <h1>
              <MenuIcon name={page} size={20} />
              {title}
            </h1>
          )}
          <div className="sp" />
          <label className="role-switch">
            <span>View as</span>
            <select aria-label="View as Marketing role" disabled={switching} value={session.user.role} onChange={switchRole}>
              {(session.roles || []).map(([role, label]) => (
                <option key={role} value={role}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Alerts key={session.user.role} />
        </div>
        <div className="page">{children}</div>
      </main>
    </div>
  )
}
