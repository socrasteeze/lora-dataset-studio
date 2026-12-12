import DevicePicker, { loadSavedDeviceId } from '../common/DevicePicker'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useCapabilities } from '../../context/CapabilitiesContext'
import { bankImproveEngines } from './bankEdits.js'
import { improveSheetItems } from './bankReviewImprove.js'

const BUTTON = 'min-h-11 whitespace-nowrap rounded-lg border border-white/25 px-3 text-sm text-white hover:bg-white/10 disabled:opacity-50'

export default function BankImproveSheet({ busy, errorLine, onClose, onLaunch }) {
  const { caps } = useCapabilities()
  const [deviceId, setDeviceId] = useState(() => loadSavedDeviceId('comfy'))
  const items = improveSheetItems(bankImproveEngines(caps, { deviceId, live: false, todo: 1 }))
  const [editing, setEditing] = useState(false)
  const [prompt, setPrompt] = useState('')
  const dialogRef = useRef(null)
  useFocusTrap(dialogRef)
  const edit = items.find(({ id }) => id === 'edit')
  const canSend = !busy && !edit.disabled && !!prompt.trim()

  return createPortal(
    <div className="fixed inset-0 z-[9997] flex items-end justify-center bg-black/60"
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Edit / Improve" data-probe-layer
        onKeyDown={(e) => { if (e.key === 'Escape' && !busy) onClose() }}
        className="mx-2 mb-[env(safe-area-inset-bottom)] grid max-h-full w-full max-w-sm gap-2 overflow-auto rounded-t-xl bg-black p-3">
        <DevicePicker kind="comfy" value={deviceId} onChange={setDeviceId} />
        {errorLine}
        {editing ? (
          <form className="grid gap-2" onSubmit={(e) => {
            e.preventDefault()
            if (canSend) onLaunch('klein', prompt, deviceId)
          }}>
            <textarea autoFocus aria-label="Edit prompt" placeholder="Describe the edit"
              rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)}
              readOnly={busy}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (canSend) e.currentTarget.form.requestSubmit()
                }
              }}
              className="w-full rounded-lg border border-white/25 bg-black p-2 text-base text-white" />
            <div className="grid grid-flow-col auto-cols-fr gap-2">
              <button type="button" disabled={busy} onClick={onClose} className={BUTTON}>Cancel</button>
              <button type="submit" disabled={!canSend} aria-keyshortcuts="Control+Enter Meta+Enter"
                title={edit.reason ?? undefined} className={BUTTON}>Send</button>
            </div>
          </form>
        ) : (
          <>
            {items.map((item) => (
              <button key={item.id} type="button" disabled={busy || item.disabled}
                title={item.title ?? undefined} className={BUTTON}
                onClick={() => item.id === 'edit' ? setEditing(true) : onLaunch(item.engine, null, deviceId)}>
                {item.label}
              </button>
            ))}
            <button type="button" disabled={busy} onClick={onClose} className={BUTTON}>Cancel</button>
          </>
        )}
      </div>
    </div>, document.body,
  )
}
