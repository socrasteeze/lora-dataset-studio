/* Shared Klein controls. Edits write the same app-wide settings as Settings.
   Publish each saved payload to all mounted copies and the next mount. */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { readImproveSettings, saveImproveSettings } from '../lib/settings.js';
export { readImproveSettings, saveImproveSettings } from '../lib/settings.js';
import { KleinModelSetting, PromptOverrideField, controlHeight } from '@lds/plugin-sdk/ui';
import { isFixedLoraDuplicate } from '@lds/plugin-sdk/lora';
import {
  IMPROVE_MEGAPIXELS_MAX, IMPROVE_MEGAPIXELS_MIN, IMPROVE_MEGAPIXELS_STEP,
  IMPROVE_OFF_NOTE, IMPROVE_SCOPE_NOTE, PRESET_LORA_STRENGTH_MAX,
  PRESET_LORA_STRENGTH_MIN, PRESET_LORA_STRENGTH_STEP, createImproveSaver,
  improveEditorState, improveSettingsPatch,
  presetChainRows, withPresetRowStrength,
} from '../lib/kleinImproveEditor.js';

const TTL_MS = 15000;
// Keep the last resolved payload so warm mounts can render immediately.
let cache = { at: 0, promise: null, value: null };
/** Every mounted note. A save reaches all of them — see the header. */
const subscribers = new Set();

/* ── The two module-level handles a RUN needs before it starts ───────────────
   The dials this panel writes are read by the SERVER at enqueue time
   (face_dataset_service.improve_lora_preset_rows re-reads config.json), so a
   value that is still coalescing in a saver — or still in flight — is a value
   the run will not use. A slider dropped and ✨ Generate clicked a beat later
   is the ordinary gesture, and it produced a render made with the previous
   strength while the panel displayed the new one.
   Module-level rather than a prop: the launcher (ImproveModal) is a PARENT of
   the panel and would otherwise need a ref handle drilled through every host,
   which is the plumbing the publish/subscribe pair above already refused. */
const flushers = new Set();
let inFlight = Promise.resolve();

/** Send every mounted note's pending keystroke/drag NOW. */
export function flushImproveSettings() {
  flushers.forEach((fn) => { try { fn(); } catch { /* keep going */ } });
}

/** Resolves when the writes those flushes started have landed (or failed —
 *  a run is not blocked by a settings save that could not be stored; the
 *  panel's own error line reports that). */
export function whenImproveSettingsSettled() {
  return inFlight;
}

function loadSettings() {
  const now = Date.now();
  if (!cache.promise || now - cache.at > TTL_MS) {
    const entry = {
      at: now,
      promise: readImproveSettings().catch(() => null),
      value: null,
    };
    cache = entry;
    entry.promise.then((d) => { if (cache === entry) cache.value = d || null; });
  }
  return cache.promise;
}

/** Refresh the mounted controls and the cache after a save. */
export function publishSettings(payload) {
  if (!payload || typeof payload !== 'object') return;
  cache = { at: Date.now(), promise: Promise.resolve(payload), value: payload };
  // A listener that throws must not stop the ones after it — the whole point is
  // that ALL copies converge.
  subscribers.forEach((fn) => { try { fn(payload); } catch { /* keep going */ } });
}

/** Exported for tests/dev only — drops the shared payload cache. */
export function _resetKleinImproveNoteCache() {
  cache = { at: 0, promise: null, value: null };
}

/** Tests/dev only — makes a note render as if /api/settings had already
 *  answered. `node --test` runs no effects and no network, so this is the only
 *  way to execute the LOADED branches (the editor among them) outside a
 *  browser. Same category as the reset above; never called by the app. */
export function _seedKleinImproveNoteCache(payload) {
  cache = { at: Date.now(), promise: Promise.resolve(payload), value: payload };
}

