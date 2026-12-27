// react-frontend/src/components/dataset/studio/StackCompositionPanel.jsx
/**
 * Stack composition shows every LoRA, weight and trigger in the displayed run. Replace LoRA
 * Ranking for stacks: a one-entry ranking adds nothing, while composition distinguishes the stack
 * from a solo-LoRA image. Save as best setting stores the stack's winning WEIGHTS through a POST
 * body built by tested stackResults helpers. Use two rows for name/trigger/weight: at 400 px,
 * placing them side by side crushes the name, as in LoraStackPanel.
 */
import { useState } from 'react';
import { HelpBadge } from '../../../help/HelpMode';
import { bestStackPayload, fmtWeight } from './stackResults';

// injectTrigger reflects the DISPLAYED RUN as read from its cells by the parent, not the current
// checkbox. A run launched unchecked must still say so after the checkbox is checked again.
export default function StackCompositionPanel({ members, onSaveBest, saving = false, savedAt = null,
  injectTrigger = true }) {
  const [open, setOpen] = useState(true);
  if (!members?.length) return null;
  const payload = bestStackPayload(members);

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-sky-400/40 bg-surface-raised px-3 py-2">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
          className="flex items-center gap-2 text-left text-content-muted text-2xs uppercase">
          <span aria-hidden>{open ? '▾' : '▸'}</span>
          🧬 Stack Composition ({members.length})
        </button>
        <HelpBadge topic="studio-stack-results" />
      </div>

      {open && (
        <>
          <ol className="m-0 flex list-none flex-col gap-1 p-0">
            {members.map((m, i) => (
              <li key={`${m.dataset_id}:${m.filename}`}
                className="flex flex-col gap-0.5 rounded bg-app/30 px-1.5 py-1 text-2xs">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="w-4 shrink-0 text-right text-content-subtle tabular-nums">{i + 1}.</span>
                  <span className="min-w-0 flex-1 truncate text-content font-medium" title={m.label}>
                    {m.label}
                  </span>
                  <span className="shrink-0 rounded border border-sky-400/50 bg-sky-400/15 px-1.5 py-px font-semibold tabular-nums text-sky-200"
                    title={`Weight of ${m.label} in this stack`}>
                    {fmtWeight(m.weight)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 pl-5">
                  {m.head && (
                    <span className="text-content-subtle text-2xs"
                      title="Sets the dataset and default prompt.">
                      head
                    </span>
                  )}
                  {m.trigger ? (
                    <code className="min-w-0 truncate rounded border border-indigo-400/40 bg-indigo-500/10 px-1.5 py-px text-2xs font-semibold text-indigo-300"
                      title={injectTrigger
                        ? `Trigger word injected into the prompt: ${m.trigger}`
                        : `Unused trigger: ${m.trigger}`}>
                      {m.trigger}
                    </code>
                  ) : (
                    // Older runs did not snapshot stacked LoRA triggers. Explain that instead of
                    // implying there were none.
                    <span className="text-content-subtle text-2xs" title="This run did not record triggers.">
                      Trigger Unknown
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>

          <p className="m-0 text-content-subtle text-2xs leading-relaxed">
            {injectTrigger
              ? 'All triggers applied.'
              : 'No triggers applied.'}
          </p>

          {payload ? (
            <button type="button" onClick={() => onSaveBest?.(payload)} disabled={saving}
              className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-2xs font-semibold text-amber-200 disabled:opacity-40">
              {saving ? 'Saving' : '★ Save Best Weights'}
            </button>
          ) : (
            <p className="m-0 text-content-subtle text-2xs">
              Source datasets unknown. Relaunch the stack to save weights.
            </p>
          )}
          {savedAt && (
            <p className="m-0 text-emerald-300 text-2xs" role="status">
              ★ Stack and weights saved as best.
            </p>
          )}
        </>
      )}
    </div>
  );
}
