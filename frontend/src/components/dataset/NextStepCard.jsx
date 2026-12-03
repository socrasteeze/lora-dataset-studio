import { useEffect, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import { btnClass, controlHeight } from '../common/controls';

const LS_KEY = 'guidedCardCollapsed';

export default function NextStepCard({ step, busy, totalImages, onAction, actionLabel }) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(LS_KEY) === '1');
  const forceOpen = totalImages === 0;
  const open = forceOpen || !collapsed;
  useEffect(() => { if (!forceOpen) localStorage.setItem(LS_KEY, collapsed ? '1' : '0'); },
    [collapsed, forceOpen]);
  if (!step) return null;

  const title = (
    <>
      <Lightbulb aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
      <span className="truncate">Next step: {step.label}</span>
    </>
  );

  return (
    <div role="status" className="flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-surface-raised px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
      {forceOpen ? (
        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-content">{title}</span>
      ) : (
        <button type="button" onClick={() => setCollapsed((v) => !v)} aria-expanded={open}
          className={`${controlHeight()} flex min-w-0 items-center gap-2 text-left text-sm font-semibold text-content`}
          title={open ? 'Collapse next step' : 'Expand next step'}>
          {title}
          <span aria-hidden className="shrink-0 text-content-subtle">{open ? '▾' : '▸'}</span>
        </button>
      )}
      {open && (
        <button type="button" onClick={onAction} disabled={busy}
          className={`${btnClass({ variant: 'primary', noShrink: true })} w-full sm:w-auto`}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