export default function KleinImproveNote({
  className = '', datasetId = null, defaultEditorOpen = false,
}) {
  const [payload, setPayload] = useState(() => cache.value);
  const [open, setOpen] = useState(defaultEditorOpen);
  // Several copies of this note can be open at once (rail + bulk toolbar), and
  // a duplicated DOM id would point every <label htmlFor> at the first textarea.
  const fieldId = `klein-improve-inline${useId()}`;
  // Local edits in flight. null = "follow the server". Kept apart from `payload`
  // so a publish landing from another copy of this note cannot overwrite the
  // sentence being typed here.
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const alive = useRef(true);

  useEffect(() => {
    let cancelled = false;
    const receive = (d) => {
      if (cancelled) return;
      setPayload(d);
      /* …and LET GO of the drafted preset list. Every other drafted field is a
         scalar the user is editing; this one is the whole
         `generation_lora_presets` array — every preset, every row, including
         the ones this copy never touched. Kept after a publish, the copy in the
         bulk toolbar would keep rewriting the app-wide setting from the
         snapshot it had before the copy in the lightbox modal saved, silently
         reverting it. Not while a write is still coalescing here: that pending
         value is a finger still on a slider. */
      if (!saver.current?.pending?.presets) {
        setDraft((cur) => (cur && cur.presets !== undefined
          ? { ...cur, presets: undefined } : cur));
      }
    };
    loadSettings().then(receive);
    subscribers.add(receive);
    return () => { cancelled = true; subscribers.delete(receive); };
  }, []);

  const commit = useCallback(async (patch) => {
    if (alive.current) { setSaving(true); setError(null); }
    // PUT returns the WHOLE settings payload, so what every note ends up
    // showing is what the server stored, not what this one hoped it sent.
    const req = saveImproveSettings(improveSettingsPatch(patch));
    // Chained, never replaced: two saves in flight must BOTH be waited on, and
    // a rejected one must not poison the chain for the next run.
    inFlight = Promise.allSettled([inFlight, req]).then(() => {});
    try {
      publishSettings(await req);
    } catch (e) {
      if (alive.current) setError(e?.message || 'Could not save improve settings.');
    } finally {
      if (alive.current) setSaving(false);
    }
  }, []);

  const saver = useRef(null);
  if (!saver.current) saver.current = createImproveSaver((patch) => commit(patch));

  useEffect(() => {
    alive.current = true;
    const s = saver.current;
    // Published so a launcher can settle this panel before it starts a run.
    const flush = () => s.flush();
    flushers.add(flush);
    // Closing the lightbox mid-sentence is the case that loses work: flush the
    // pending keystroke instead of letting the timer die with the component.
    return () => { alive.current = false; flushers.delete(flush); s.flush(); };
  }, []);

  const server = improveEditorState(payload);
  const stored = draft?.stored ?? server.stored;
  const enabled = draft?.enabled ?? server.enabled;
  const loraPreset = draft?.loraPreset ?? server.loraPreset;
  const megapixels = draft?.megapixels ?? server.megapixels;
  // The preset DEFINITIONS behind that name — drafted locally like everything
  // else here, so a publish landing from another mounted copy cannot snap a
  // slider back under the finger holding it.
  const presets = draft?.presets ?? server.presets;
  const chain = presetChainRows(presets, loraPreset);
  const presetExists = server.loraPresets.includes(loraPreset);
  const setStored = (v) => {
    setDraft((d) => ({ ...(d || {}), stored: v, enabled: d?.enabled ?? server.enabled }));
    saver.current.schedule('prompt', v);
  };
  const setEnabled = (v) => {
    setDraft((d) => ({ ...(d || {}), stored: d?.stored ?? server.stored, enabled: v }));
    // A checkbox is a discrete act, not a stream of keystrokes: send it now.
    // schedule-then-flush rather than a direct call so a half-typed sentence
    // rides along in the SAME request instead of being overtaken by it.
    saver.current.schedule('enabled', v);
    saver.current.flush();
  };
  const setLoraPreset = (v) => {
    setDraft((d) => ({ ...(d || {}), loraPreset: v }));
    // A pick is discrete, like the checkbox — and rides with any half-typed
    // sentence for the same reason.
    saver.current.schedule('loraPreset', v);
    saver.current.flush();
  };
  const setLoraStrength = (index, v) => {
    const next = withPresetRowStrength(presets, loraPreset, index, v);
    setDraft((d) => ({ ...(d || {}), presets: next }));
    // Dragging emits a change per pixel: coalesced like the typed fields, so a
    // slide from 0.5 to 0.9 is ONE settings write and not forty.
    saver.current.schedule('presets', next);
  };
  const setMegapixels = (v) => {
    setDraft((d) => ({ ...(d || {}), megapixels: v }));
    // Typed, like the prompt: coalesced, so "2.5" is one write, not a write at
    // "2" — improveSettingsPatch drops a half-typed value on its own.
    saver.current.schedule('megapixels', v);
  };

  return (
    <div className={`min-w-0 space-y-2 text-xs ${className}`}>
      <label className="flex min-w-0 items-center gap-2">
        <span className="whitespace-nowrap text-content-muted">Output MP</span>
        <input
          type="number"
          data-testid="klein-improve-megapixels"
          aria-label="Output size of every Klein improve, in megapixels"
          min={IMPROVE_MEGAPIXELS_MIN} max={IMPROVE_MEGAPIXELS_MAX}
          step={IMPROVE_MEGAPIXELS_STEP}
          disabled={saving || !server.loaded}
          value={megapixels}
          onChange={(e) => setMegapixels(e.target.value)}
          className={`${controlHeight()} w-20 rounded-md border border-border bg-surface px-2 text-base text-content disabled:opacity-50`}
        />
      </label>
      {datasetId != null && <KleinModelSetting datasetId={datasetId} hideSummary />}
      {(server.loraPresets.length > 0 || loraPreset) && (
        <label className="flex min-w-0 items-center gap-2">
          <span className="whitespace-nowrap text-content-muted">LoRA Preset</span>
          <select
            data-testid="klein-improve-lora-preset"
            aria-label="Generation-LoRA preset chained by every Klein improve"
            disabled={saving || !server.loaded}
            value={loraPreset}
            onChange={(e) => setLoraPreset(e.target.value)}
            title="Applies to all Klein improvements."
            className={`${controlHeight()} min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-base text-content disabled:opacity-50`}
          >
            <option value="" className="bg-surface-overlay">None</option>
            {server.loraPresets.map((name) => (
              <option key={name} value={name} className="bg-surface-overlay">{name}</option>
            ))}
            {loraPreset && !presetExists && (
              <option value={loraPreset} className="bg-surface-overlay">
                {loraPreset} (Missing)
              </option>
            )}
          </select>
        </label>
      )}
      {loraPreset && presetExists && (
        <div data-testid="klein-improve-lora-chain"
          className="min-w-0 space-y-1 rounded-md border border-border bg-surface p-2">
          {chain.length === 0 && (
            <p className="text-content-subtle break-words">
              Empty Preset
            </p>
          )}
          {chain.map((row) => {
            // The row the server DROPS, named where it is being tuned: this
            // file is the one Klein already loads outside the presets, so its
            // slider moves nothing at all. Same guard, same wording as the
            // Settings card — one answer, in both places.
            const duplicate = isFixedLoraDuplicate(row.file, server.consistencyLora);
            return (
              <div key={row.index} className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                {/* The stored path, truncated by the box and never by us —
                    title carries the whole of it, which is the half that
                    matters when two folders hold the same filename. */}
                <span className="min-w-0 flex-1 truncate font-mono text-content-muted" title={row.file}>
                  {row.label}
                </span>
                <span className="w-8 shrink-0 text-right tabular-nums text-content">
                  {row.strength.toFixed(2)}
                </span>
                <input
                  type="range"
                  data-testid="klein-improve-lora-strength"
                  aria-label={`Chain strength of ${row.file} in preset ${loraPreset}`}
                  min={PRESET_LORA_STRENGTH_MIN} max={PRESET_LORA_STRENGTH_MAX}
                  step={PRESET_LORA_STRENGTH_STEP}
                  /* NOT disabled while saving, for the reason the instruction
                     box is not: a save fires 600 ms after the last change, and
                     a control taken away mid-drag ends the drag wherever the
                     finger happened to be. Only an unloaded panel disables. */
                  disabled={!server.loaded}
                  value={row.strength}
                  onChange={(e) => setLoraStrength(row.index, e.target.value)}
                  /* Letting go IS the decision — send it now instead of 600 ms
                     later. Without this, dropping a slider and pressing ✨
                     Generate started a run the server resolved from the value
                     still on disk, while the panel showed the new one. Both
                     ends of the gesture: pointer and keyboard. */
                  onPointerUp={() => saver.current.flush()}
                  onKeyUp={() => saver.current.flush()}
                  className="h-6 w-24 shrink-0 accent-primary disabled:opacity-50 lg:h-4"
                />
                {/* w-full inside the WRAPPING row = its own line under it. */}
                {duplicate && (
                  <p role="alert" className="w-full text-amber-400 break-words">
                    Klein already loads this LoRA.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
      <button
        type="button"
        data-testid="klein-improve-edit-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        disabled={!server.loaded}
        className={`${controlHeight()} inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-surface text-sm text-content hover:bg-surface-raised disabled:opacity-40`}
      >
        <span aria-hidden="true">✎</span>
        {open ? 'Close Editor' : 'Edit Prompt'}
      </button>
      {open && server.loaded && (
        <div data-testid="klein-improve-editor"
          className="min-w-0 w-full space-y-2 rounded-md border border-border p-2">
          <label className="flex items-center gap-2 text-content-muted">
            <input type="checkbox" checked={enabled} disabled={saving}
              onChange={(e) => setEnabled(e.target.checked)} className="accent-primary" />
            Use Prompt
          </label>
          <p className="text-content-subtle">{enabled ? IMPROVE_SCOPE_NOTE : IMPROVE_OFF_NOTE}</p>
          {/* The SAME field Settings uses, on purpose: the box shows the text in
              force, an edit becomes an override, and text equal to the shipped
              default collapses back to '' so nobody freezes a copy of a prompt
              that may improve later. "Reset to default" is rendered by that
              component only when there IS an override — its presence is the
              marker that says "you changed this". */}
          <PromptOverrideField
            id={fieldId}
            label="Improve Prompt"
            value={stored}
            defaultText={server.shipped}
            onChange={setStored}
            /* NOT disabled while saving. A save fires 600 ms after the last
               keystroke, so disabling on it would take the field away from a
               user who is still typing — losing the caret, and the words after
               it. The saver coalesces instead: whatever is typed during a
               request rides in the next one. The checkbox above IS gated,
               because two overlapping toggles could land out of order. */
            disabled={!enabled}
            rows={4}
          />
        </div>
      )}
      {saving && <p role="status" className="text-content-subtle">Saving</p>}
      {error && <p role="alert" className="break-words text-rose-400">{error}</p>}
    </div>
  );
}
