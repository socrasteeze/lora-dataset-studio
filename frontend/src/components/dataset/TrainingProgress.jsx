import { useEffect, useRef, useState } from 'react';

import { formatDownloadProgress } from '../../utils/downloadProgress';
import LaunchProgress from './LaunchProgress';

/* Live view of the CURRENT run (mounted by TrainingPanel while this dataset
   trains): progress bar, loss sparkline, and the sample previews ai-toolkit
   writes every sample_every steps. Polls /train/progress every 5 s.

   Sparkline design (single series): one hue (the app's indigo accent), 2px
   line, no legend (the label names it), values/labels in text tokens — and a
   text readout of the current loss so the number never depends on the plot. */

const POLL_MS = 5000;

export function ExternalProgress({ data }) {
  return <>
    <LossSparkline curve={data.loss_curve} />
    {data.checkpoints.length > 0 && <details>
      <summary className="min-h-11 cursor-pointer leading-[44px]">Checkpoints ({data.checkpoints.length})</summary>
      {data.checkpoints.map(file => <a key={file.url} href={file.url} download
        className="block min-h-11 truncate leading-[44px] text-indigo-300 underline">
        {file.final ? 'Final' : 'Step ' + file.step} · {file.name}
      </a>)}
    </details>}
    {data.samples.length > 0 && <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-4">
      {data.samples.map(file => file.video
        ? <video key={file.url} className="h-36 w-full object-contain" controls preload="none" src={file.url} />
        : <a key={file.url} href={file.url} target="_blank" rel="noreferrer">
          <img className="h-36 w-full object-contain" loading="lazy" alt={file.name} src={file.url} />
        </a>)}
    </div>}
  </>
}

function LossSparkline({ curve }) {
  const [hover, setHover] = useState(null);   // {step, loss, x, y}
  if (!curve || curve.length < 2) return null;
  const W = 560, H = 64, PAD = 4;
  const losses = curve.map((p) => p[1]);
  const steps = curve.map((p) => p[0]);
  const minL = Math.min(...losses), maxL = Math.max(...losses);
  const minS = steps[0], maxS = steps[steps.length - 1];
  const x = (s) => PAD + ((s - minS) / Math.max(1, maxS - minS)) * (W - 2 * PAD);
  const y = (l) => maxL === minL ? H / 2 : PAD + ((maxL - l) / (maxL - minL)) * (H - 2 * PAD);
  const points = curve.map(([s, l]) => `${x(s).toFixed(1)},${y(l).toFixed(1)}`).join(' ');
  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = curve[0], bd = Infinity;
    for (const p of curve) {
      const d = Math.abs(x(p[0]) - px);
      if (d < bd) { bd = d; best = p; }
    }
    setHover({ step: best[0], loss: best[1], x: x(best[0]), y: y(best[1]) });
  };
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-2 text-2xs text-content-subtle">
        <span className="uppercase text-content-muted">Loss</span>
        <span className="tabular-nums">min {minL.toExponential(2)} · max {maxL.toExponential(2)}</span>
        {hover && (
          <span className="ml-auto tabular-nums text-content">
            step {hover.step} · loss {hover.loss.toExponential(3)}
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-16 rounded bg-app/40 border border-border"
        role="img" aria-label={`Training loss curve, ${curve.length} points, latest ${losses[losses.length - 1].toExponential(3)}`}
        onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <polyline points={points} fill="none" stroke="#818cf8" strokeWidth="2"
          strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {hover && (
          <circle cx={hover.x} cy={hover.y} r="3.5" fill="#818cf8" stroke="#0b0b10" strokeWidth="2" />
        )}
      </svg>
    </div>
  );
}

/* The byte counter of whatever the run is currently fetching. Before this, the
   longest phase of a fresh run — pulling 26 GB of base weights — was one
   motionless sentence, with nothing to tell a slow download from a stalled one.
   Absent (null) whenever nothing parsable is in the log, in which case the phase
   sentence above stands alone exactly as it used to.

   Deliberately not aria-live: the figures change every few seconds, and a bar
   that re-announces itself is worse than no bar. The role/label/valuenow trio
   lets a screen reader read it ON DEMAND, and valuenow moves at most 100 times
   over a 26 GB download. */
function DownloadProgress({ download }) {
  const d = formatDownloadProgress(download);
  if (!d) return null;
  return (
    <div className="flex flex-col gap-1">
      {/* 400 px: the figures wrap under the label instead of overflowing. */}
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-2xs">
        <span className="text-content font-semibold tabular-nums">{d.headline}</span>
        {d.detail && <span className="text-content-muted tabular-nums">{d.detail}</span>}
      </div>
      {d.percent != null && (
        <div className="h-1.5 rounded bg-app/60 border border-border overflow-hidden"
          role="progressbar" aria-valuenow={d.percent} aria-valuemin={0} aria-valuemax={100}
          aria-label={d.aria}>
          <div className="h-full bg-sky-400/70 transition-all duration-700"
            style={{ width: `${d.percent}%` }} />
        </div>
      )}
    </div>
  );
}

