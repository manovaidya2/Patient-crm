import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { go, parseHash, ROLE_LABEL, toast, useRoute } from '../components/ui.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import brandMark from '../assets/manovaidya-mark.jpg'
import './Login.css'

const waves = Array.from({ length: 56 }, (_, i) => (
  <path key={i} d={`M-30 ${640 + i * 4} C250 ${310 + i * 11} 420 ${1120 - i * 8} 830 ${590 + i * 3} S1280 ${250 - i * 3} 1500 ${470 - i * 6}`} />
))

function LightWaves() {
  return <svg className="ml-waves" aria-hidden="true" viewBox="0 0 1440 900" preserveAspectRatio="none" fill="none">
    <defs>
      <linearGradient id="login-wave" x1="0" x2="1">
        <stop stopColor="#b871ff" /><stop offset=".27" stopColor="#a25afb" />
        <stop offset=".46" stopColor="#ffc586" /><stop offset=".66" stopColor="#fa984f" /><stop offset="1" stopColor="#d39bff" />
      </linearGradient>
    </defs>
    <g stroke="url(#login-wave)" strokeWidth=".85">{waves}</g>
  </svg>
}

function pull(event) {
  if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const button = event.currentTarget
  const rect = button.getBoundingClientRect()
  button.style.setProperty('--pull-x', ((event.clientX - rect.left) / rect.width - .5) * 9 + 'px')
  button.style.setProperty('--pull-y', ((event.clientY - rect.top) / rect.height - .5) * 6 + 'px')
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  )
}

function ArrowIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8h9.5M9 4.5L12.5 8 9 11.5" />
    </svg>
  )
}

export default function Login() {
  const { login } = useAuth()
  const { page, params } = useRoute()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [err, setErr] = useState('')
  const [success, setSuccess] = useState(false)
  const [busy, setBusy] = useState(false)
  const [demo, setDemo] = useState(null)
  const [switchRole, setSwitchRole] = useState(() => sessionStorage.getItem('mv_switch_role') || '')
  const creating = page === 'access' && params.create === 'login'
  const heading = creating ? 'Create a role login' : switchRole ? `Sign in as ${ROLE_LABEL[switchRole] || switchRole}` : 'Welcome back'
  const instructions = creating
    ? 'Sign in with an account that can edit Roles & Access to create a team login.'
    : 'Sign in with your marketing account to continue.'

  useEffect(() => {
    if (!import.meta.env.DEV || !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) return
    let active = true
    api.get('/auth/demo-credentials').then((data) => {
      if (active && data.accounts.length) setDemo(data)
    }).catch(() => {})
    return () => { active = false }
  }, [])

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const s = await login(identifier, password, () => {
        setSuccess(true)
        return new Promise(resolve => setTimeout(resolve, 600))
      })
      sessionStorage.removeItem('mv_switch_role')
      if (!creating && switchRole && switchRole !== s.user.role) {
        toast(`Signed in as ${s.user.roleName || ROLE_LABEL[s.user.role] || s.user.role} using this account's permissions.`)
      }
      // If the session expired while the user was on a page, sign them back into that page
      // (when this role can open it) instead of always jumping to the landing page.
      const returnPage = parseHash().page
      const canReturn = !creating && !!returnPage && s.nav.some(([, pages]) => pages.some(([key]) => key === returnPage))
      if (!creating || s.user.role !== 'owner' || !['e', 'a'].includes(s.access.access)) {
        if (!canReturn) go(s.landing)
        if (creating) toast('Creating a role login requires edit access to Roles & Access.', 'info')
      }
    } catch (ex) {
      setSuccess(false)
      setErr(ex.message)
    } finally {
      setBusy(false)
    }
  }
  const clearRole = () => {
    sessionStorage.removeItem('mv_switch_role')
    setSwitchRole('')
    setErr('')
  }

  const toggleCreate = () => {
    clearRole()
    if (creating) go('')
    else go('access', { create: 'login' })
  }

  return (
    <main className="ml-screen">
      <LightWaves />
      <div className="ml-wrap">
        <section className="ml-hero" aria-label="Marketing CRM">
          <div className="ml-brand">
            <img src={brandMark} width="48" height="48" alt="" />
            <div>Manovaidya<small>Business OS</small></div>
          </div>
          <div className="ml-copy">
            <p className="ml-kicker">Marketing CRM</p>
            <h2>Plan campaigns.<br />Publish content.<br /><em>Track every lead.</em></h2>
          </div>
        </section>

        <section className="ml-panel" aria-labelledby="marketing-login-title">
          <div className="ml-dock" role="group" aria-label="Login options" data-create={creating}>
            <button type="button" aria-pressed={!creating} disabled={busy} onClick={() => creating && toggleCreate()}>Sign in</button>
            <button type="button" aria-pressed={creating} disabled={busy} onClick={() => !creating && toggleCreate()}>Create role login</button>
          </div>
          <h1 id="marketing-login-title">{heading}</h1>
          <p id="marketing-login-help">{instructions}</p>
          <form onSubmit={submit} aria-describedby="marketing-login-help" aria-busy={busy}>
            <div>
              <label htmlFor="marketing-identifier">Email or username</label>
              <div className="ml-input">
                <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></svg>
                <input id="marketing-identifier" name="identifier" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false}
                  placeholder="you@manovaidya.com" value={identifier} onChange={e => setIdentifier(e.target.value)} readOnly={busy} required />
              </div>
            </div>
            <div>
              <label htmlFor="marketing-password">Password</label>
              <div className="ml-input">
                <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v3"/></svg>
                <input id="marketing-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password"
                  placeholder="Enter your password" value={password} onChange={e => setPassword(e.target.value)} readOnly={busy} required />
                <button type="button" aria-controls="marketing-password" aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword(v => !v)}>{showPassword ? 'Hide' : 'Show'}</button>
              </div>
            </div>
            {err && <p className="ml-error" role="alert">{err}</p>}
            <button type="submit" className="ml-submit" disabled={busy} data-success={success}
              onPointerMove={pull} onPointerLeave={e => {
                e.currentTarget.style.removeProperty('--pull-x')
                e.currentTarget.style.removeProperty('--pull-y')
              }}>
              <span aria-live="polite">{success ? 'Signed in' : busy ? 'Signing in…' : creating ? 'Sign in to continue' : 'Sign in'}</span>
              {success ? <CheckIcon /> : busy ? <i className="ml-spinner" aria-hidden="true" /> : <ArrowIcon />}
            </button>
          </form>
          {switchRole && !creating && <button className="ml-other" type="button" disabled={busy} onClick={clearRole}>Use a different account</button>}
          {demo && <details>
            <summary>Demo logins</summary>
            {demo.password ? <p>Shared password <code>{demo.password}</code></p> : <p>Seed a local demo database and enable SHOW_DEMO_CREDENTIALS to display its password.</p>}
            {demo.accounts.map(({ role, label, email }) => <button className="ml-other" key={role} type="button" disabled={busy} onClick={() => {
              setIdentifier(email)
              setPassword(demo.password || '')
              setShowPassword(false)
              setErr('')
            }}>{label} · {email}</button>)}
          </details>}
        </section>
      </div>
    </main>
  )
}
