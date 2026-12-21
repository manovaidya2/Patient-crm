import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { go, parseHash, ROLE_LABEL, toast, useRoute } from '../components/ui.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import brandMark from '../assets/manovaidya-mark.jpg'
import signInImage from '../assets/marketing-sign-in.webp'

const HIGHLIGHTS = [
  'Content calendar and publishing queue',
  'Ads and SEO performance in one view',
  'Approvals and role-based access',
]

const BRAND_BACKGROUND = {
  backgroundColor: '#142e24',
  backgroundImage: `linear-gradient(160deg, rgba(14, 38, 30, .94) 0%, rgba(14, 38, 30, .78) 55%, rgba(14, 38, 30, .9) 100%), url(${signInImage})`,
  backgroundPosition: 'center',
  backgroundSize: 'cover',
}

const FIELD_INPUT = 'tw-min-h-12 tw-w-full tw-rounded-xl tw-border tw-border-[#b5c2bb] tw-bg-white tw-px-3.5 tw-py-[11px] tw-text-base tw-font-medium tw-leading-[1.2] tw-text-[#14231e] tw-outline-none tw-transition-[border-color,box-shadow] tw-font-[family-name:var(--f-body)] placeholder:tw-font-normal placeholder:tw-text-[#8a9891] hover:tw-border-[#8fa198] focus:tw-border-[#1c3b33] focus:tw-shadow-[0_0_0_4px_rgba(28,59,51,.16)] [@media(max-height:700px)]:tw-min-h-11 [@media(max-height:700px)]:tw-py-2'

const BUTTON_FOCUS = 'focus-visible:tw-outline focus-visible:tw-outline-2 focus-visible:tw-outline-offset-2 focus-visible:tw-outline-[#d98a1f]'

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

function AlertIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="tw-mt-px tw-flex-none">
      <circle cx="8" cy="8" r="6.5" />
      <path d="M8 4.8v3.6M8 11.1v.1" />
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
      const s = await login(identifier, password)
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
    <main className="tw-h-dvh tw-overflow-hidden tw-bg-[#f1f4f0] tw-font-[family-name:var(--f-body)] tw-text-[#14231e]">
      <div className="tw-grid tw-h-full tw-grid-cols-1 tw-grid-rows-[auto_minmax(0,1fr)] min-[861px]:tw-grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] min-[861px]:tw-grid-rows-[minmax(0,1fr)]">
        <section
          className="tw-flex tw-min-h-0 tw-flex-col tw-justify-between tw-gap-[22px] tw-overflow-y-auto tw-px-6 tw-py-5 tw-text-[#fffaf0] min-[861px]:tw-gap-10 min-[861px]:tw-p-[clamp(28px,4.5vw,72px)] [@media(max-height:700px)_and_(min-width:861px)]:tw-py-7"
          style={BRAND_BACKGROUND}
          aria-labelledby="marketing-workspace"
        >
          <div className="tw-flex tw-items-center tw-gap-[13px] tw-text-[19px] tw-font-bold tw-leading-[1.1] tw-font-[family-name:var(--f-display)]">
            <img src={brandMark} width="44" height="44" alt="" className="tw-block tw-rounded-xl" />
            <span>
              Manovaidya
              <small className="tw-mt-1 tw-block tw-text-xs tw-font-semibold tw-tracking-[.02em] tw-text-[#b9cbc1] tw-font-[family-name:var(--f-body)]">Business OS</small>
            </span>
          </div>

          <div className="tw-my-0 tw-max-w-[540px] min-[861px]:tw-my-auto">
            <p className="tw-mb-5 tw-inline-flex tw-items-center tw-gap-2.5 tw-text-xs tw-font-bold tw-uppercase tw-leading-none tw-tracking-[.14em] tw-text-[#efbc68] max-[860px]:tw-hidden">
              <span aria-hidden="true" className="tw-block tw-h-0.5 tw-w-7 tw-bg-current" />
              Marketing workspace
            </p>
            <h2 id="marketing-workspace" className="tw-max-w-[16ch] tw-text-[clamp(36px,4.4vw,60px)] tw-font-bold tw-leading-[1.04] tw-tracking-[-.035em] tw-text-[#fffaf0] max-[860px]:tw-max-w-none max-[860px]:tw-text-[clamp(24px,5.6vw,34px)] max-[860px]:tw-leading-[1.1]">
              Plan campaigns. Publish content. Track every lead.
            </h2>
            <ul className="tw-m-0 tw-mt-9 tw-grid tw-list-none tw-gap-3.5 tw-p-0 max-[860px]:tw-hidden">
              {HIGHLIGHTS.map((point) => (
                <li key={point} className="tw-flex tw-items-center tw-gap-3 tw-text-[clamp(15px,1.3vw,17px)] tw-font-medium tw-text-[#dce8e1]">
                  <span aria-hidden="true" className="tw-grid tw-h-6 tw-w-6 tw-flex-none tw-place-items-center tw-rounded-full tw-bg-[#efbc6833] tw-text-[#efbc68]">
                    <CheckIcon />
                  </span>
                  {point}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="tw-flex tw-min-h-0 tw-min-w-0 tw-flex-col tw-overflow-y-auto tw-overscroll-contain tw-bg-[#f1f4f0] tw-p-[clamp(14px,4vw,28px)] min-[861px]:tw-p-[clamp(20px,4vw,56px)] [@media(max-height:700px)]:tw-py-4" aria-labelledby="marketing-login-title">
          <div className="tw-m-auto tw-w-[min(100%,420px)] tw-flex-none tw-rounded-[20px] tw-border tw-border-[#d6ddd5] tw-bg-white tw-p-[clamp(26px,3vw,40px)] tw-shadow-[0_1px_2px_rgba(20,35,30,.04),0_16px_40px_rgba(20,35,30,.08)] [@media(max-height:700px)]:tw-p-[22px]">
            <p className="tw-mb-3.5 tw-inline-block tw-rounded-full tw-bg-[#fbeed3] tw-px-2.5 tw-py-[5px] tw-text-xs tw-font-bold tw-leading-none tw-tracking-[.02em] tw-text-[#7a4f0c]">
              {creating ? 'Team access' : 'Marketing team'}
            </p>
            <h1 id="marketing-login-title" className="tw-text-[clamp(28px,3vw,34px)] tw-font-bold tw-leading-[1.12] tw-tracking-[-.03em] tw-text-[#14231e]">
              {heading}
            </h1>
            <p id="marketing-login-help" className="tw-mt-2.5 tw-text-[15px] tw-leading-[1.5] tw-text-[#6f7f78]">{instructions}</p>

            <form onSubmit={submit} aria-describedby="marketing-login-help" aria-busy={busy} className="tw-mt-7 tw-grid tw-gap-[18px] [@media(max-height:700px)]:tw-mt-5 [@media(max-height:700px)]:tw-gap-3.5">
              <div className="tw-grid tw-gap-[7px]">
                <label htmlFor="marketing-identifier" className="tw-text-sm tw-font-semibold tw-text-[#43534d]">Email or username</label>
                <input id="marketing-identifier" name="identifier" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false}
                  placeholder="you@manovaidya.com" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required className={FIELD_INPUT} />
              </div>
              <div className="tw-grid tw-gap-[7px]">
                <label htmlFor="marketing-password" className="tw-text-sm tw-font-semibold tw-text-[#43534d]">Password</label>
                <div className="tw-relative">
                  <input id="marketing-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password"
                    placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required
                    className={`${FIELD_INPUT} tw-pr-[72px]`} />
                  <button type="button" aria-controls="marketing-password" aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((visible) => !visible)}
                    className={`tw-absolute tw-bottom-1.5 tw-right-1.5 tw-top-1.5 tw-flex tw-cursor-pointer tw-items-center tw-rounded-lg tw-border-0 tw-bg-transparent tw-px-3 tw-text-[13px] tw-font-bold tw-leading-none tw-text-[#1c3b33] hover:tw-bg-[#e6ece8] disabled:tw-cursor-progress ${BUTTON_FOCUS}`}>
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              {err && (
                <div role="alert" className="tw-flex tw-items-start tw-gap-2.5 tw-rounded-xl tw-border tw-border-[#f0cbc2] tw-bg-[#fbeae5] tw-px-[13px] tw-py-[11px] tw-text-sm tw-font-semibold tw-leading-[1.4] tw-text-[#862c24]">
                  <AlertIcon />
                  <span>{err}</span>
                </div>
              )}

              <button type="submit" disabled={busy}
                className={`tw-mt-1 tw-flex tw-min-h-[52px] tw-w-full tw-cursor-pointer tw-items-center tw-justify-between tw-gap-4 tw-rounded-xl tw-border tw-border-[#1c3b33] tw-bg-[#1c3b33] tw-px-[18px] tw-py-2.5 tw-text-left tw-text-base tw-font-bold tw-leading-none tw-text-white tw-shadow-[0_1px_2px_rgba(20,35,30,.12),inset_0_1px_0_rgba(255,255,255,.08)] tw-transition-colors enabled:hover:tw-bg-[#142e24] disabled:tw-cursor-progress disabled:tw-opacity-60 ${BUTTON_FOCUS} [@media(max-height:700px)]:tw-min-h-11`}>
                <span>{busy ? 'Signing in…' : creating ? 'Sign in to continue' : 'Sign in'}</span>
                <ArrowIcon />
              </button>
            </form>

            <div className="tw-mt-6 tw-flex tw-flex-wrap tw-gap-x-5 tw-gap-y-2 tw-border-t tw-border-[#d6ddd5] tw-pt-[18px] [@media(max-height:700px)]:tw-mt-3 [@media(max-height:700px)]:tw-pt-3">
              <button type="button" disabled={busy} onClick={toggleCreate}
                className={`tw-min-h-8 tw-cursor-pointer tw-border-0 tw-bg-transparent tw-px-0 tw-py-[5px] tw-text-sm tw-font-semibold tw-leading-[1.2] tw-text-[#1c3b33] hover:tw-underline hover:tw-underline-offset-[3px] disabled:tw-cursor-progress disabled:tw-opacity-60 ${BUTTON_FOCUS}`}>
                {creating ? 'Back to sign in' : 'Create role login'}
              </button>
              {switchRole && !creating && (
                <button type="button" disabled={busy} onClick={clearRole}
                  className={`tw-min-h-8 tw-cursor-pointer tw-border-0 tw-bg-transparent tw-px-0 tw-py-[5px] tw-text-sm tw-font-semibold tw-leading-[1.2] tw-text-[#1c3b33] hover:tw-underline hover:tw-underline-offset-[3px] disabled:tw-cursor-progress disabled:tw-opacity-60 ${BUTTON_FOCUS}`}>
                  Use a different account
                </button>
              )}
            </div>

            {demo && (
              <details className="tw-mt-3.5 tw-text-sm tw-text-[#6f7f78]">
                <summary className={`tw-min-h-8 tw-cursor-pointer tw-list-none tw-py-[5px] tw-font-semibold tw-text-[#1c3b33] hover:tw-underline hover:tw-underline-offset-[3px] [&::-webkit-details-marker]:tw-hidden ${BUTTON_FOCUS}`}>
                  Demo logins
                </summary>
                {demo.password
                  ? <p className="tw-my-2">Shared password <code className="tw-rounded-md tw-bg-[#e6ece8] tw-px-1.5 tw-py-0.5 tw-text-[13px] tw-text-[#14231e]">{demo.password}</code></p>
                  : <p className="tw-my-2">Seed a local demo database and enable SHOW_DEMO_CREDENTIALS to display its password.</p>}
                <ul className="tw-m-0 tw-grid tw-list-none tw-grid-cols-2 tw-gap-2 tw-p-0 max-[480px]:tw-grid-cols-1">
                  {demo.accounts.map(({ role, label, email: demoEmail }) => (
                    <li key={role}>
                      <button type="button" disabled={busy} onClick={() => {
                        setIdentifier(demoEmail)
                        setPassword(demo.password || '')
                        setShowPassword(false)
                        setErr('')
                      }}
                      className={`tw-grid tw-h-full tw-w-full tw-cursor-pointer tw-gap-0.5 tw-rounded-[10px] tw-border tw-border-[#d6ddd5] tw-bg-white tw-p-2.5 tw-text-left tw-text-sm tw-text-[#14231e] tw-transition-colors [overflow-wrap:anywhere] enabled:hover:tw-border-[#1c3b33] enabled:hover:tw-bg-[#f5f8f6] disabled:tw-cursor-progress disabled:tw-opacity-60 ${BUTTON_FOCUS}`}>
                        <strong>{label}</strong>
                        <span className="tw-text-xs tw-text-[#6f7f78]">{demoEmail}</span>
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
