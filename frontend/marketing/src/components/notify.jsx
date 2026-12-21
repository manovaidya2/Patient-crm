/* eslint-disable react-refresh/only-export-components */
import { Toaster as SonnerToaster, toast as sonner } from 'sonner'

// Inline, not a Tailwind class: backdrop-filter utilities depend on base-layer CSS variables
// this build does not include, so the blur would be silently dropped.
const GLASS = {
  backdropFilter: 'blur(22px) saturate(160%)',
  WebkitBackdropFilter: 'blur(22px) saturate(160%)',
}

// Central notification utility for the marketing workspace.
//   notify.success('Saved')          green, animated checkmark
//   notify.error('Could not save')   red
//   notify.info('Copied')            blue
//   notify.loading('Saving…', { id }) spinner until dismissed or replaced
//   notify.promise(p, { loading, success, error })
// Toasts with the same id (or the same tone and text) update in place, so repeated
// actions never stack duplicates. Every toast auto-dismisses after 3 seconds.

export const NOTIFY_DURATION = 3000

const TONES = {
  success: { badge: 'tw-bg-[#dcf2e6] tw-text-[#17804e]', bar: 'tw-bg-[#17804e]' },
  error: { badge: 'tw-bg-[#f8dfda] tw-text-[#b83a29]', bar: 'tw-bg-[#b83a29]' },
  info: { badge: 'tw-bg-[#dbe8f5] tw-text-[#27639b]', bar: 'tw-bg-[#27639b]' },
  loading: { badge: 'tw-bg-[#e6ece8] tw-text-[#1c3b33]', bar: null },
}

function ToneIcon({ tone }) {
  if (tone === 'success') {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 12.5l4.2 4.2L19 7" strokeDasharray="24" className="tw-animate-notify-check" />
      </svg>
    )
  }
  if (tone === 'error') {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
        <path d="M7 7l10 10M17 7L7 17" />
      </svg>
    )
  }
  if (tone === 'loading') {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true" className="tw-animate-spin">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".2" strokeWidth="2.6" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.2M12 7.8v.1" />
    </svg>
  )
}

function NotificationCard({ id, tone, title, description }) {
  const style = TONES[tone] || TONES.info
  return (
    <div style={GLASS} className="tw-pointer-events-auto tw-relative tw-flex tw-w-full tw-items-start tw-gap-3 tw-overflow-hidden tw-rounded-2xl tw-border tw-border-white/70 tw-bg-white/80 tw-py-3.5 tw-pl-3.5 tw-pr-11 tw-font-[family-name:var(--f-body)] tw-text-[#14231e] tw-shadow-[0_18px_40px_-12px_rgba(20,35,30,.28),0_2px_6px_rgba(20,35,30,.06)]">
      <span className={`tw-grid tw-h-9 tw-w-9 tw-flex-none tw-place-items-center tw-rounded-full tw-animate-notify-pop ${style.badge}`}>
        <ToneIcon tone={tone} />
      </span>
      <div className="tw-min-w-0 tw-flex-1 tw-pt-1">
        <p className="tw-break-words tw-text-sm tw-font-semibold tw-leading-5">{title}</p>
        {description && <p className="tw-mt-0.5 tw-break-words tw-text-[13px] tw-leading-5 tw-text-[#6f7f78]">{description}</p>}
      </div>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => sonner.dismiss(id)}
        className="tw-absolute tw-right-2 tw-top-2.5 tw-grid tw-h-7 tw-w-7 tw-cursor-pointer tw-place-items-center tw-rounded-full tw-border-0 tw-bg-transparent tw-p-0 tw-text-[#6f7f78] hover:tw-bg-black/5 hover:tw-text-[#14231e] focus-visible:tw-outline focus-visible:tw-outline-2 focus-visible:tw-outline-offset-2 focus-visible:tw-outline-[#d98a1f]"
      >
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      {style.bar && (
        <span aria-hidden="true" className={`tw-absolute tw-bottom-0 tw-left-0 tw-h-[3px] tw-animate-notify-progress ${style.bar}`} />
      )}
    </div>
  )
}

function show(tone, title, { id, description, duration } = {}) {
  const key = id ?? `${tone}:${title}`
  return sonner.custom(
    (toastId) => <NotificationCard id={toastId} tone={tone} title={title} description={description} />,
    { id: key, duration: duration ?? (tone === 'loading' ? Infinity : NOTIFY_DURATION) },
  )
}

export const notify = {
  success: (title, options) => show('success', title, options),
  error: (title, options) => show('error', title, options),
  info: (title, options) => show('info', title, options),
  loading: (title, options) => show('loading', title, options),
  dismiss: (id) => sonner.dismiss(id),
  promise(promise, { loading, success, error }, options = {}) {
    const loadingId = options.id ?? `promise:${loading}`
    show('loading', loading, { id: loadingId })
    return promise.then(
      (value) => {
        sonner.dismiss(loadingId)
        show('success', typeof success === 'function' ? success(value) : success)
        return value
      },
      (err) => {
        sonner.dismiss(loadingId)
        show('error', typeof error === 'function' ? error(err) : error ?? err?.message ?? 'Something went wrong')
        throw err
      },
    )
  },
}

// Compatibility wrapper: toast(message) shows a success, toast(message, 'error') shows a red error.
export const toast = (message, tone = 'success') => (notify[tone] ?? notify.success)(message)

export function Toaster() {
  return (
    <SonnerToaster
      position="top-right"
      duration={NOTIFY_DURATION}
      visibleToasts={4}
      gap={10}
      offset={16}
      mobileOffset={12}
      theme="light"
      closeButton={false}
      style={{ '--width': 'min(380px, calc(100vw - 24px))' }}
    />
  )
}