/* `showLaunch` is false where the CALLER already renders the launch checklist
   from the run's own payload (the Runs hub card): the poll answers for the
   dataset's newest run, so letting both draw it would print two checklists
   that can disagree. */
export default function TrainingProgress({ datasetId, base, trainType, variant,
                                          cloud = false, showLaunch = true, runId = null }) {
  const [prog, setProg] = useState(null);
  const timer = useRef(null);
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const qs = new URLSearchParams();
        if (base != null) qs.set('base_model', base);
        if (trainType) qs.set('train_type', trainType);
        if (variant) qs.set('variant', variant);
        if (cloud && runId != null) qs.set('run_id', runId);
        const r = await fetch(`/api/dataset/${datasetId}/train/${cloud ? 'cloud/' : ''}progress?${qs}`, { credentials: 'include' });
        if (r.ok) {
          const d = await r.json();
          if (alive) setProg(d);
        }
      } catch { /* transient poll error — next tick retries */ }
      if (alive) timer.current = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => { alive = false; clearTimeout(timer.current); };
  }, [datasetId, base, trainType, variant, cloud, runId]);

  // The export downgraded a requested masked run to UNMASKED (rembg missing or the
  // mask pass crashed). Warn loudly — a multi-hour run training the wrong way is
  // exactly the kind of silent failure worth surfacing.
  const masksWarn = prog?.masks_skipped ? (
    <p className="m-0 rounded-md border border-amber-400/40 bg-amber-500/10 px-2 py-1 text-amber-200 text-2xs">
      ⚠ Training <b>UNMASKED</b> · Mask generation failed. Install ML extras in Setup and retry.
    </p>
  ) : null;

  if (!prog || (!prog.log_exists && !(prog.samples || []).length)) {
    return (
      <div className="flex flex-col gap-1">
        {masksWarn}
        {/* The cloud progress poll is addressed by dataset + family, so on a
            dataset that has already trained it answers for the NEWEST run —
            which is why a live card could carry 'error — Run failed' from a
            previous run underneath its own healthy status. A payload the
            backend marks inactive says nothing about the run being watched, so
            it is shown as nothing. */}
        {cloud && showLaunch && prog?.launch ? (
          <LaunchProgress launch={prog.launch} />
        ) : cloud && prog?.phase && prog.active !== false ? (
          <p className="m-0 text-sky-300 text-2xs">
            ☁ {prog.phase}{prog.phase_detail ? ` · ${prog.phase_detail}` : ''}
          </p>
        ) : (!cloud || prog?.active !== false) ? (
          <p className="m-0 text-content-subtle text-2xs">
            Starting
          </p>
        ) : null}
      </div>
    );
  }
  const pct = prog.step && prog.total ? Math.min(100, Math.round((prog.step / prog.total) * 100)) : null;
  const samples = prog.samples || [];
  return (
    <div className="lds-section flex flex-col gap-2 py-2">
      {masksWarn}
      {cloud && showLaunch && prog.launch ? <LaunchProgress launch={prog.launch} /> : cloud && prog.phase && (
        <p className="m-0 text-sky-300 text-2xs">{prog.phase}{prog.phase_detail ? ` · ${prog.phase_detail}` : ''}</p>
      )}
      <DownloadProgress download={prog.download} />
      {pct != null && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-2xs text-content-muted flex-wrap">
            <span className="text-content font-semibold tabular-nums">{prog.step} / {prog.total} steps ({pct}%)</span>
            {prog.loss != null && <span className="tabular-nums">loss {prog.loss.toExponential(3)}</span>}
            {prog.speed && <span className="tabular-nums">{prog.speed}</span>}
            {prog.eta && <span className="tabular-nums">ETA {prog.eta}</span>}
          </div>
          <div className="h-2 rounded bg-app/60 border border-border overflow-hidden"
            role="progressbar" aria-valuenow={prog.step} aria-valuemin={0} aria-valuemax={prog.total}
            aria-label="Training progress">
            <div className="h-full bg-gradient-primary transition-all duration-700" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}
      <LossSparkline curve={prog.loss_curve} />
      {samples.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-content-muted text-2xs uppercase">
            Latest Samples
          </span>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {samples.map((s) => {
              const qs = new URLSearchParams();
              if (base != null) qs.set('base_model', base);
              if (trainType) qs.set('train_type', trainType);
              if (variant) qs.set('variant', variant);
              if (cloud && runId != null) qs.set('run_id', runId);
              const url = `/api/dataset/${datasetId}/train/${cloud ? 'cloud/' : ''}sample/${encodeURIComponent(s.filename)}?${qs}`;
              return (
                <a key={s.filename} href={url} target="_blank" rel="noreferrer"
                  title={`Step ${s.step} · prompt ${s.prompt_idx + 1} (open full size)`}
                  className="relative shrink-0 w-20 h-20 rounded border border-border overflow-hidden hover:border-indigo-400">
                  <img src={url} alt={`Training sample at step ${s.step}`} loading="lazy"
                    className="w-full h-full object-cover" />
                  <span className="absolute bottom-0 inset-x-0 bg-black/70 text-white text-2xs text-center tabular-nums">
                    step {s.step}
                  </span>
                </a>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
