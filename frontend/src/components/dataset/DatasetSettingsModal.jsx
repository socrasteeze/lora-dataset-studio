/**
 * DatasetSettingsModal — edit a dataset's identity after creation.
 *
 * Name and trigger word for character/concept datasets, plus the concept
 * description for concept datasets. Style is explicitly always-on and never
 * exposes its internal run identifier as an activation trigger.
 * Changing the concept description is what drives the caption avoid-list, so editing
 * it resets that list; the parent's toast nudges a re-caption for existing captions.
 *
 * The KIND itself (character/concept/style), fixed at creation, is editable here too.
 * It is the disruptive change — it flips the caption strategy and which panels show —
 * so a changed pill reveals an honest confirmation block that spells out what changes
 * and what is preserved (nothing is deleted; see datasetKindSwitch.js). Existing
 * captions keep the OLD strategy until re-captioned; the modal never re-captions for
 * you. The switch is refused (409) by the server while work is in progress.
 *
 * Prompt suffixes (collapsible, community feature request): a free creative
 * direction — one global text + one per framing (face/bust/body/back) — appended
 * to every GENERATED variation at generation time. Never stored into the
 * per-image prompt (a regenerate would double-apply it), never ahead of the
 * identity lock. The whole map is replaced on save; empty fields clear.
 */
import { useState } from 'react';
import { HelpBadge } from '../../help/HelpMode';
import { KIND_LABELS, kindSwitchSummary, normalizeKindLabel } from './datasetKindSwitch';
import { btnClass, fieldClass } from '../common/controls';
import { Button, Input } from '../common/Controls.jsx';

const FIELD =
  'px-3 py-1.5 rounded-lg bg-surface-raised border border-border text-content text-base/5 ' +
  'placeholder:text-content-subtle focus:border-indigo-500 outline-none';

const SUFFIX_FRAMINGS = [
  ['face', 'Face'], ['bust', 'Bust'], ['body', 'Body'], ['back', 'Back'],
];

// Same order + copy as the New-dataset selector (DatasetListPanel), so the two
// surfaces read identically.
const KIND_OPTIONS = [
  ['character', KIND_LABELS.character, 'A person/face · identity binds to the trigger'],
  ['concept', KIND_LABELS.concept, 'A recurring act/effect · the concept binds to the trigger'],
  ['style', KIND_LABELS.style, 'An always-on aesthetic: control its influence with the LoRA weight'],
];

function parentFolder(path) {
  if (!path) return '';
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return cut === 0 || (cut === 2 && path[1] === ':') ? path.slice(0, cut + 1) : path.slice(0, Math.max(0, cut));
}

