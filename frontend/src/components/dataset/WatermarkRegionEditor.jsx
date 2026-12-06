import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  MAX_WATERMARK_REGIONS,
  moveRegion,
  pointToNormalized,
  regionFromPoints,
  removeRegion,
  replaceRegion,
  resizeRegion,
} from '../../utils/watermarkRegions';

const HANDLES = [
  ['nw', 'top left', 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize'],
  ['ne', 'top right', 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize'],
  ['sw', 'bottom left', 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize'],
  ['se', 'bottom right', 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize'],
];

function cloneRegions(regions) {
  return regions.map((region) => [...region]);
}

function releasePointer(drag) {
  const target = drag?.captureTarget;
  try {
    if (target?.hasPointerCapture?.(drag.pointerId)) target.releasePointerCapture(drag.pointerId);
  } catch { /* capture can already be gone after pointercancel/unmount */ }
}

function regionChanged(before, after) {
  return before.some((value, index) => value !== after[index]);
}

function readImageRect(image) {
  const rect = image?.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function applyRegionBox(node, region) {
  if (!node || !region) return;
  const [left, top, right, bottom] = region;
  node.style.left = `${left * 100}%`;
  node.style.top = `${top * 100}%`;
  node.style.width = `${(right - left) * 100}%`;
  node.style.height = `${(bottom - top) * 100}%`;
}

function regionsFromDrag(drag, point) {
  if (drag.kind === 'add') {
    drag.changed = true;
    return [...cloneRegions(drag.startRegions), regionFromPoints(drag.startPoint, point)];
  }
  const dx = point[0] - drag.startPoint[0];
  const dy = point[1] - drag.startPoint[1];
  const startRegion = drag.startRegions[drag.index];
  const nextRegion = drag.kind === 'move'
    ? moveRegion(startRegion, dx, dy)
    : resizeRegion(startRegion, drag.corner, dx, dy);
  drag.changed = regionChanged(startRegion, nextRegion);
  return replaceRegion(drag.startRegions, drag.index, nextRegion);
}

const WatermarkEditorImage = memo(function WatermarkEditorImage({ src, alt, imageRef }) {
  return (
    <img
      ref={imageRef}
      src={src}
      alt={alt}
      draggable={false}
      onDragStart={(event) => event.preventDefault()}
      className="block max-h-[min(70vh,calc(100cqh_-_1.5rem))] max-w-[min(92vw,100cqw)] select-none"
    />
  );
});

export default function WatermarkRegionEditor({
  src,
  alt,
  regions,
  disabled = false,
  addMode = false,
  selectedIndex: controlledSelectedIndex,
  onAddModeChange,
  onSelectedIndexChange,
  onCommit,
  children,
}) {
  const propRegions = useMemo(
    () => cloneRegions(Array.isArray(regions) ? regions : []),
    [regions],
  );
  const propRegionsKey = JSON.stringify(propRegions);
  const [draftRegions, setDraftRegions] = useState(() => cloneRegions(propRegions));
  const [internalSelectedIndex, setInternalSelectedIndex] = useState(() => (
    propRegions.length ? 0 : null
  ));
  const selectionControlled = controlledSelectedIndex !== undefined;
  const selectedIndex = selectionControlled ? controlledSelectedIndex : internalSelectedIndex;
  const imageRef = useRef(null);
  const regionNodeRefs = useRef([]);
  const draftRegionsRef = useRef(draftRegions);
  const selectedIndexRef = useRef(selectedIndex);
  const dragRef = useRef(null);
  const lastSrcRef = useRef(src);
  const lastPropRegionsKeyRef = useRef(propRegionsKey);
  const onCommitRef = useRef(onCommit);
  const onAddModeChangeRef = useRef(onAddModeChange);
  const onSelectedIndexChangeRef = useRef(onSelectedIndexChange);
  const countId = useId();

  onCommitRef.current = onCommit;
  onAddModeChangeRef.current = onAddModeChange;
  onSelectedIndexChangeRef.current = onSelectedIndexChange;
  selectedIndexRef.current = selectedIndex;

  const updateDraft = useCallback((nextRegions) => {
    draftRegionsRef.current = nextRegions;
    setDraftRegions(nextRegions);
  }, []);

  const updateSelectedIndex = useCallback((nextOrUpdater) => {
    const next = typeof nextOrUpdater === 'function'
      ? nextOrUpdater(selectedIndexRef.current)
      : nextOrUpdater;
    if (next === selectedIndexRef.current) return;
    selectedIndexRef.current = next;
    if (!selectionControlled) setInternalSelectedIndex(next);
    onSelectedIndexChangeRef.current?.(next);
  }, [selectionControlled]);

  const cancelDragFrame = useCallback((drag) => {
    if (!drag?.raf) return;
    cancelAnimationFrame(drag.raf);
    drag.raf = 0;
  }, []);

  const paintDragRegions = useCallback((nextRegions, drag) => {
    draftRegionsRef.current = nextRegions;
    const index = drag.kind === 'add' ? nextRegions.length - 1 : drag.index;
    applyRegionBox(regionNodeRefs.current[index], nextRegions[index]);
  }, []);

  const abortInteraction = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    cancelDragFrame(drag);
    dragRef.current = null;
    releasePointer(drag);
    updateDraft(cloneRegions(drag.startRegions));
    updateSelectedIndex(drag.startSelectedIndex);
  }, [cancelDragFrame, updateDraft, updateSelectedIndex]);

  // Dataset refreshes replace the region arrays. Keep a live drag isolated from
  // stale renders, but cancel it if genuinely new image/region props arrive.
  useEffect(() => {
    const sourceChanged = lastSrcRef.current !== src;
    const regionsChanged = lastPropRegionsKeyRef.current !== propRegionsKey;
    if (!sourceChanged && !regionsChanged) return;

    abortInteraction();
    lastSrcRef.current = src;
    lastPropRegionsKeyRef.current = propRegionsKey;
    updateDraft(cloneRegions(propRegions));
    updateSelectedIndex((current) => {
      if (!propRegions.length) return null;
      if (sourceChanged || current == null) return 0;
      return Math.min(current, propRegions.length - 1);
    });
  }, [abortInteraction, propRegions, propRegionsKey, src, updateDraft, updateSelectedIndex]);

  useEffect(() => {
    if (disabled) abortInteraction();
  }, [abortInteraction, disabled]);

  // A parent re-render mid-drag would reset box styles from stale React state.
  // Re-apply the live draft so the box stays under the pointer.
  useLayoutEffect(() => {
    const drag = dragRef.current;
    if (!drag) return;
    draftRegionsRef.current.forEach((region, index) => {
      applyRegionBox(regionNodeRefs.current[index], region);
    });
  });

  const normalizedPoint = useCallback((event, rect) => {
    const box = rect || readImageRect(imageRef.current);
    if (!box) return null;
    return pointToNormalized(event, box);
  }, []);

  const emitCommit = useCallback((nextRegions) => {
    const next = cloneRegions(nextRegions);
    updateDraft(next);
    onCommitRef.current?.(cloneRegions(next));
  }, [updateDraft]);

  const beginInteraction = useCallback((event, kind, index = null, corner = null) => {
    if (disabled || dragRef.current) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const rect = readImageRect(imageRef.current);
    const point = normalizedPoint(event, rect);
    if (!point) return;

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus?.({ preventScroll: true });

    const startRegions = cloneRegions(draftRegionsRef.current);
    if (kind === 'add' && startRegions.length >= MAX_WATERMARK_REGIONS) return;

    const startSelectedIndex = selectedIndex;
    let nextIndex = index;
    if (kind === 'add') {
      nextIndex = startRegions.length;
      updateDraft([...startRegions, regionFromPoints(point, point)]);
    }
    updateSelectedIndex(nextIndex);

    try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* optional API */ }
    dragRef.current = {
      kind,
      corner,
      index: nextIndex,
      pointerId: event.pointerId,
      captureTarget: event.currentTarget,
      startPoint: point,
      startRegions,
      startSelectedIndex,
      changed: kind === 'add',
      rect,
      raf: 0,
      pendingPoint: null,
    };
  }, [disabled, normalizedPoint, selectedIndex, updateDraft, updateSelectedIndex]);

  const flushDragFrame = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    drag.raf = 0;
    const point = drag.pendingPoint;
    if (!point) return;
    paintDragRegions(regionsFromDrag(drag, point), drag);
  }, [paintDragRegions]);

  const moveInteraction = useCallback((event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const point = normalizedPoint(event, drag.rect);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    drag.pendingPoint = point;
    if (!drag.raf) drag.raf = requestAnimationFrame(flushDragFrame);
  }, [flushDragFrame, normalizedPoint]);

  const finishInteraction = useCallback((event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    // Pointer-up carries the authoritative final coordinates even when the
    // browser did not dispatch a last pointermove (common with quick pen taps).
    cancelDragFrame(drag);
    const point = normalizedPoint(event, drag.rect) || drag.pendingPoint;
    if (point) paintDragRegions(regionsFromDrag(drag, point), drag);
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = null;
    releasePointer(drag);

    if (drag.changed) emitCommit(draftRegionsRef.current);
    else updateDraft(cloneRegions(drag.startRegions));
    if (drag.kind === 'add' && drag.changed) onAddModeChangeRef.current?.(false);
  }, [cancelDragFrame, emitCommit, normalizedPoint, paintDragRegions, updateDraft]);

  const cancelInteraction = useCallback((event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    abortInteraction();
  }, [abortInteraction]);

  const onEditorKeyDown = useCallback((event) => {
    // The parent lightbox has single-key actions. Focused editor controls must
    // never turn c/d/x or arrow presses into review actions by accident.
    event.stopPropagation();
    if (disabled || (event.key !== 'Delete' && event.key !== 'Backspace')) return;
    if (selectedIndex == null || !draftRegionsRef.current[selectedIndex]) return;

    event.preventDefault();
    const next = removeRegion(draftRegionsRef.current, selectedIndex);
    updateSelectedIndex(next.length ? Math.min(selectedIndex, next.length - 1) : null);
    emitCommit(next);
  }, [disabled, emitCommit, selectedIndex, updateSelectedIndex]);

  const selectedText = selectedIndex == null
    ? 'No zone selected.'
    : `Zone ${selectedIndex + 1} selected.`;
  const limitReached = draftRegions.length >= MAX_WATERMARK_REGIONS;

  return (
    <div
      className="relative inline-block max-h-[min(70vh,calc(100cqh_-_1.5rem))] max-w-[min(92vw,100cqw)] leading-none"
      role="group"
      aria-label="Watermark correction region editor"
      aria-describedby={countId}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={onEditorKeyDown}
      onPointerMove={moveInteraction}
      onPointerUp={finishInteraction}
      onPointerCancel={cancelInteraction}
      onLostPointerCapture={cancelInteraction}
      style={{ touchAction: disabled ? undefined : 'none' }}
    >
      <WatermarkEditorImage src={src} alt={alt} imageRef={imageRef} />

      <span id={countId} className="sr-only" aria-live="polite">
        {draftRegions.length} watermark {draftRegions.length === 1 ? 'zone' : 'zones'}.{' '}
        {selectedText}{addMode ? ' Add mode armed: drag on the image to draw a zone.' : ''}
        {limitReached ? ` Maximum of ${MAX_WATERMARK_REGIONS} zones reached.` : ''}
      </span>

      {draftRegions.map((region, index) => {
        const selected = selectedIndex === index;
        const [left, top, right, bottom] = region;
        return (
          <div
            key={index}
            ref={(node) => { regionNodeRefs.current[index] = node; }}
            role="group"
            aria-label={`Watermark zone ${index + 1}`}
            className={`absolute rounded-sm border-2 ${selected
              ? 'z-20 border-sky-300 bg-sky-400/15 shadow-[0_0_0_1px_rgba(15,23,42,0.85)]'
              : 'z-10 border-amber-400 bg-amber-400/10'}`}
            style={{
              left: `${left * 100}%`,
              top: `${top * 100}%`,
              width: `${(right - left) * 100}%`,
              height: `${(bottom - top) * 100}%`,
            }}
          >
            <button
              type="button"
              disabled={disabled}
              aria-label={`Select and move watermark zone ${index + 1} of ${draftRegions.length}`}
              aria-pressed={selected}
              className="absolute inset-0 min-h-0 min-w-0 cursor-move bg-transparent disabled:cursor-default"
              style={{ touchAction: disabled ? undefined : 'none' }}
              onFocus={() => updateSelectedIndex(index)}
              onClick={(event) => { event.stopPropagation(); updateSelectedIndex(index); }}
              onPointerDown={(event) => beginInteraction(event, 'move', index)}
            />

            {selected && HANDLES.map(([corner, label, position]) => (
              <button
                key={corner}
                type="button"
                tabIndex={-1}
                disabled={disabled}
                aria-label={`Resize watermark zone ${index + 1} from the ${label} corner`}
                className={`absolute z-30 flex h-11 w-11 items-center justify-center bg-transparent ${position} disabled:cursor-default`}
                style={{ touchAction: disabled ? undefined : 'none' }}
                onClick={(event) => event.stopPropagation()}
                onPointerDown={(event) => beginInteraction(event, 'resize', index, corner)}
              >
                <span
                  aria-hidden="true"
                  className="h-3.5 w-3.5 rounded-full border-2 border-white bg-sky-300 shadow-md"
                />
              </button>
            ))}
          </div>
        );
      })}

      {addMode && !disabled && !limitReached && (
        <div
          className="absolute inset-0 z-40 cursor-crosshair"
          aria-label="Drag to add a watermark zone"
          onPointerDown={(event) => beginInteraction(event, 'add')}
          style={{ touchAction: 'none' }}
        />
      )}

      {children}
    </div>
  );
}
