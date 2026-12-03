import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { readinessSignature, overrideAck } from '../../utils/readinessOverride';
import { HelpBadge } from '../../help/HelpMode';
import { Button } from '../common/Controls.jsx';

/*
 * Training-readiness badge mirrors server GET /train/preflight checks and verdict: ready, warnings
 * or blocked, with expandable checks. Failed checks targeting workspace sections offer Fix through
 * onJump. Debounce refetches when relevant curation/caption/leak counters change, not every poll,
 * because preflight reads images from disk for dHash. Render nothing before loading or when the
 * backend gates training with 409 because ai-toolkit is absent.
 */

const VERDICT = {
  ready: { icon: CheckCircle2, label: 'Ready to train', cls: 'border-emerald-400/40 bg-emerald-500/10', iconCls: 'text-emerald-400' },
  warnings: { icon: AlertTriangle, label: 'Almost ready', cls: 'border-amber-400/40 bg-amber-500/10', iconCls: 'text-amber-400' },
  blocked: { icon: XCircle, label: 'Not ready', cls: 'border-red-400/40 bg-red-500/10', iconCls: 'text-red-400' },
};
const ROW_ICON = { ok: '✓', warn: '⚠', fail: '✕' };
const ROW_CLS = { ok: 'text-emerald-400', warn: 'text-amber-300', fail: 'text-red-300' };

// `endpoint` (optional): the preflight URL to read. Default = the image lane's,
// byte for byte, so nothing that already mounts this card changes. The video
// workspace passes its own — the report has the same shape (`checks` +
// `verdict`), and one card rendering both is the parity rule made literal.
export default function TrainingReadiness({ datasetId, trainType, variant, refreshKey, onJump,
                                            onOverrideChange, onReviewDuplicates, endpoint = null }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  // Continue anyway acknowledges a bypassable QUALITY blocker. Uncheck whenever the blocking-state
  // signature changes, preventing a stale acknowledgment from surviving a new blocker, including a
  // physical one.
  const [ack, setAck] = useState(false);
  const timer = useRef(null);
  useEffect(() => {
    let alive = true;
    // Debounce because counters update in bursts during captioning.
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (trainType) params.set('train_type', trainType);
        if (variant) params.set('variant', variant);
        const qs = params.size ? `?${params.toString()}` : '';
        const url = endpoint || `/api/dataset/${datasetId}/train/preflight${qs}`;
        const r = await fetch(url, { credentials: 'include' });
        if (!r.ok) { if (alive) setData(null); return; }   // 409 AI Toolkit missing → no data
        const d = await r.json();
        if (alive && d.ok) setData(d);
      } catch { /* Transient failure: retry on the next counter change. */ }
    }, 400);
    return () => { alive = false; clearTimeout(timer.current); };
  }, [datasetId, trainType, variant, refreshKey, endpoint]);

  // Reset the ack whenever the blocking state changes (a new blocker, a fixed one,
  // an override that just became unavailable) so a stale tick never rides forward.
  const sig = readinessSignature(data);
  useEffect(() => { setAck(false); }, [sig]);
  // Report the server-authoritative ack upward (false unless the override is both
  // offered AND ticked). Runs on null data too → parent clears its state.
  useEffect(() => { onOverrideChange?.(overrideAck(data, ack)); },
    [sig, ack, data, onOverrideChange]);

  if (!data || !(data.checks || []).length) return null;
  const v = VERDICT[data.verdict] || VERDICT.warnings;
  const warns = data.checks.filter((c) => c.status === 'warn').length;
  const fails = data.checks.filter((c) => c.status === 'fail').length;
  const subtitle = data.verdict === 'ready'
    ? `${data.checks.length} checks passed`
    : [fails && `${fails} blocker(s)`, warns && `${warns} warning(s)`].filter(Boolean).join(' · ');

  return (
    <div className={`rounded-lg border ${v.cls}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex min-h-10 w-full items-center gap-2 px-3 py-2 text-left lg:min-h-0">
        <v.icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${v.iconCls}`} />
        <span className="text-content text-sm font-semibold">{v.label}</span>
        <span className="min-w-0 truncate text-xs text-content-subtle" title={subtitle}>{subtitle}</span>
        <span aria-hidden className="ml-auto text-content-subtle text-xs">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <ul className="m-0 grid grid-cols-1 gap-x-8 gap-y-3 px-3 pb-3 list-none xl:grid-cols-2">
          {data.checks.map((c) => (
            <li key={c.id} className="grid min-h-10 grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-2 text-sm lg:min-h-7">
              <span aria-hidden className={`w-4 shrink-0 text-center font-bold ${ROW_CLS[c.status]}`}>
                {ROW_ICON[c.status]}
              </span>
              <div className="min-w-0 space-y-0.5">
                <span className="block font-medium text-content">{c.label}</span>
                <span className="block break-words text-xs leading-relaxed text-content-muted">{c.detail}</span>
              </div>
              {c.status !== 'ok' && c.target && (
                <Button type="button" size="sm" noShrink onClick={() => {
                  if (c.id === 'duplicates' && onReviewDuplicates && data.dup_pairs?.length) {
                    onReviewDuplicates(data);
                  } else onJump?.(c.target);
                }}>
                  {c.id === 'duplicates' && onReviewDuplicates && data.dup_pairs?.length ? 'Review Pairs' : 'Fix'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {/*
       * Offer Continue anyway ONLY when every blocker is a bypassable QUALITY safeguard, using
       * data.can_override to mirror the server. Physical impossibilities such as zero images or a
       * missing slider prompt hide the checkbox and still prevent launch. Keep it outside
       * collapsed details while a bypassable blocker exists.
       */}
      {data.can_override && (
        <div className="flex items-start gap-2 px-3 pb-2 text-xs">
          <label className="flex items-start gap-2 cursor-pointer">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)}
              className="accent-red-400 w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span className="flex flex-col gap-0.5">
              <span className="text-content font-medium">
                Train with unresolved issues
              </span>
              {data.override_hint && (
                <span className="text-content-subtle">{data.override_hint}</span>
              )}
            </span>
          </label>
          <HelpBadge topic="training-continue-anyway" />
        </div>
      )}
    </div>
  );
}
