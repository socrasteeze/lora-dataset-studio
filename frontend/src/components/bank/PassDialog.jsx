import { useEffect, useMemo, useRef, useState } from 'react'
import { btnClass } from '../common/controls.js'
import { attemptModalSubmit } from '../../utils/submitOutcome.js'
import { lastPassNote, lastPassSentence } from './lastPassNote.js'
import AutoCropOptions, { DEFAULT_CROP_CONFIDENCE_PERCENT, validCropConfidence } from '../dataset/AutoCropOptions.jsx'
import PassScopeChoices from '../shared/PassScopeChoices.jsx'
import { ImprovePathLinks } from '../common/ImprovePreparationLinks.jsx'
import {
  bankPass, passScopeRows, passSelectionAvailability, watermarkSettings,
} from './bankPasses.js'
import {
  DEFAULT_PASS_SCOPE, passBinWarning, passLaunchDisabledReason, passLaunchLabel,
  passScopeCount, passScopeStatuses,
} from './bankPassScope.js'

/** THE LAUNCH WINDOW every bank pass now opens instead of firing on click.
 *
 * Asked for in these words: "all these passes should be settable to kept,
 * undecided, unkept or all, to choose where they apply — or individually. Each
 * button, once pressed, opens a window showing the available options, with the
 * launch button at the end. This way we can gather all the caption options, for
 * example."
 *
 * ONE component for every pass, because the eight dialogs that already exist in
 * this folder each re-implement the same markup and had already drifted. The
 * pattern kept from LaunchAllDialog, which is the one that got it right:
 *   · backdrop closes on mousedown only when the click STARTED on the backdrop;
 *   · Escape closes, and neither works while a launch is in flight;
 *   · the submission goes through attemptModalSubmit, so a refusal KEEPS THE
 *     WINDOW OPEN WITH ITS INPUTS (ModalRefusalKeepsInput.contract.test.js);
 *   · an unavailable choice stays VISIBLE and disabled WITH ITS REASON — never
 *     removed, never offered-then-ignored.
 *
 * WHAT IS NEW HERE, and it is the point: the card is a flex column, so the launch
 * button lives OUTSIDE the scrolling area. At a 400 px viewport the three blocks
 * are far taller than the screen, and a button that has scrolled off the bottom
 * of a modal is a button that is not there.
 *
 * Run options and saved settings stay separate because they have different scope.
 */

function Block({ title, children, compact = false }) {
  return (
    <section className={compact ? 'space-y-2' : 'lds-section py-3 space-y-2'}>
      {!compact && <h3 className="text-xs font-bold uppercase tracking-wide text-content-muted">{title}</h3>}
      {children}
    </section>
  )
}

