// react-frontend/src/components/dataset/studio/LoraRankingPanel.jsx
/**
 * LoRA ranking panel uses backend-sorted data.lora_ranking to show likes, dislikes, net and Wilson
 * score per LoRA. Collapsible, matching BestPerModelList's bg-surface-raised and uppercase header.
 * Accessibility: explicit rank numbers rather than color alone, and signed net deltas.
 */
import { useState } from 'react';

export default function LoraRankingPanel({ ranking }) {
  const [open, setOpen] = useState(true);
  if (!Array.isArray(ranking) || ranking.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface-raised px-3 py-2">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex items-center gap-2 text-left text-content-muted text-2xs uppercase">
        <span aria-hidden>{open ? '▾' : '▸'}</span>
        🏆 LoRA Ranking ({ranking.length})
      </button>
      {open && (
        <ol className="flex flex-col gap-1 m-0 p-0 list-none">
          {ranking.map((r, i) => {
            const net = r.net ?? ((r.likes || 0) - (r.dislikes || 0));
            return (
              <li key={r.dataset_id}
                className="flex items-center gap-2 flex-wrap text-2xs rounded px-1.5 py-1 bg-app/30">
                <span className="text-content-subtle tabular-nums w-5 text-right" aria-label={`Rank ${i + 1}`}>#{i + 1}</span>
                <span className="text-content font-medium truncate max-w-[160px]" title={`${r.lora_label} · ${r.dataset_name || ''}`}>
                  {r.lora_label}
                </span>
                <span className="text-green-300 tabular-nums" aria-label={`${r.likes || 0} likes`}>👍 {r.likes || 0}</span>
                <span className="text-red-300 tabular-nums" aria-label={`${r.dislikes || 0} dislikes`}>👎 {r.dislikes || 0}</span>
                <span className="text-content-subtle tabular-nums" title="Likes minus dislikes">
                  net {net > 0 ? `+${net}` : net}
                </span>
                {r.wilson != null && (
                  <span className="ml-auto text-content-muted tabular-nums" title="Confidence score (Wilson lower bound)">
                    {Math.round(r.wilson * 100)}%
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {open && <HowVotingWorks />}
    </div>
  );
}

/** The ranking is not "most likes wins", and that surprises people: a config with
 *  6👍4👎 sits BELOW one with 2👍0👎. Explaining it where the numbers are shown is
 *  the only place it lands — nobody goes looking for it in the docs. */
function HowVotingWorks() {
  const [open, setOpen] = useState(false);
  return (
    <details className="mt-1 rounded border border-border bg-app"
      open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer select-none px-2 py-1 text-2xs text-content-subtle hover:text-content">
        Ranking Method
      </summary>
      <div className="flex flex-col gap-1.5 px-2 pb-2 text-2xs leading-relaxed text-content-muted">
        <p className="m-0">Votes count per configuration. Failed images do not count.</p>
        <p className="m-0">The score uses the lower confidence bound for approval, so fewer votes reduce confidence.</p>
        <p className="m-0">
          Fewer than three votes means low confidence.
        </p>
      </div>
    </details>
  );
}
