import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { fmtDT, go, useApi } from './ui.jsx'

const leadIcons = {
  strategy: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  intel: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6',
  lab: 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
  track: 'M2 12h5l3-9 5 18 3-9h4',
  engine: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  ads: 'M13 2L3 14h8l-1 8 11-12h-9z',
  aplan: 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
  adeng: 'M13 2L3 14h8l-1 8 11-12h-9z',
  budget: 'M2 18l7-7 4 4 9-9m-6 0h6v6',
  bridge: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 3a4 4 0 0 1 0 8M18 15a4 4 0 0 1 4 4v2',
  smx: 'M2 18l7-7 4 4 9-9m-6 0h6v6',
}
const subtitles = {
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
  const { can } = useAuth()
  const [open, setOpen] = useState(false)
  const { data, reload } = useApi('/alerts')
  const items = (data?.items || []).filter(({ link }) => !link || can(link.replace(/^#?\//, '').split(/[/?#]/, 1)[0]))
  const ack = async (a) => {
    await api.post(`/tasks/alerts/${a._id}/ack`).catch(() => null)
    reload()
  }
  return (
    <div className="bell" style={{ position: 'relative' }}>
      <button className="btn sm" onClick={() => setOpen((o) => !o)} aria-label={`${items.length} alerts`}>
        🔔 Alerts {items.length > 0 && <span className="ct">{items.length}</span>}
      </button>
      {open && (
        <div className="pop">
          {!items.length && <div className="empty">No open alerts.</div>}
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

export default function Layout({ page, title, children, embedded = false }) {
  const { session, logout, can } = useAuth()
  const [menu, setMenu] = useState(false)
  const switchRole = (event) => {
    const role = event.target.value
    if (role === session.user.role) return
    sessionStorage.setItem('mv_switch_role', role)
    logout()
  }
  return (
    <div className={`app ${embedded ? 'embedded' : ''}`}>
      {!embedded && <nav className={`side ${menu ? 'open' : ''}`} aria-label="Main">
        <div className="logo">
          <div className="mk">M</div>
          <div>
            <b>Manovaidya</b>
            <small>Business OS · Marketing</small>
          </div>
        </div>
        {session.nav.map(([group, pages]) => (
          <div key={group}>
            <div className="ng">{group}</div>
            {pages.map(([key, label]) => (
              <button
                key={key}
                className={`ni ${page === key ? 'on' : ''}`}
                onClick={() => {
                  go(key)
                  setMenu(false)
                }}
              >
                  {leadIcons[key] && <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={leadIcons[key]} /></svg>}
                  {label}
              </button>
            ))}
          </div>
        ))}
        <div style={{ marginTop: 'auto', padding: '16px 10px 0', fontSize: 12, color: 'var(--side-ink2)' }}>
          <div style={{ color: '#fff', fontWeight: 600 }}>{session.user.name}</div>
          <div>{session.user.roleName}</div>
          <button className="btn sm" style={{ marginTop: 8 }} onClick={logout}>
            Sign out
          </button>
        </div>
      </nav>}
      {!embedded && <div className={`scrim ${menu ? 'on' : ''}`} onClick={() => setMenu(false)} />}
      <main className="main">
        <div className="top">
          {!embedded && <button className="btn sm menu" onClick={() => setMenu(true)} aria-label="Open menu">
            ☰
          </button>}
          {subtitles[page] ? <div>
            <h1>{title}</h1>
            <div className="sub">{subtitles[page]} · Your access: {can(page, 'a') ? 'Approve' : can(page, 'e') ? 'Full edit' : 'View only'}</div>
          </div> : <h1>{title}</h1>}
          <div className="sp" />
          <label className="role-switch">
            <span>View as</span>
            <select aria-label="View as Marketing role" value={session.user.role} onChange={switchRole}>
              {(session.roles || []).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
            </select>
          </label>
          <Alerts />
        </div>
        <div className="page">{children}</div>
      </main>
    </div>
  )
}
