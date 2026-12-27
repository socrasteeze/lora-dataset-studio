/**
 * ⚙ The analysis passes — the old ① Analyze zone, now a PANEL opened on demand
 * from the top bar.
 *
 * Why it moved. The passes are the step you run once per bank and then leave
 * alone for days, and they were occupying the top third of a screen whose
 * subject is the grid. Opening them on demand gives that third back to the
 * images without taking a single pass away.
 *
 * ⚠️ This is a CONTAINER, not a rewrite. All eight passes are here, each still
 * opening its own PassDialog with its own endpoint, scope and refusals. Nothing
 * about what a button does changed — only where you reach it from. The
 * bank-wide read-only overview rides along, because "what has been measured"
 * and "what can I measure" are the same question asked twice.
 */
import BankOverview from './BankOverview.jsx'
import { Palette, Ruler, Search, Users } from 'lucide-react';
import BankEditPanel from './BankEditPanel.jsx'
import BankSemanticEngine from './BankSemanticEngine.jsx'
import BankWatermarkPanel from './BankWatermarkPanel'
import { GroupLabel, PassButton } from './BankAtoms.jsx'
import SettingsLink from '../common/SettingsLink'
import DevicePicker from '../common/DevicePicker'
import { captionButtonLabel, captionScopeNote } from './bankCaptionScope.js'
import { holdsTheGpu } from './bankScoreDevice.js'
import { activeLocalLlm, localLlmLabel } from '../../utils/localLlm'
import { Button } from '../common/Controls.jsx'

/* Below lg the panel folds everything that is not a pass button. Measured by
   the responsive probe at 360 px: the panel was ~1 500 px tall — engine card,
   eight buttons, watermark and edit panels, notes, overview, all stacked — so
   opening it cost two screens. The buttons are what you came for; each
   secondary block is one tap away, with its name on the fold. From lg up the
   layout is unchanged. */
function Fold({ compact, title, children }) {
  if (!compact) return children
  return (
    <details className="lds-section">
      <summary className="min-h-10 cursor-pointer select-none py-2 text-sm text-content-muted hover:text-content">
        {title}
      </summary>
      <div className="pb-3">{children}</div>
    </details>
  )
}

