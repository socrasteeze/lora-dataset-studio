import DevicePicker, { loadSavedDeviceId } from '../common/DevicePicker'
/**
 * ✂ Edits — cropping and upscaling done IN THE BANK, and the one button that
 * takes either of them back.
 *
 * WHY IT EXISTS. Asked for by nofaceman on Discord, backed by mr.arrow: the Bank
 * is where the filtering and the curation live, but it had neither crop nor
 * upscale. Reframing or upscaling a shot meant Bank → Dataset → export into a
 * NEW bank → Dataset again — a round trip around the screen you are already on.
 * With both here, the loop is curate → edit → re-analyse → promote, in one place.
 *
 * WHAT THIS PANEL HOLDS, AND WHAT IT DOES NOT.
 *   ✨ Upscale & improve is a PASS: a scope, a count, a progress bar and ⏹ Stop,
 *     so it opens the same launch window as every other pass.
 *   ✂ Crop is not. It is one image, one box, drawn by hand — it lives in ▶
 *     Review, which is the only place the Bank shows an image big enough to draw
 *     on. This panel says so rather than staying silent: a feature nobody can
 *     find is indistinguishable from one that was never shipped, and that
 *     conclusion has already been reached twice on this app.
 *   ↩ Revert undoes BOTH, for the same reason ↩ Undo cleaning does: the only
 *     thing deleted is a copy the app made itself.
 *
 * The "which engine can run, and why not" logic lives in the JSX-free
 * `bankEdits.js` so `node --test` covers it; this file is the shell.
 */
import { SEGMENT_CLASS, SEGMENT_GROUP_CLASS, btnClass } from '../common/controls.js'
import { useEffect, useRef, useState } from 'react'
import { postJson } from '../../api/fetchClient'
import PassDialog from './PassDialog.jsx'
import KleinImproveNote, { flushImproveSettings, whenImproveSettingsSettled } from '../dataset/KleinImproveNote'
import { useCapabilities } from '../../context/CapabilitiesContext'
import { useToast } from '../common/Toast'
import { HelpBadge } from '../../help/HelpMode'
import {
  bankImproveEngines, editCounts, editSummary,
  revertConfirmMessage, revertOutcomeMessage,
} from './bankEdits.js'
import { passScopeCount } from './bankPassScope.js'