export default function DatasetSettingsModal({ d, busy, onSave, onMove, onClose }) {
  const initialKind = normalizeKindLabel(d.kind);
  const [kind, setKind] = useState(initialKind);
  const concept = kind === 'concept';
  const style = kind === 'style';
  const [name, setName] = useState(d.name || '');
  const [parent, setParent] = useState(() => parentFolder(d.storage_path));
  const [renameFolder, setRenameFolder] = useState(false);
  const [preview, setPreview] = useState(null);
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState('');
  const [moveStatus, setMoveStatus] = useState('');
  const [trigger, setTrigger] = useState(d.trigger_word || '');
  const [desc, setDesc] = useState(d.concept_desc || '');
  const stored = d.prompt_suffixes || {};
  const [gSuffix, setGSuffix] = useState(d.prompt_suffix || '');
  const [fSuffix, setFSuffix] = useState({
    face: stored.face || '', bust: stored.bust || '',
    body: stored.body || '', back: stored.back || '',
  });
  // Discreet by default: open only when a suffix is already set.
  const [suffixOpen, setSuffixOpen] = useState(Boolean(
    (d.prompt_suffix || '').trim()
    || Object.values(stored).some((v) => (v || '').trim())));

  const kindChanged = kind !== initialKind;
  // Existing captions were written under the OLD strategy — the confirmation nudges
  // a re-caption (never automatic). "Kept + captioned" is what re-caption would touch.
  const hasCaptions = (d.images || []).some((i) => i.status === 'keep' && i.caption);
  const switchSummary = kindChanged
    ? kindSwitchSummary(initialKind, kind, { hasCaptions }) : null;

  const canSave = name.trim() && (style || trigger.trim()) && (!concept || desc.trim());
  const close = () => { if (!moving) onClose(); };
  const save = async () => {
    if (!canSave || busy || moving || preview) return;
    const res = await onSave({
      name: name.trim(),
      // The kind is sent every save; the server only acts on a real change.
      kind,
      trigger_word: style ? (d.trigger_word || '') : trigger.trim(),
      concept_desc: concept ? desc.trim() : undefined,
      // Always sent: '' / {} clear on the server (the map is replaced whole).
      prompt_suffix: gSuffix.trim(),
      prompt_suffixes: Object.fromEntries(
        Object.entries(fSuffix)
          .map(([k, v]) => [k, (v || '').trim()])
          .filter(([, v]) => v)),
    });
    if (res?.ok) onClose();
  };

  const move = async (confirm) => {
    if (busy || moving || !parent.trim()) return;
    setMoveError('');
    setMoveStatus('');
    if (!confirm && renameFolder && name.trim() !== d.name) {
      setMoveError('Save the name before renaming the folder.');
      return;
    }
    setMoving(true);
    try {
      const res = await onMove({ parent: parent.trim(), rename_folder: renameFolder, confirm,
        ...(confirm ? { from: preview.from, to: preview.to } : {}) });
      if (res.error) {
        setPreview(null);
        setMoveError(res.error);
      } else if (!confirm) {
        setPreview(res);
      } else {
        setParent(parentFolder(res.to));
        setRenameFolder(false);
        setPreview(null);
        setMoveStatus(res.source_retained ? 'Folder moved. The source remains.' : 'Folder moved.');
      }
    } finally {
      setMoving(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Dataset settings"
      className="fixed inset-0 z-[9990] bg-black/80 flex items-center justify-center p-3"
      onClick={close}>
      <div className="w-full max-w-md rounded-xl border border-border bg-surface-overlay p-4 flex flex-col gap-3 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}>
        <h2 className="text-content font-semibold flex items-center gap-1.5">⚙️ Dataset settings</h2>

        <label className="flex flex-col gap-1">
          <span className="text-content-muted text-xs">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={fieldClass()} />
        </label>

        <section aria-labelledby="dataset-folder-heading" className="min-w-0 flex flex-col gap-2">
          <h3 id="dataset-folder-heading" className="text-content text-sm font-semibold">Folder</h3>
          {preview ? (
            <>
              <label className="min-w-0 flex flex-col gap-1 text-content-muted text-xs">
                From
                <Input className="w-full min-w-0" value={preview.from} readOnly />
              </label>
              <label className="min-w-0 flex flex-col gap-1 text-content-muted text-xs">
                To
                <Input className="w-full min-w-0" value={preview.to} readOnly />
              </label>
              <p className="text-content-muted text-xs">{preview.files} {preview.files === 1 ? 'file' : 'files'}</p>
              {!preview.same_drive && <p className="text-content-muted text-xs">Cross-drive copy and verification</p>}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="primary" onClick={() => move(true)} disabled={busy || moving}>Move</Button>
                <Button onClick={() => setPreview(null)} disabled={moving}>Cancel</Button>
              </div>
            </>
          ) : (
            <>
              <label className="min-w-0 flex flex-col gap-1 text-content-muted text-xs">
                Parent Folder
                <Input className="w-full min-w-0" value={parent} disabled={moving}
                  onChange={(e) => setParent(e.target.value)} />
              </label>
              <label className="flex min-h-10 items-center gap-2 whitespace-nowrap text-content text-sm">
                <input type="checkbox" className="h-4 w-4 shrink-0 text-base accent-primary" checked={renameFolder}
                  disabled={moving} onChange={(e) => setRenameFolder(e.target.checked)} />
                Rename folder to match name
              </label>
              <Button variant="primary" onClick={() => move(false)} disabled={busy || moving || !parent.trim()}>
                Move Folder
              </Button>
            </>
          )}
          {moveError && <p role="alert" className="text-red-300 text-xs">{moveError}</p>}
          {moveStatus && <p role="status" className="text-content-muted text-xs">{moveStatus}</p>}
        </section>

        {/* Kind selector — same three-way pill as the New-dataset form. Changing it
            reveals the confirmation block below (what changes / what is kept). */}
        <div className="flex flex-col gap-1.5">
          <span className="text-content-muted text-xs flex items-center gap-1">
            Dataset kind
            <HelpBadge topic="dataset-kind-switch" />
          </span>
          <div className="flex gap-1.5">
            {KIND_OPTIONS.map(([val, label, hint]) => (
              <button key={val} type="button" onClick={() => setKind(val)} title={hint}
                aria-pressed={kind === val}
                className={`flex-1 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                  kind === val
                    ? 'border-primary/60 bg-primary/15 text-content'
                    : 'border-border bg-app/40 text-content-muted hover:bg-surface-raised'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {style ? (
          <div className="rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100">
            <b>Always-on Style:</b> no activation trigger is written into captions or prompts.
            Control the effect with the LoRA weight; when combining with a character LoRA,
            tune the two weights independently.
          </div>
        ) : (
          <label className="flex flex-col gap-1">
            <span className="text-content-muted text-xs">Trigger word</span>
            <input value={trigger} onChange={(e) => setTrigger(e.target.value)}
              placeholder="e.g. myTrigger" className={`${FIELD} font-mono`} />
            <span className="text-content-subtle text-2xs">
              The word you put in prompts to summon this LoRA. Safe to change anytime ·
              it&apos;s added at export, so existing captions don&apos;t need redoing.
            </span>
          </label>
        )}

        {concept && (
          <label className="flex flex-col gap-1">
            <span className="text-content-muted text-xs">Concept description · what captions must OMIT</span>
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={2}
              placeholder="e.g. a mirror selfie / a specific pose / an art style"
              className={`${FIELD} resize-y`} />
            <span className="text-content-subtle text-2xs">
              This is the thing the LoRA learns. Captions describe everything <b>except</b> this,
              so it binds to the trigger. Editing it rebuilds the auto avoid-list ·
              <b> re-caption</b> to apply it to images already captioned.
            </span>
          </label>
        )}

        <div className="flex flex-col gap-1">
          <button type="button" onClick={() => setSuffixOpen(!suffixOpen)}
            aria-expanded={suffixOpen}
            className="flex items-center gap-1.5 text-left text-content-muted hover:text-content text-xs font-medium">
            <span className={`transition-transform ${suffixOpen ? 'rotate-90' : ''}`}>▸</span>
            ✨ Prompt suffixes
            <span className="text-content-subtle font-normal">: optional creative direction</span>
          </button>
          {suffixOpen && (
            <div className="lds-section flex flex-col gap-2 py-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-content-muted text-xs">All shots</span>
                <input value={gSuffix} onChange={(e) => setGSuffix(e.target.value)}
                  maxLength={300} placeholder="e.g. shot on 35mm film, warm tones"
                  className={FIELD} />
              </label>
              <div className="grid grid-cols-2 gap-2">
                {SUFFIX_FRAMINGS.map(([key, label]) => (
                  <label key={key} className="flex flex-col gap-1">
                    <span className="text-content-muted text-xs">{label} shots</span>
                    <input value={fSuffix[key]} maxLength={300}
                      onChange={(e) => setFSuffix({ ...fSuffix, [key]: e.target.value })}
                      className={FIELD} />
                  </label>
                ))}
              </div>
              <span className="text-content-subtle text-2xs">
                Free text added to every <b>generated</b> variation · the identity lock is
                untouched. A framing suffix applies to that shot type first, then the global
                one. Applied at generation time: safe to change anytime, existing images
                stay as they are (regenerate to apply).
              </span>
            </div>
          )}
        </div>

        {/* Honest confirmation: what a kind switch changes and what it keeps. Only
            shown once the pill actually differs from the stored kind. */}
        {switchSummary && (
          <div className="rounded-lg border border-amber-400/40 bg-amber-500/5 px-3 py-2.5 flex flex-col gap-2 text-xs">
            <div className="text-amber-200 font-semibold flex items-center gap-1.5">
              ⚠ Changing kind: {KIND_LABELS[switchSummary.from]} → {KIND_LABELS[switchSummary.to]}
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-content-muted font-medium">What changes</span>
              <ul className="list-disc pl-4 flex flex-col gap-0.5 text-content-muted">
                {switchSummary.changes.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-content-muted font-medium">What is kept</span>
              <ul className="list-disc pl-4 flex flex-col gap-0.5 text-content-subtle">
                {switchSummary.preserved.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </div>
            {switchSummary.recaption && (
              <div className="rounded border border-amber-400/30 bg-amber-500/10 px-2 py-1.5 text-amber-100">
                Existing captions were written for <b>{KIND_LABELS[switchSummary.from]}</b>. They
                are <b>not</b> rewritten automatically · use <b>🔄 Re-caption</b> in the Captions
                section to apply the new strategy.
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" onClick={close} disabled={moving}
            className={btnClass()}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={!canSave || busy || moving || Boolean(preview)}
            className={btnClass({ variant: 'primary' })}>
            {kindChanged ? 'Change Kind & Save' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
