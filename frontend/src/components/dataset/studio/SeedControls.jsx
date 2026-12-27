import { runCost } from './runCost';
import { Dices } from 'lucide-react';

// Seed controls: value, reroll, lock/unlock, generations per configuration and count, extracted
// unchanged from LoraTestStudio.jsx. Accessibility: image count deliberately has NO aria-live
// because every configuration click recalculates it and would cause constant announcements.
// promptMult names the checked-history-prompt multiplier already included in total, explaining why
// the count grows.
export default function SeedControls({ seed, seedLocked, onReroll, onToggleLock, genCount, onGenCount, total, batchMult = 1, promptMult = 1, secondsPerImage = null }) {
  // The old hardcoded 12 seconds per image matched a 4090 with Z-Image Turbo but not other setups.
  // secondsPerImage is this machine's measured median, null until enough history exists, then use
  // fallback.
  const cost = runCost(total * genCount, secondsPerImage);
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-content-subtle text-2xs tabular-nums">
        Seed <code className="text-content-muted">{seed}</code>
      </span>
      <button type="button" onClick={onReroll}
        className="px-2 py-0.5 rounded bg-surface text-content-muted text-2xs">
        <Dices aria-hidden="true" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />New Seed
      </button>
      <button type="button" onClick={onToggleLock}
        aria-pressed={seedLocked}
        className={`px-2 py-0.5 rounded text-2xs ${seedLocked ? 'bg-indigo-500/20 border border-indigo-400/40 text-indigo-200' : 'bg-surface text-content-muted'}`}
        title={seedLocked ? 'Reuse this seed for every test.' : 'Use a new seed for each test.'}>
        {seedLocked ? '🔒 Locked' : '🔓 Auto'}
      </button>
      <label className="flex items-center gap-1 text-2xs text-content-muted"
        title="Each image uses a different seed.">
        ×
        <select value={genCount} onChange={(e) => onGenCount(Number(e.target.value))}
          className="px-1 py-0.5 rounded bg-surface border border-border text-content text-base/4">
          {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        Images per Config
      </label>
      {/*
       * No aria-live: every configuration click recalculates this count, so a live region would
       * repeat it constantly.
       */}
      <span className="text-2xs tabular-nums text-content-subtle"
        title={[
          batchMult > 1 ? `Once without LoRAs and once per batch LoRA (×${batchMult})` : null,
          cost.measured
            ? `Recent median: ${cost.secondsPerImage}s per image`
            : 'Estimate based on limited data.',
        ].filter(Boolean).join(' · ')}>
        {cost.cells} image(s) ({cost.measured ? '' : '~'}{cost.label})
        {batchMult > 1 && <span className="text-amber-300"> · ⚖ ×{batchMult}</span>}
        {promptMult > 1 && <span className="text-purple-300"> · 📝 ×{promptMult}</span>}
      </span>
    </div>
  );
}