export default function BankEditPanel({
  bankId, live, payload = null, selectedIds = [], onChanged,
}) {
  const { caps } = useCapabilities()
  const toast = useToast()
  const [deviceId, setDeviceId] = useState(() => loadSavedDeviceId('comfy'))
  const [engine, setEngine] = useState(null)
  /* The launch window's scope lives HERE, not inside the dialog: closing a
     window must not silently undo a choice — the rule every other pass follows. */
  const [improveOpen, setImproveOpen] = useState(false)
  const [scope, setScope] = useState('')
  const [busy, setBusy] = useState(false)

  const counts = editCounts(payload)
  const todo = selectedIds.length || passScopeCount(payload, 'improve', scope)
  // The picker must open when any scope can run, even if the saved scope is empty.
  const eligible = selectedIds.length || passScopeCount(payload, 'improve', 'all')

  /* COLLAPSED BY DEFAULT, like the 🚩 panel next to it: editing is an occasional
     errand, not the reason this page is open, and an always-expanded panel
     pushes the grid down on every visit. A bank that ALREADY HAS edits is the
     one exception — that is the state where this panel has something to report
     and an ↩ Revert to offer, so it opens itself.

     Once, and never again: the payload is re-fetched every couple of seconds
     while a pass runs, and re-opening on each new count would pop the panel back
     up under the user's hands every time they cropped an image in ▶ Review. The
     initial state reads the counts as well, for the render where the payload is
     already in hand; the effect only catches the case where it lands later. */
  const [open, setOpen] = useState(counts.total > 0)
  const autoOpened = useRef(open)
  useEffect(() => {
    if (!autoOpened.current && counts.total > 0) {
      autoOpened.current = true
      setOpen(true)
    }
  }, [counts.total])
  const engines = bankImproveEngines(caps, { deviceId, live, todo: eligible })
  const picked = engines.find((e) => e.id === engine) || engines.find((e) => !e.disabled) || null
  const kleinPicked = (picked?.id || engine) === 'klein'

  /* The launch answers {ok,error} instead of toasting: the window owns its own
     refusal surface and stays open with the scope intact, so "every image in
     this bank has already been improved" lands next to the scope that produced
     it — and so does the itemized 409 a missing engine returns. */
  const launchImprove = async ({ statuses, imageIds }) => {
    const body = {
      device_id: deviceId,
      ...(picked?.id ? { engine: picked.id } : {}),
      ...(statuses ? { statuses } : {}),
      ...(imageIds === 'selection' && selectedIds.length
        ? { image_ids: [...selectedIds] } : {}),
    }
    try {
      if (kleinPicked) {
        flushImproveSettings()
        await whenImproveSettingsSettled()
      }
      await postJson(`/api/bank/${bankId}/improve`, body)
    } catch (e) {
      return { ...e?.body, ok: false, error: e?.message || 'Could not start the run.' }
    }
    await onChanged?.()
    return { ok: true }
  }

  const undo = async () => {
    const ids = selectedIds.length ? [...selectedIds] : null
    const target = ids ? `${ids.length} selected ${ids.length === 1 ? 'image' : 'images'}` : 'each edited image'
    if (!window.confirm(`Undo the last edit of ${target}? Earlier edits will be kept.`)) return
    setBusy(true)
    try {
      const d = await postJson(`/api/bank/${bankId}/edits/undo`, ids ? { image_ids: ids } : {})
      const unavailable = d.unavailable?.length || 0
      const restored = d.restored || 0
      toast[restored ? 'success' : 'info'](`Undid ${restored} ${restored === 1 ? 'edit' : 'edits'}.`
        + (unavailable ? ` ${unavailable} ${unavailable === 1 ? 'version' : 'versions'} unavailable.` : ''))
      await onChanged?.()
    } catch (e) {
      toast.error(e?.message || 'Could not undo the last edit.')
    } finally {
      setBusy(false)
    }
  }

  const revert = async () => {
    const ids = selectedIds.length ? [...selectedIds] : null
    if (!window.confirm(revertConfirmMessage(payload, ids))) return
    setBusy(true)
    try {
      const d = await postJson(`/api/bank/${bankId}/edits/revert`,
        ids ? { image_ids: ids } : {})
      const msg = revertOutcomeMessage(d)
      toast[msg.type](msg.text)
      await onChanged?.()
    } catch (e) {
      toast.error(e?.message || 'Could not revert · nothing was changed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div id="bank-edits" data-workspace-focus
      className="lds-section">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex min-h-10 w-full items-center gap-2 py-1 text-left lg:min-h-8">
        <span className="text-sm font-semibold text-content" title="Draw a crop in Review.">✂ Edits</span>
        <span className="text-2xs text-content-subtle">{editSummary(payload)}</span>
        <HelpBadge topic="action-bank-crop" />
        <span aria-hidden className="ml-auto text-xs text-content-subtle">{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="space-y-1.5 pb-1">
          <p className="text-xs text-content-subtle">
            {todo == null ? 'Counting' : `${todo} ${todo === 1 ? 'image' : 'images'}`}
          </p>
          <DevicePicker kind="comfy" value={deviceId} onChange={setDeviceId} />
          <div role="group" aria-label="Upscale engine" className={`${SEGMENT_GROUP_CLASS} w-full`}>
            {engines.map((e) => (
              <button key={e.id} type="button" aria-pressed={picked?.id === e.id}
                onClick={() => setEngine(e.id)} disabled={e.disabled} title={e.title}
                className={SEGMENT_CLASS}>
                {e.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setImproveOpen(true)}
            disabled={!picked || picked.disabled}
            title={picked?.disabled ? picked.reason : (picked?.title || 'Upscale & improve')}
            className={`${btnClass({ variant: 'primary' })} w-full`}>
            ✨ Upscale &amp; improve
          </button>
          {/* ↩ Only when there is something to take back. A revert button on a
              bank that has never been edited is a button that can only say "0". */}
          {counts.total > 0 && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={undo} disabled={live || busy}
                title="Undo one crop or upscale per image, preserving earlier edits. History is available for edits made after this update."
                className={btnClass({ size: 'sm' })}>
                ↩ Undo Edit{selectedIds.length > 0 && ` (${selectedIds.length})`}
              </button>
              <button type="button" onClick={revert} disabled={live || busy}
                title={selectedIds.length
                  ? 'Restore the selected originals.'
                  : 'Restore all edited originals.'}
                className={btnClass({ size: 'sm' })}>
                ↩ {selectedIds.length ? `Revert (${selectedIds.length})` : `Revert All (${counts.total})`}
              </button>
            </div>
          )}
        </div>
      )}

      {improveOpen && (
        <PassDialog passId="improve" compact payload={payload} live={live}
          selectionSize={selectedIds.length}
          scope={scope} onScope={setScope}
          onClose={() => setImproveOpen(false)}
          onLaunch={launchImprove}>
          <p className="flex items-center justify-between gap-2 text-xs text-content-muted">
            Engine <span className="font-semibold text-content">{picked?.label}</span>
          </p>
          {kleinPicked && <KleinImproveNote className="w-full" />}
        </PassDialog>
      )}
    </div>
  )
}
