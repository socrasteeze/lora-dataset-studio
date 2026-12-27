import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { btnClass } from '../common/controls.js';

export default function DatasetGridMenu({ label, active, children }) {
  const id = useId();
  const trigger = useRef(null);
  const panel = useRef(null);
  const [open, setOpen] = useState(false);

  const placePanel = () => {
    const button = trigger.current;
    const anchor = button.getBoundingClientRect();
    const row = button.parentElement.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? window.innerHeight);
    const below = bottom - anchor.bottom - 8;
    const above = anchor.top - top - 8;
    const placeAbove = below < 240 && above > below;
    const width = window.matchMedia('(min-width: 640px)').matches ? Math.min(row.width, 304) : row.width;
    Object.assign(panel.current.style, {
      left: `${Math.min(anchor.left, row.right - width)}px`,
      width: `${width}px`,
      top: placeAbove ? 'auto' : `${Math.max(top + 4, anchor.bottom + 4)}px`,
      bottom: placeAbove ? `${window.innerHeight - Math.min(bottom, anchor.top) + 4}px` : 'auto',
      maxHeight: `${Math.max(0, Math.min(bottom - top - 8, placeAbove ? above : below))}px`,
    });
  };

  useEffect(() => {
    if (!open) return undefined;
    if (!active) {
      panel.current.hidePopover();
      return undefined;
    }
    window.addEventListener('scroll', placePanel, true);
    window.addEventListener('resize', placePanel);
    const viewport = window.visualViewport;
    viewport?.addEventListener('scroll', placePanel);
    viewport?.addEventListener('resize', placePanel);
    return () => {
      window.removeEventListener('scroll', placePanel, true);
      window.removeEventListener('resize', placePanel);
      viewport?.removeEventListener('scroll', placePanel);
      viewport?.removeEventListener('resize', placePanel);
    };
  }, [active, open]);

  const close = () => {
    if (!panel.current.matches(':popover-open')) return;
    panel.current.hidePopover();
    trigger.current.focus();
  };

  // The top layer keeps the panel clear of overflow containers and handles light dismiss.
  return (
    <>
      <button ref={trigger} type="button" popoverTarget={id} aria-expanded={open}
        className={`${btnClass({ size: 'sm' })} min-w-0 font-semibold max-lg:h-11 aria-expanded:bg-surface-raised`}>
        {label}<ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      </button>
      <div ref={panel} id={id} popover="auto" role="group" aria-label={label}
        onBeforeToggle={(event) => { if (event.newState === 'open') placePanel(); }}
        onToggle={(event) => setOpen(event.newState === 'open')}
        className="fixed inset-auto m-0 overflow-y-auto overscroll-contain rounded-lg border border-border bg-surface-overlay p-2 text-content shadow-2xl">
        <div className="flex flex-col gap-2">{typeof children === 'function' ? children(close) : children}</div>
      </div>
    </>
  );
}
