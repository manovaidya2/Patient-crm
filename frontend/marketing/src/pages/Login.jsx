import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { go, ROLE_LABEL, toast, useRoute } from '../components/ui.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import brandMark from '../assets/manovaidya-mark.jpg'
import './Login.css'

export default function Login() {
  const { login } = useAuth()
  const { page, params } = useRoute()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [demo, setDemo] = useState(null)
  const [switchRole, setSwitchRole] = useState(() => sessionStorage.getItem('mv_switch_role') || '')
  const creating = page === 'access' && params.create === 'login'
  const heading = creating ? 'Create a role login' : switchRole ? `Sign in as ${ROLE_LABEL[switchRole] || switchRole}` : 'Sign in'
  const instructions = creating
    ? 'Sign in with an account that can edit Roles & Access to create a team login.'
    : 'Enter your Marketing account details to continue.'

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
      const s = await login(identifier, password)
      sessionStorage.removeItem('mv_switch_role')
      if (!creating && switchRole && switchRole !== s.user.role) {
        toast(`Signed in as ${s.user.roleName || ROLE_LABEL[s.user.role] || s.user.role} using this account's permissions.`)
      }
      if (!creating || s.user.role !== 'owner' || !['e', 'a'].includes(s.access.access)) {
        go(s.landing)
        if (creating) toast('Creating a role login requires edit access to Roles & Access.')
      }
    } catch (ex) {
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
    <main className="marketing-login">
      <div className="marketing-login-layout">
        <section className="marketing-login-brand" aria-labelledby="marketing-workspace">
          <div className="marketing-login-identity">
            <img src={brandMark} width="44" height="44" alt="" />
            <span>Manovaidya<small>Business OS</small></span>
          </div>
          <div className="marketing-login-intro">
            <h2 id="marketing-workspace">Marketing workspace</h2>
            <p>Plan campaigns, manage content, and track leads.</p>
          </div>
        </section>

        <section className="marketing-login-main" aria-labelledby="marketing-login-title">
          <div className="marketing-login-content">
            <h1 id="marketing-login-title">{heading}</h1>
            <p id="marketing-login-help">{instructions}</p>
            <form onSubmit={submit} aria-describedby="marketing-login-help" aria-busy={busy}>
              <div className="marketing-login-field">
                <label htmlFor="marketing-identifier">Email or username</label>
                <input id="marketing-identifier" name="identifier" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false}
                  placeholder="Enter email or username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
              </div>
              <div className="marketing-login-field">
                <label htmlFor="marketing-password">Password</label>
                <div className="marketing-login-password">
                  <input id="marketing-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password"
                    placeholder="Enter password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                  <button type="button" aria-controls="marketing-password" aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((visible) => !visible)}>
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>
              {err && <div className="marketing-login-error" role="alert">{err}</div>}
              <button className="marketing-login-submit" type="submit" disabled={busy}>
                <span>{busy ? 'Signing in…' : creating ? 'Sign in to continue' : 'Sign in'}</span>
                <span aria-hidden="true">→</span>
              </button>
            </form>
            <div className="marketing-login-actions">
              <button type="button" disabled={busy} onClick={toggleCreate}>{creating ? 'Back to sign in' : 'Create role login'}</button>
              {switchRole && !creating && <button type="button" disabled={busy} onClick={clearRole}>Use a different account</button>}
            </div>
            {demo && (
              <details className="marketing-login-demo">
                <summary>Demo logins</summary>
                {demo.password
                  ? <p>Shared password <code>{demo.password}</code></p>
                  : <p>Seed a local demo database and enable SHOW_DEMO_CREDENTIALS to display its password.</p>}
                <ul>
                  {demo.accounts.map(({ role, label, email: demoEmail }) => (
                    <li key={role}>
                      <button type="button" disabled={busy} onClick={() => {
                        setIdentifier(demoEmail)
                        setPassword(demo.password || '')
                        setShowPassword(false)
                        setErr('')
                      }}>
                        <strong>{label}</strong>
                        <span>{demoEmail}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}
