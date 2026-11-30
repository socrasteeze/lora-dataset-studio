import { useEffect, useRef } from 'react'
import { gridKeyAction } from '../components/shared/reviewShortcuts.js'

/** Selection shortcuts stand down when an editor or overlay owns the keyboard. */
export function useSelectionShortcuts({ enabled, selectedCount, onKeep, onReject, onCrop, onError }) {
  const callbacks = useRef(null)
  callbacks.current = { enabled, selectedCount, keep: onKeep, reject: onReject, crop: onCrop, onError }
  const inFlight = useRef(false)
  const listening = enabled || typeof onCrop === 'function'

  useEffect(() => {
    if (!listening) return undefined
    const onKey = async (event) => {
      const current = callbacks.current
      const action = gridKeyAction(event, {
        selectedCount: current.selectedCount,
        cropAvailable: typeof current.crop === 'function',
      })
      if (!action || (action !== 'crop' && !current.enabled) || document.querySelector(
        '[role="dialog"], [aria-modal="true"], dialog[open], [data-probe-layer]',
      )) return
      event.preventDefault()
      if (inFlight.current) return
      inFlight.current = true
      try {
        await current[action]()
      } catch (error) {
        callbacks.current.onError(error)
      } finally {
        inFlight.current = false
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [listening])
}
