import { useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { fmtDT, go, useApi } from './ui.jsx'

const subtitles = {
  owner: 'Everything in marketing, on one page',
  pplay: 'What works on each platform, the weekly research log, and the checklist every role follows',
  rdesk: "Only your work: today's plan, your queue, files, research and how you do each step",
  myday: 'Tasks, checklists and reports for each role',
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
