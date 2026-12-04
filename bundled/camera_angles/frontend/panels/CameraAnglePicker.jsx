import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { controlHeight } from '@lds/plugin-sdk/ui';
import { apiFetch } from '@lds/plugin-sdk';
import { GlobalModelPicker } from '@lds/plugin-sdk';
import {
  AZIMUTHS, DISTANCES, ELEVATIONS,
  REFERENCE_POSE, costSentence, isLongRun, posePrompt, posesFor, selectionRefusal,
} from '../lib/cameraLane.js';

// The dial follows the model card, with the source viewpoint at zero degrees.
const DIAL = 220;                 // viewBox side
const C = DIAL / 2;
const RING = 84;                  // where the camera dots sit
const HIT = 22;                   // 44 px tap target — finger-sized on a phone

const pointAt = (degrees, radius = RING) => {
  const rad = ((degrees - 90) * Math.PI) / 180;
  return [C + radius * Math.cos(rad), C + radius * Math.sin(rad)];
};

function toggle(list, id) {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

/** The azimuth dial. A `<g>` per position: an invisible finger-sized disc, the
 *  dot itself, and a title so a pointer user gets the name without a legend. */
function AzimuthDial({ picked, onToggle }) {
  return (
    <svg viewBox={`0 0 ${DIAL} ${DIAL}`} className="mx-auto block w-full max-w-[12.5rem] sm:max-w-[14rem]"
      role="group" aria-label="Camera position around the subject">
      <circle cx={C} cy={C} r={RING} fill="none" stroke="currentColor"
        className="text-white/10" strokeWidth="1" />
      <circle cx={C} cy={C} r={RING - 34} fill="none" stroke="currentColor"
        className="text-white/[0.07]" strokeWidth="1" strokeDasharray="2 5" />

      {/* The subject. The notch points at 0° — the way the reference photo
          already sees them. */}
      <circle cx={C} cy={C} r="15" className="fill-white/10" />
      <path d={`M ${C} ${C - 15} l 5 8 h -10 z`} className="fill-white/45" />

      {AZIMUTHS.map((a) => {
        const [x, y] = pointAt(a.degrees);
        const on = picked.includes(a.id);
        const isRef = a.id === REFERENCE_POSE.split('/')[0];
        return (
          <g key={a.id} onClick={() => onToggle(a.id)} className="cursor-pointer"
            role="button" tabIndex={0} aria-pressed={on} aria-label={a.label}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(a.id); }
            }}>
            <title>{`${a.label} · ${a.degrees}°`}</title>
            <circle cx={x} cy={y} r={HIT} fill="transparent" />
            {on && (
              <line x1={C} y1={C} x2={x} y2={y} stroke="currentColor"
                className="text-primary/40" strokeWidth="1.5" />
            )}
            <circle cx={x} cy={y} r="11"
              className={on
                ? 'fill-primary stroke-primary'
                : 'fill-gray-800 stroke-white/25 hover:stroke-white/60'}
              strokeWidth="1.5" />
            {on && <circle cx={x} cy={y} r="3.5" className="fill-gray-950" />}
            {isRef && !on && <circle cx={x} cy={y} r="3.5" className="fill-white/40" />}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * `onShoot(poses)` queues the run and resolves when the request is done.
 * `onClose` dismisses the dialog.
 *
 * Rendered as its own layer (`data-probe-layer`) so the responsive probe treats
 * it as a sheet that covers the page by design instead of budgeting it as fixed
 * chrome that ate the fold.
 */
export default function CameraAnglePicker({ onShoot, onClose,
  busy = false, inline = false, disabled = false }) {
  const [azimuths, setAzimuths] = useState(['front', 'right', 'back', 'left']);
  const [elevations, setElevations] = useState(['eye']);
  const [distances, setDistances] = useState(['medium']);
  const [sending, setSending] = useState(false);
  // {setting, effective, default} from the catalog, null until it answers. The
  // Model row edits the app-wide `camera.unet` — the same key Settings shows —
  // and this panel is where the choice is made because it is where the cost of
  // a wrong build is felt. Fetched here rather than passed in: the picker
  // mounts in two hosts (Gallery, dataset lightbox) and neither owns config.
  const [unet, setUnet] = useState(null);
  const closeRef = useRef(null);

  // Focus moves INTO the dialog on open (the close button, like the dataset
  // lightbox does). Without it, focus stays on the 📷 button underneath — and
  // in the Gallery that host walks ← → on window, so the reference picture
  // would flip behind the dial while the run still shoots the original.
  useEffect(() => { closeRef.current?.focus(); }, []);

  useEffect(() => {
    let alive = true;
    apiFetch('/api/camera/catalog')
      .then((d) => { if (alive && d?.unet) setUnet({ ...d.unet, effectiveSetting: d.unet.setting }); })
      .catch(() => {});           // no row is better than a row that lies
    return () => { alive = false; };
  }, []);

  const selection = { azimuths, elevations, distances };
  const poses = useMemo(() => posesFor(selection),
    [azimuths, elevations, distances]);   // eslint-disable-line react-hooks/exhaustive-deps
  const refusal = selectionRefusal(selection);
  const steps = unet?.setting === unet?.effectiveSetting ? unet?.steps : undefined;
  const long = isLongRun(poses.length, steps);
  const active = sending || busy;

  const run = async () => {
    if (refusal || active || disabled) return;
    setSending(true);
    try {
      await onShoot(poses);
    } finally {
      setSending(false);
    }
  };

  const compactButton = `${controlHeight('sm')} inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold transition-colors disabled:opacity-40`;
  const secondaryButton = 'border-border bg-surface text-content hover:bg-surface-raised';
  const axisButton = (on, label, hint, onClick, key) => (
    <button key={key} type="button" onClick={onClick} aria-pressed={on} title={hint}
      className={`${compactButton} min-w-0 ${on
        ? 'border-primary/50 bg-primary/20 text-content'
        : secondaryButton}`}>
      {label}
    </button>
  );

  return (
    <div data-probe-layer={inline ? undefined : true}
      className={inline ? 'min-w-0' : 'fixed inset-0 z-[9998] flex items-center justify-center bg-black/80 p-3 sm:p-6'}
      role={inline ? 'region' : 'dialog'} aria-modal={inline ? undefined : true} aria-label="Choose camera positions"
      /* stopPropagation ALWAYS, then the backdrop test. This picker mounts in
         two hosts, and one of them (the dataset lightbox) closes ITSELF on any
         click that reaches its root — without the stop, every tap on a dial
         dot bubbled up and quit the whole viewer, picker included. Found on a
         phone, not by the probe: the probe opens the picker on the Gallery,
         where the picker is a sibling and nothing bubbles. */
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose?.();
      }}
      /* Keys pressed INSIDE the picker are the picker's: the Model combobox is
         a text field, and without the stop, ← → while fixing a typed path walk
         the Gallery underneath, and any letter is a verdict in the dataset
         host. Escape here is the one-layer rule applied to THIS layer — the
         combobox already stops the press that only closes its dropdown. Keys
         pressed with focus OUTSIDE this tree still reach the hosts' window
         listeners, which keep their own cameraOpen branches for exactly that. */
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose?.();
      }}>
      {/* `bg-surface-overlay`, not `bg-surface`: the latter is 4 % alpha and the
          page would read through the card. The contract test enforces it. */}
      <div className={`flex w-full flex-col overflow-hidden rounded-xl border border-white/10 bg-surface-overlay ${inline ? '' : 'max-h-full max-w-3xl shadow-2xl'}`}>

        <header className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
          <Camera className="size-5 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="font-sans text-base font-semibold text-gray-100">Camera Angles</h2>
          </div>
          {!inline && <button type="button" onClick={onClose} aria-label="Close" ref={closeRef}
            className="min-h-10 lg:min-h-0 -mr-1 rounded-lg px-2 text-gray-400 hover:bg-white/5 hover:text-gray-200">
            <X className="size-4" aria-hidden />
          </button>}
        </header>

        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-3 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
          <section data-probe-panel="camera-dial" className="min-w-0">
            <h3 className="mb-2 font-mono text-2xs uppercase tracking-[0.14em] text-gray-400">
              Azimuth
            </h3>
            <AzimuthDial picked={azimuths} onToggle={(id) => setAzimuths((v) => toggle(v, id))} />
            <div className="mt-2 flex gap-2">
              <button type="button"
                onClick={() => setAzimuths(AZIMUTHS.map((a) => a.id))}
                className={`${compactButton} ${secondaryButton} flex-1`}>
                All Sides
              </button>
              <button type="button" onClick={() => setAzimuths([])}
                className={`${compactButton} ${secondaryButton} flex-1`}>
                Clear
              </button>
            </div>
          </section>

          <section data-probe-panel="camera-axes" className="min-w-0 space-y-3">
            <div>
              <h3 className="mb-2 font-mono text-2xs uppercase tracking-[0.14em] text-gray-400">
                Height
              </h3>
              <div className="grid grid-cols-4 gap-1">
                {ELEVATIONS.map((e) => axisButton(
                  elevations.includes(e.id), e.label, e.hint,
                  () => setElevations((v) => toggle(v, e.id)), e.id))}
              </div>
            </div>

            <div>
              <h3 className="mb-2 font-mono text-2xs uppercase tracking-[0.14em] text-gray-400">
                Distance
              </h3>
              <div className="grid grid-cols-3 gap-1">
                {DISTANCES.map((d) => axisButton(
                  distances.includes(d.id), d.label, null,
                  () => setDistances((v) => toggle(v, d.id)), d.id))}
              </div>
            </div>

            {unet && (
              <div className="[&_input]:text-base">
                <h3 className="mb-2 font-mono text-2xs uppercase tracking-[0.14em] text-gray-400">
                  Model
                </h3>
                <GlobalModelPicker section="camera" field="unet" slot="camera_unet"
                  label="camera model" value={unet.setting} pinFallback
                  onSaved={(next) => setUnet((u) => ({ ...u, setting: next }))}
                  onCommitted={() => {
                    apiFetch('/api/camera/catalog')
                      .then((data) => setUnet((u) => u?.setting === data.unet?.setting ? {
                        ...data.unet, effectiveSetting: data.unet.setting,
                      } : u))
                      .catch(() => {});
                  }} />
              </div>
            )}

            {!!poses.length && <div>
              <h3 className="mb-2 font-mono text-2xs uppercase tracking-[0.14em] text-gray-400">
                Prompts
              </h3>
              {/* Every prompt, scrollable. It used to stop at the old cap and
                  say "narrow the selection", which was the cap talking; the list
                  is a preview of what leaves the app, and truncating it hid
                  exactly the poses a long run most needs to be checked on. */}
              <ul className="max-h-16 space-y-0.5 overflow-y-auto rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-2xs leading-relaxed text-gray-400">
                {poses.map((p) => {
                  const [a, e, d] = p.split('/');
                  return <li key={p} className="truncate">{posePrompt(a, e, d)}</li>;
                })}
              </ul>
            </div>}
          </section>
        </div>

        <footer className="space-y-2 border-t border-border px-3 py-2">
          <p className={`whitespace-nowrap text-xs ${long ? 'text-amber-300' : 'text-content-muted'}`}>
            {refusal ? 'Pick a camera position' : costSentence(poses.length, steps)}
            {long && !refusal && <span className="ml-2" title="Cancel views in the system queue">Long Run</span>}
          </p>
          <div className={`grid gap-2 ${inline ? 'grid-cols-1' : 'grid-cols-2'}`}>
            {!inline && <button type="button" onClick={onClose} className={`${compactButton} ${secondaryButton}`}>
              Cancel
            </button>}
            <button type="button" onClick={run} disabled={!!refusal || active || disabled}
              aria-busy={active}
              className={`${compactButton} border-transparent bg-gradient-primary text-gray-950 enabled:hover:brightness-110`}>
              {active ? 'Queueing' : poses.length ? `Shoot ${poses.length}` : 'Shoot'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
