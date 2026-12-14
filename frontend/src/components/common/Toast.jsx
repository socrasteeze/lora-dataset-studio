import { useState, useEffect, useCallback, useMemo, useRef, createContext, useContext } from 'react'
import { pushToast, dropToast, sweepToasts, toastLabel } from '../../utils/toastQueue'
import { ImprovePathLinks } from './ImprovePreparationLinks.jsx'

// ── Context ──

const ToastContext = createContext(null)

let _nextId = 0

// Expiry is swept centrally instead of one setTimeout per emission: a merged
// repeat has to be able to PUSH its banner's expiry out, which a timer captured
// on the first emission's id cannot do. See utils/toastQueue.js.
const SWEEP_MS = 250

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const addToast = useCallback((message, type = 'info', duration, missingFiles) => {
    const id = ++_nextId
    const expiresAt = Date.now() + (duration > 0 ? Math.min(duration, 6000) : type === 'error' ? 6000 : 4000)
    setToasts((prev) => pushToast(prev, { id, message, type, expiresAt, missingFiles }))
    return id
  }, [])

  const removeToast = useCallback((id) => {
    setToasts((prev) => dropToast(prev, id))
  }, [])

  useEffect(() => {
    const t = setInterval(() => {
      setToasts((prev) => {
        const next = sweepToasts(prev, Date.now())
        return next.length === prev.length ? prev : next
      })
    }, SWEEP_MS)
    return () => clearInterval(t)
  }, [])

  const toast = useMemo(() => ({
    info: (msg, d) => addToast(msg, 'info', d),
    success: (msg, d) => addToast(msg, 'success', d),
    error: (msg, d, missingFiles) => addToast(msg, 'error', d, missingFiles),
    warning: (msg, d) => addToast(msg, 'warning', d),
  }), [addToast])

  // Expose on window for non-React usage
  useEffect(() => { window.__adminToast = toast }, [toast])

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be inside ToastProvider')
  return ctx
}

// ── Renderer ──

const TYPE_STYLES = {
  info: 'border-blue-500/50 bg-surface-overlay text-blue-300',
  success: 'border-green-500/50 bg-surface-overlay text-green-300',
  error: 'border-red-500/50 bg-surface-overlay text-red-300',
  warning: 'border-yellow-500/50 bg-surface-overlay text-yellow-300',
}

const ICONS = {
  info: '\u2139\uFE0F',
  success: '\u2705',
  error: '\u274C',
  warning: '\u26A0\uFE0F',
}

function ToastContainer({ toasts, onRemove }) {
  const touchStart = useRef(null)
  if (!toasts.length) return null

  // Plain positioning wrapper — NOT a live region. Each toast is its own live
  // region (per-type politeness), avoiding nested live regions (double-announce)
  // and per-new-toast re-announce-all.
  return (
    /* left-4 as well as right-4: at 400 px a max-w-sm card pinned only to the
       right still had to fit, and long messages pushed past the viewport.

       z-[10000] — ABOVE EVERY OVERLAY, and that is the whole point. At z-[100]
       this container sat *under* every modal and lightbox in the app (they run
       9990-9999), so a toast raised while a dialog was open rendered behind it:
       the app said something and nobody could read it. Callers worked around it
       by closing the dialog first, which throws away whatever the user had just
       typed into it. A notification that cannot be seen is worse than none —
       keep this the highest layer, and let TOAST_Z in Toast.contract.test.js
       fail the build if a new overlay ever climbs past it. */
    <div className="pointer-events-none fixed top-[calc(env(safe-area-inset-top,0px)+4rem)] right-4 left-4 sm:left-auto z-[10000] flex flex-col items-end gap-1 sm:max-w-sm">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.type === 'error' ? 'alert' : 'status'}
          aria-live={t.type === 'error' ? 'assertive' : 'polite'}
          aria-atomic="true"
          title={toastLabel(t)}
          onClick={() => onRemove(t.id)}
          onTouchStart={(e) => { touchStart.current = e.touches.length === 1 ? e.touches[0] : null }}
          onTouchEnd={(e) => {
            const start = touchStart.current
            const end = e.changedTouches[0]
            if (start && (Math.abs(end.clientX - start.clientX) >= 32 || start.clientY - end.clientY >= 32)) {
              onRemove(t.id)
            }
          }}
          className={`pointer-events-auto touch-pinch-zoom flex max-w-full items-center gap-1.5 border rounded-lg pl-2 pr-1 py-1 text-xs shadow-lg animate-slideIn ${
            TYPE_STYLES[t.type] || TYPE_STYLES.info
          }`}
        >
          <span className="flex-shrink-0 mt-0.5">{ICONS[t.type] || ICONS.info}</span>
          {/* The message alone lives in the live region; the repeat counter is
              aria-hidden ON PURPOSE. It changes on every repeat, and a live
              region re-announces whenever its content changes — a banner
              merged twelve times would otherwise be twelve announcements,
              exactly the noise the merging was meant to remove. Sighted users
              see "(12×)", assistive tech hears the sentence once. */}
          <div className="min-w-0 flex-1 break-words">
            {t.message}
            <ImprovePathLinks files={t.missingFiles} />
          </div>
          {(t.count || 1) > 1 && (
            <span aria-hidden="true"
              className="flex-shrink-0 self-start rounded-full bg-black/25 px-1.5 py-px text-2xs font-semibold tabular-nums">
              {t.count}×
            </span>
          )}
          <button
            type="button"
            aria-label="Close notification"
            className="h-8 w-8 flex-shrink-0 text-base text-content-muted hover:text-content"
          >
            <span aria-hidden="true">&times;</span>
          </button>
        </div>
      ))}
    </div>
  )
}