export default function BankPassesPanel({
  bankId, payload, counts, live, ready, caps, capsLoading, compact = false,
  semanticState, semanticReady, semanticBlocked, semanticSwitching, semanticOperationBusy,
  scoreGpuPresent, scoreDevice,
  selected, captionScope,
  captionVocab, visionModel, visionModelLooksUncensored,
  onPassOpen, onPassRedo, onPickPython, onSemanticEngineChange, onChanged,
  watermarkMethod, onWatermarkMethod, watermarkDevice, onWatermarkDevice,
  // Divergence 6 (peer dispatch) + the fork's own 🔖 Tags pass. Upstream's panel
  // gates on caps.* directly and has no device concept; here a pass can be aimed
  // at another machine, so the gate is passGate (which folds the peer's own
  // readiness in) and the picker rides with the buttons it governs.
  passGate, passDevice, tagsState, tagsLabel,
  onPassDevice, onPassDeviceObj, onStartTags, onImportCaptions,
}) {
  // Which Settings field this warning opens depends on the configured provider:
  // sending an LM Studio user to the Ollama model field is a dead end, in a
  // warning whose whole job is to point at a real place.
  const visionModelFocus = activeLocalLlm(caps).provider === 'lmstudio'
    ? 'lmstudio-vision-model' : 'ollama-vision-model'
  return (
    <div className="grid gap-4 xl:grid-cols-12 xl:items-start">
      <div className="min-w-0 space-y-3 xl:col-span-5">
        <Fold compact={compact} title="Semantic engine">
        <BankSemanticEngine state={semanticState} capsLoading={capsLoading}
          switching={semanticSwitching} disabled={semanticOperationBusy} live={live}
          gpuPresent={scoreGpuPresent}
          onPickPython={() => onPickPython('semantic')}
          onChange={onSemanticEngineChange}
          onIndex={() => {
            // The visible “Reindex” promise and the request body agree on first
            // open; incomplete indexes resume with rescan:false.
            onPassRedo('semantic_index', semanticState.complete)
            onPassOpen('semantic_index')
          }} />
        </Fold>

        {/* Analysis passes — individual, quieter than the primary actions. */}
        <div className="space-y-1.5">
          <GroupLabel>Analysis Passes</GroupLabel>
          <div className="grid auto-rows-fr grid-cols-2 gap-1.5 [&>*:last-child:nth-child(odd)]:col-span-2">
            {/* Launch windows carry scope counts and rescan options. */}
            <PassButton onClick={() => onPassOpen('scan')} disabled={!ready}
              title="CPU only">
              <Search aria-hidden="true" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Scan Quality
            </PassButton>
            <PassButton onClick={() => onPassOpen('faces')} disabled={!ready || !passGate.faces.ok}
              title={passGate.faces.reason || (passGate.faces.ok
                ? 'Samples folders first. Uses the CPU.'
                : 'Install Quality Tools in Setup.')}>
              <Users aria-hidden="true" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Group by Person
            </PassButton>
            <PassButton onClick={() => onPassOpen('score')} disabled={!ready || !passGate.score.ok}
              title={passGate.score.reason || (passGate.score.ok
                ? `Score reuses existing scores on restart. It processes only the remaining images. ${
                  !scoreDevice ? 'Checking the scoring device'
                    : holdsTheGpu(scoreDevice) ? 'GPU scoring unloads ComfyUI and blocks training' : 'CPU scoring leaves the GPU free'}.`
                : 'Install Bank scoring in Setup › Quality Tools.')}>
              Score
            </PassButton>
            <PassButton onClick={() => onPassOpen('medium')} disabled={!ready || !caps.bank_scoring}
              title={caps.bank_scoring
                ? 'Uses cached CLIP embeddings from Score.'
                : 'Install Bank scoring and run Score first.'}>
              <Palette aria-hidden="true" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Classify Medium
            </PassButton>
            <PassButton onClick={() => onPassOpen('framing')} disabled={!ready || !passGate.framing.ok}
              title={passGate.framing.reason || (passGate.framing.ok
                ? 'Requires a GPU and Qwen3-VL.'
                : 'Download the vision model in Settings › Local Tools.')}>
              <Ruler aria-hidden="true" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Classify Framing
            </PassButton>
            {/* 🔖 Tags — the cheap pass that makes the expensive one optional for
                triage. No device picker: it is local-only (see startTags). */}
            <PassButton onClick={onStartTags} disabled={live || tagsState.disabled}
              title={tagsState.title}>
              {tagsLabel}
            </PassButton>
            <PassButton onClick={() => onPassOpen('semantic_dedup')} disabled={!ready || !semanticReady}
              title={semanticReady
                ? `Uses the ${semanticState.label} index.`
                : semanticBlocked}>
              ✂ Crops &amp; Variants
            </PassButton>
            {/* The label QUOTES THE NUMBER IT WILL MOVE — the scope's uncaptioned rows,
                or the selection when there is one. "Caption all" was the older, vaguer
                promise, and a button that announces one figure and acts on another is the
                misunderstanding this whole row exists to end.

                IT NO LONGER GREYS OUT AT ZERO. It used to, and it took the engine, the
                model, the register and the length pickers down with it — on exactly the
                bank whose captions you wanted redone with a better model. The window is
                always reachable; the LAUNCH button inside it is what refuses a run of 0,
                and it says why. */}
            <PassButton onClick={() => onPassOpen('caption')} disabled={!ready || !passGate.caption.ok}
              title={passGate.caption.reason || (selected.size
                ? `Caption the ${selected.size} selected images.`
                : `${captionScopeNote(selected.size, counts, captionScope)}`)}>
              {captionButtonLabel(selected.size, counts, captionScope)}
            </PassButton>
            <PassButton onClick={onImportCaptions} disabled={live || !onImportCaptions}
              title="Imports matching .txt files as manual captions. Skips existing captions.">
              Import Captions
            </PassButton>
            {/* ⤢ the opt-in angle backfill. Its own button and its own window, never
                folded into 👥: it is hours of work on a big bank and nobody must pay
                it by accident. Shown only when there is something to measure. */}
            {(counts?.angle_backfillable || 0) > 0 && (
              <PassButton onClick={() => onPassOpen('angles')} disabled={!ready}
                title="Updates missing angles only.">
                ⤢ Measure Head Angles
              </PassButton>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5 empty:hidden [&>*:only-child]:col-span-2">
            {/* Which machine these passes run on. Launch all has offered this
                for a while and these buttons ignored it entirely, so the same
                five passes behaved differently depending on which button you
                pressed. Self-hides with no peers. 🔎 Scan and 🔖 Tags are
                absent from the gate on purpose: they never travel. */}
            <DevicePicker value={passDevice} onChange={onPassDevice}
              onDevice={onPassDeviceObj} kind="bank-pass" size="md" className="[&>select]:max-w-none [&>select]:flex-1" />
            {/* Import detection cannot prove a CUDA calculation works. Keep the
                recovery route accessible even when detection looks healthy. */}
            {onPickPython && (
              <Button type="button" size="md" onClick={() => onPickPython('scoring')}
                disabled={live || semanticOperationBusy}
                title="Score Python">
                Manage Score Python
              </Button>
            )}
          </div>
          {/* Watermark CLEANING — the two manual levels (crop, then inpaint), with
              their own per-level progress. Lives in its own component so the
              "which level can run, and why not" logic stays unit-tested. */}
          <BankWatermarkPanel bankId={bankId} live={live}
            onFind={() => onPassOpen('watermark')}
            onFindText={() => onPassOpen('text_scan')}
            payload={payload} selectedIds={[...selected]}
            method={watermarkMethod} onMethodChange={onWatermarkMethod}
            deviceId={watermarkDevice} onDeviceChange={onWatermarkDevice}
            scanDevice={passDevice} onScanDeviceChange={onPassDevice}
            onScanDevice={onPassDeviceObj}
            gpuPresent={scoreGpuPresent} onPickPython={onPickPython}
            onChanged={onChanged} />
          {/* ✂ Edits — the crop and the upscale made in the Bank itself, next to
              the watermark cleaning because they are the same KIND of thing: the
              three actions that produce new pixels, each undone by throwing away
              a copy the app made (nofaceman, Discord). */}
          <BankEditPanel bankId={bankId} live={live}
            payload={payload} selectedIds={[...selected]}
            onChanged={onChanged} />
          {!capsLoading && !caps.bank_scoring && (
            <p className="text-xs text-content-muted">
              Install Score in Setup ▸ Quality Tools, or select a Python that has it.
            </p>
          )}
          {captionVocab === 'explicit' && !visionModelLooksUncensored && (
            <p className="text-xs text-amber-400/90">
              ⚠️ Explicit captions need an uncensored {localLlmLabel(caps)} vision model.
              {visionModel && ` ${visionModel} may refuse explicit terms.`}{' '}
              <SettingsLink section="local-tools" focus={visionModelFocus} tone="warning">
                Local Tools
              </SettingsLink>
            </p>
          )}
        </div>
      </div>
      <div className="min-w-0 xl:col-span-7">
        <BankOverview payload={payload} compact={compact} />
      </div>
    </div>
  )
}