export default function PassDialog({
  passId, payload, selectionSize = 0, detectorReady = false,
  semanticEngine = 'clip',
  scope = '', onScope, redo = false, onRedo,
  onClose, onLaunch, children, secondary, extraSettings, scopeRecovery,
  stayOpenOnLaunch = false, compact = false,
}) {
  const spec = bankPass(passId, { semanticEngine })
  const selection = passSelectionAvailability(passId)
  const rows = useMemo(() => passScopeRows(passId), [passId])
  const lastRun = useMemo(() => lastPassNote(payload, passId), [payload, passId])

  /* A live selection is the FIRST line of THIS RUN, and it wins by default when
     the pass can honour it — the user just picked those images. Turning it off
     falls back to the status scope; the server intersects the two, so the two
     modes are never combined into a contradiction the user cannot see. */
  const canUseSelection = selectionSize > 0 && selection.ok
  const [useSelection, setUseSelection] = useState(canUseSelection)
  /* Scope and redo are OWNED BY THE WORKSPACE, not by this window. Closing a
     dialog must not silently undo a choice the user made — the same reason the
     caption engine/model/register pickers were never allowed to reset either. */
  const setScope = (v) => onScope?.(v)
  const setRedo = (v) => onRedo?.(v)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [missingFiles, setMissingFiles] = useState(null)
  const [autoCrop, setAutoCrop] = useState(false)
  const [cropConfidence, setCropConfidence] = useState(DEFAULT_CROP_CONFIDENCE_PERCENT)
  const cropActive = passId === 'framing' && autoCrop
  const effectiveRedo = redo || cropActive
  /* A pass whose window shows its own results (🔤 Find text renders the flagged
     pages with their zones in place) stays OPEN on a successful launch: closing
     it would hide exactly what the run was started to show. `launched` only
     relabels the exit — every input keeps working, so adjust-and-rerun needs no
     reopen. */
  const [launched, setLaunched] = useState(false)

  const dismiss = () => { if (!busy) onClose() }
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') dismiss() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])   // eslint-disable-line react-hooks/exhaustive-deps

  /* The refusal is rendered above the launch button that produced it, and the
     scroll area is brought to its end so it cannot land off-screen. */
  const bodyRef = useRef(null)
  useEffect(() => {
    const el = bodyRef.current
    if (error && el) el.scrollTop = el.scrollHeight
  }, [error])

  useEffect(() => {
    if (!error || missingFiles?.length) return
    const timer = setTimeout(() => setError(null), 5000)
    return () => clearTimeout(timer)
  }, [error, missingFiles])

  if (!spec) return null

  const effectiveSelection = useSelection && canUseSelection ? selectionSize : 0
  const countable = spec.countable !== false
  const compactCount = compact
    ? effectiveSelection || passScopeCount(payload, passId, scope, effectiveRedo) : null
  const runLabel = compact ? (compactCount > 0 ? `${spec.verb} ${compactCount}` : spec.verb) : passLaunchLabel({
    verb: cropActive ? 'Classify & Crop' : spec.verb, payload, passId, scopeId: scope, redo: effectiveRedo,
    selectionSize: effectiveSelection, countable,
  })
  const blocked = cropActive && !validCropConfidence(cropConfidence)
    ? 'Set a minimum confidence greater than 0 and at most 100%.' : passLaunchDisabledReason({
    payload, passId, scopeId: scope, redo: effectiveRedo, selectionSize: effectiveSelection,
    countable,
  })
  const binWarning = compact || effectiveSelection ? '' : passBinWarning(scope, {
    free: !!spec.binFree, cost: spec.binCost || '',
  })
  const wmRoute = passId === 'watermark' ? watermarkSettings(detectorReady) : null
  const settings = extraSettings || wmRoute?.settings || spec.settings

  const launch = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    setMissingFiles(null)
    let outcome
    try {
      outcome = await attemptModalSubmit(async () => {
        const response = await onLaunch({
          scope,
          statuses: effectiveSelection ? null : passScopeStatuses(scope),
          imageIds: effectiveSelection ? 'selection' : null,
          redo: effectiveRedo,
          ...(cropActive ? { autoCrop: true, minCropConfidence: Number(cropConfidence) / 100 } : {}),
        })
        setMissingFiles(response?.klein_missing_files)
        return response
      }, { fallback: `Could not start ${spec.label}` })
    } finally { setBusy(false) }
    if (outcome.close) {
      if (stayOpenOnLaunch) setLaunched(true)
      else onClose()
    } else setError(outcome.error)
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={spec.label}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) dismiss() }}>
      <div className={`flex w-full ${compact ? 'max-w-sm' : 'max-w-lg lg:max-w-3xl xl:max-w-4xl'} max-h-[92vh] flex-col overflow-hidden rounded-xl border border-border bg-surface-overlay shadow-2xl`}>
        <header className={`shrink-0 border-b border-border ${compact ? 'p-3' : 'p-4'}`}>
          <h2 className="text-base font-bold text-content" title={spec.what}>{spec.label}</h2>
          {/* "Did I already run this?" used to be answerable only by running it
              again and watching. See lastPassNote.js for why this line stops at
              what the last run FOUND and leaves "is it still current" to the run
              itself. */}
          {!compact && lastRun && (
            <p className="mt-1 text-xs text-content-subtle">↻ {lastPassSentence(lastRun)}</p>
          )}
        </header>

        <div ref={bodyRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
          <Block title="This Run" compact={compact}>
            <PassScopeChoices columns="lg:grid-cols-2" payload={payload} passId={passId} scope={scope} redo={effectiveRedo}
              onScope={setScope} selectionSize={selectionSize} selection={selection}
              useSelection={useSelection} onUseSelection={setUseSelection}
              rows={spec.scopes === true ? rows : []} disabled={busy} compact={compact} />
            {spec.scopes !== true && (
              <div className="lds-section py-2 text-sm" title={spec.scopes}>
                <p className="m-0 font-medium text-content">
                  {spec.fixedScopeLine}
                  {countable && passScopeCount(payload, passId, DEFAULT_PASS_SCOPE, false) !== null
                    && ` · ${passScopeCount(payload, passId, DEFAULT_PASS_SCOPE, false)} image(s)`}
                </p>
              </div>
            )}

            {scopeRecovery}

            {/* ③ the "do it again" line — where “Rescan all” went. */}
            {spec.redo && (
              <label title={spec.redo.note} className="flex min-h-10 items-center gap-2 rounded-md border border-border bg-surface-raised p-2 text-sm">
                <input type="checkbox" checked={effectiveRedo} disabled={cropActive}
                  onChange={(e) => setRedo(e.target.checked)} />
                <span className="font-medium text-content">{spec.redo.label}</span>
              </label>
            )}

            {binWarning && (
              <p role="note"
                className="m-0 rounded-md border border-amber-400/40 bg-amber-500/10 px-2 py-1.5 text-2xs leading-snug text-amber-200">
                ⚠ {binWarning}
              </p>
            )}

            {passId === 'framing' && <AutoCropOptions enabled={autoCrop} onEnabledChange={setAutoCrop}
              confidence={cropConfidence} onConfidenceChange={setCropConfidence} disabled={busy}
              note="Saves crops, including already-classified images." />}

            {/* Per-pass options that belong to THIS RUN — the caption engine,
                model, register and length live here now, not spread under the
                panel where they read as bank-wide settings. */}
            {typeof children === 'function'
              ? children({ scope, redo, selectionSize: effectiveSelection, busy })
              : children}
          </Block>

          {!compact && settings.length > 0 && (
            <Block title="Saved Settings">
              <ul className="m-0 grid list-disc gap-x-6 gap-y-1 pl-5 text-xs text-content-muted lg:grid-cols-2">
                {settings.map((s) => <li key={s.name} title={s.note}>{s.name}</li>)}
              </ul>
            </Block>
          )}
          {!compact && spec.caveats?.length > 0 && (
            <ul className="m-0 list-disc space-y-1 pl-5 text-xs text-amber-200/90">
              {spec.caveats.map((c) => <li key={c}>{c}</li>)}
            </ul>
          )}
        </div>

        <div className="shrink-0 space-y-2 border-t border-border p-3">
          {error && (
            <div role="alert"
              className="max-h-24 overflow-y-auto rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2">
              <span className="block whitespace-pre-wrap break-words text-xs leading-relaxed text-red-200">
                {error}
              </span>
              <ImprovePathLinks files={missingFiles} />
              <span className="mt-1 block text-2xs text-content-subtle">
                Your choices are kept. Adjust and retry.
              </span>
            </div>
          )}
          {blocked && !error && (
            <p className="m-0 text-2xs leading-snug text-amber-300/90">
              {compact && compactCount === 0 ? 'No eligible images.' : blocked}
            </p>
          )}
          {typeof secondary === 'function'
            ? secondary({ scope, redo, busy, close: onClose, fail: setError })
            : secondary}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={dismiss} disabled={busy}
              className={`${btnClass()}${compact ? '' : ' !h-auto lg:!min-h-8'}`}>
              {launched ? 'Close' : 'Cancel'}
            </button>
            <button type="button" onClick={launch} disabled={busy || !!blocked}
              className={`${btnClass({ variant: 'primary' })}${compact ? '' : ' !h-auto !whitespace-normal lg:!min-h-8'}`}>
              {busy ? 'Starting' : runLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
