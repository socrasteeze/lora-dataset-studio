import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Target, Trash2 } from 'lucide-react';
import DatasetGridItem from './DatasetGridItem';
import IdentityTools from '../shared/IdentityTools.jsx';
import TileSizeControl from '../shared/TileSizeControl';
import useMediaQuery from '../../hooks/useMediaQuery.js';
import { bankTileGridClass, RAIL_SIDE_BY_SIDE_PX } from '../bank/bankLayout.js';
import { nextSelection } from '../shared/rangeSelect.js';
import KleinImproveNote from './KleinImproveNote';
import { isSmallImageRescueRow } from '../../utils/smallImageRescue';
import { partitionKleinImproveSelection } from '../../utils/kleinBulkImprove';
import { improvementStateByParent } from './improveCandidates.js';
import { GRID_PAGE_SIZE, clampPage, pageOfIndex, pageSlice } from './gridPaging.js';
import {
  availableImproveEngines,
  describeImproveLaunch,
  improveBatchLabel,
  improveConfirmMessage,
  improveEngineBlockedReason,
} from '../../utils/improveEngines';
import { useCapabilities } from '../../context/CapabilitiesContext';
import { useToast } from '../common/Toast';
import { btnClass, btnShape } from '../common/controls';
import { autoTriageAvailable, autoTriageEmptyReason } from './faceScoringGate.js';
import { bulkActionMessage, createBulkActionGate } from './bulkActionGate.js';
import { useSelectionShortcuts } from '../../hooks/useSelectionShortcuts.js';
import ShortcutKey from '../shared/ShortcutKey';
import { READS_STAY_OPEN, datasetBusyReason } from './datasetBusyReason.js';
import {
  belowThreshold, autoTriageFailureMessage,
  autoTriageOwnershipForResult,
  createAutoTriageRunGate,
  runAutoTriageBatches,
  updateAutoTriageRuns,
} from './autoTriageApply.js';

const DEFAULT_GREEN = 0.50;
const AUTO_TRIAGE_HELP = 'Keeps scores at or above the threshold. Manual decisions stay.';

// Thumbnail size (S/M/L): three steps avoid a fiddly slider with no useful extra granularity.
// Persist as a GLOBAL preference, not per dataset, like datasetGenerator: this controls display,
// not dataset data. Columns reuse the bank grid: 5/4/3 on phone widths, the bank's
// responsive classes on desktop. Default stays Medium.
const TILE_SIZE_KEY = 'datasetGridTileSize';
const TILE_SIZE_TITLE = {
  S: 'Small tiles',
  M: 'Medium tiles (default)',
  L: 'Large tiles',
};

/* Auto-triage (A2): pre-mark scorable images by face-score threshold —
   score >= t -> keep, below -> reject. It marks the currently UNDECIDED scorable
   images AND re-owns the images IT decided earlier in this session, so the panel
   stays after an Apply and is replayable: move the slider, Re-apply, and the
   whole {previously auto-triaged} ∪ {new undecided} set is re-sorted at the new
   threshold. A manual ✓/✕ made after an auto-triage releases that image from the
   replay set — its status no longer matches what auto-triage assigned it — so
   manual decisions are never re-flipped. (Blind spot: manually re-affirming the
   SAME status auto-triage already set is indistinguishable and may be re-sorted.)
   Client-side derivation from the payload the grid already has; applies through
   the same batch endpoint as the manual multi-select, which already allows a
   direct keep<->reject switch (no backend change). */
function AutoTriageBar({ images, allImages, datasetId, faceThresholds, onBatch, busy,
                         applying, onApplyingChange, onAnalyzeFaces }) {
  const autoTriageRunGateRef = useRef(null);
  if (!autoTriageRunGateRef.current) {
    autoTriageRunGateRef.current = createAutoTriageRunGate(datasetId);
  }
  // Invalidate the previous dataset synchronously during render. A passive
  // effect is too late: its old promise may settle between commit and effect.
  autoTriageRunGateRef.current.syncDataset(datasetId);
  const [t, setT] = useState(() => faceThresholds?.green ?? DEFAULT_GREEN);
  // Session memory: image id -> the status auto-triage last assigned it
  // ('keep'|'reject'). An image whose CURRENT status still equals this value is
  // still "owned" by auto-triage and re-enters a Re-apply; if the user changed it
  // by hand since, its status diverges and it drops out (manual decision wins).
  const [owned, setOwned] = useState({});
  const [lastRun, setLastRun] = useState(null); // {kept, rejected, t} of the last Apply
  const [applyFailure, setApplyFailure] = useState(null);
  const [showHelp, setShowHelp] = useState(false);

  // A different dataset = a fresh session (the component isn't remounted on a
  // dataset switch — no key on <DatasetGrid> — so reset explicitly, like the
  // sibling per-dataset states elsewhere in the workspace).
  useEffect(() => {
    setOwned({});
    setLastRun(null);
    setApplyFailure(null);
    setShowHelp(false);
    setT(faceThresholds?.green ?? DEFAULT_GREEN);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetId]);

  const isScorable = (i) => i.filename && i.face_state === 'scorable' && i.face_score != null;
  // Always-eligible: the undecided scorable images.
  const pending = useMemo(
    () => images.filter((i) => i.status === 'pending' && isScorable(i)), [images]);
  // Still owned by auto-triage: present, scorable, and status unchanged since we set it.
  const ownedImgs = useMemo(
    () => images.filter((i) => isScorable(i) && owned[i.id] != null && i.status === owned[i.id]),
    [images, owned]);
  // Replay scope = new undecided ∪ still-owned (disjoint: a 'pending' status can
  // never equal an owned 'keep'/'reject').
  const replay = useMemo(() => [...pending, ...ownedImgs], [pending, ownedImgs]);

  // Keep the panel while there is anything to triage OR anything it still owns.
  // With nothing to do it STAYS and says why: three unrelated situations used to
  // render as the same silent absence (see autoTriageEmptyReason).
  const targets = belowThreshold(allImages, t);
  if (!replay.length && !belowThreshold(allImages, Infinity).delete.length) {
    const empty = autoTriageEmptyReason(images, allImages);
    if (!empty) return null;
    return (
      <div className="lds-section grid min-w-0 items-center gap-2 py-2 sm:grid-cols-[auto_minmax(0,1fr)]">
        <span className="inline-flex items-center gap-1.5 text-content-muted text-sm font-semibold shrink-0"><Target aria-hidden="true" className="h-4 w-4" /> Auto-triage</span>
         {empty.kind === 'never_scored'
          ? <button type="button" className={btnClass({ size: 'sm' })} disabled={busy}
              onClick={onAnalyzeFaces}>Analyze faces</button>
          : <span role="status" className="text-xs text-content-subtle">{empty.message}</span>}
      </div>
    );
  }

  const isReplay = lastRun != null; // at least one Apply already happened this session
  const keepTargets = replay.filter((i) => i.face_score >= t);
  const rejectTargets = replay.filter((i) => i.face_score < t);
  // Only flip the images that aren't already at their target status (no-op churn).
  const keepIds = keepTargets.filter((i) => i.status !== 'keep').map((i) => i.id);
  const rejectIds = rejectTargets.filter((i) => i.status !== 'reject').map((i) => i.id);
  const nothingToDo = !keepIds.length && !rejectIds.length;

  const apply = async (action) => {
    const runGate = autoTriageRunGateRef.current;
    if (busy || runGate.hasActive(datasetId)) return;
    const token = runGate.begin(datasetId);
    if (!token) return;
    onApplyingChange(datasetId, token, true);
    setApplyFailure(null);
    try {
      if (action) {
        const ids = targets[action];
        const label = action === 'delete' ? 'Delete' : 'Regenerate';
        if (window.confirm(`${label} ${ids.length} images below ${t.toFixed(2)} across this dataset? Files included.`)) {
          await onBatch(ids, action, { threshold: t });
        }
        return;
      }
      const result = await runAutoTriageBatches({
        onBatch,
        keepIds,
        rejectIds,
        shouldContinue: () => runGate.isCurrent(token),
      });
      if (!runGate.isCurrent(token)) return;
      const next = autoTriageOwnershipForResult({
        result, keepTargets, rejectTargets, previousOwnership: owned,
      });
      if (!result.ok) {
        runGate.commit(token, () => {
          // A successful first POST is already durable even if the second one
          // failed. Keep those rows in the replay set so Retry/Re-apply can
          // still re-sort them after refresh changed pending -> keep/reject.
          setOwned(next);
          setApplyFailure(result);
        });
        return;
      }
      // Re-own the WHOLE replay scope at this threshold (incl. images left unchanged)
      // and forget any previously-owned image no longer in scope (manual override).
      runGate.commit(token, () => {
        setOwned(next);
        setLastRun({ kept: keepTargets.length, rejected: rejectTargets.length, t });
      });
    } finally {
      // `finish` settles this token's dataset even after navigation, but invokes
      // its callback only while the token still belongs to the visible session.
      // The parent's token-aware Map means settling A can never unlock B.
      const settled = runGate.finish(token, () => {});
      if (settled) onApplyingChange(token.datasetId, token, false);
    }
  };

  return (
    <div className="lds-section relative grid grid-cols-2 items-center gap-2 py-2">
      <div className="col-span-full flex items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-content text-sm font-semibold"><Target aria-hidden="true" className="h-4 w-4" /> Auto-triage</span>
        <button type="button" onClick={() => setShowHelp((v) => !v)}
          aria-expanded={showHelp} aria-label="About Auto-triage"
          title="About Auto-triage"
          className={`${btnClass({ size: 'sm' })} min-w-10`}>
          ?
        </button>
      </div>
      {showHelp && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setShowHelp(false)} aria-hidden />
          <p role="tooltip" className="absolute left-2 top-full z-50 mt-1 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-surface-overlay p-3 text-2xs leading-snug text-content-muted shadow-xl">
            {AUTO_TRIAGE_HELP}
          </p>
        </>
      )}
      <label className="col-span-full flex items-center gap-2 text-xs text-content-muted">
        keep&nbsp;≥
        <input type="range" min="0.30" max="0.70" step="0.01" value={t}
          onChange={(e) => setT(parseFloat(e.target.value))}
          aria-label="Face-score threshold for auto-triage" className="min-w-0 flex-1" />
        <span className="font-mono text-content w-10">{t.toFixed(2)}</span>
      </label>
      <span className="text-xs text-content-subtle">
        → keep {keepTargets.length} · reject {rejectTargets.length}
        {isReplay
          ? ` (re-sort ${ownedImgs.length}${pending.length ? ` + ${pending.length} new` : ''})`
          : ` (of ${replay.length} undecided)`}
      </span>
      <button type="button" onClick={() => apply()} disabled={busy || applying || nothingToDo}
        title="Triage scored images. Manual decisions stay."
        className={btnClass({ size: 'sm' })}>
        {applying ? 'Applying' : isReplay ? 'Re-apply' : 'Apply'}
      </button>
      <div className="col-span-full grid grid-cols-2 gap-2">
        {['delete', 'regenerate'].map(action => (
          <button key={action} type="button" onClick={() => apply(action)}
            className={`${btnClass({ size: 'sm' })} min-h-10 whitespace-nowrap`}
            disabled={busy || applying || !targets[action].length}>
            {action === 'delete' ? 'Delete' : 'Regenerate'} {targets[action].length}
          </button>
        ))}
      </div>
      <span role="status" aria-live="polite" aria-atomic="true"
        className="col-span-full text-xs text-emerald-400">
        {applying
          ? 'Applying auto-triage'
          : lastRun && !applyFailure
            ? `✓ applied: kept ${lastRun.kept} · rejected ${lastRun.rejected} at ≥ ${lastRun.t.toFixed(2)}`
            : ''}
      </span>
      {applyFailure && (
        <span role="alert" className="col-span-full text-xs text-rose-300">
          {autoTriageFailureMessage(applyFailure)}
        </span>
      )}
    </div>
  );
}

/* Page navigator for the image wall — deliberately the same shape and wording as
   the Bank grid's (← Prev · "1–500 of 6211" · Next →), because it is the same
   gesture on the same kind of surface. Rendered ABOVE and BELOW the grid: a full
   page is tens of thousands of pixels tall, and a bottom-only pager would mean
   scrolling all the way back up to move on. Buttons share the row's width at
   min-h-11 (44 px), so the whole thing is usable with a thumb at 400 px. */
function GridPager({ view, onGo, where }) {
  if (!view.paged) return null;
  const btn = 'min-h-11 flex-1 rounded-lg border border-border bg-surface px-3 py-1 '
    + 'text-content font-semibold disabled:opacity-40 hover:bg-surface-raised';
  return (
    <nav aria-label={`Image grid pages (${where})`}
      className="flex flex-wrap items-center gap-2 text-xs">
      <button type="button" disabled={view.page === 0} onClick={() => onGo(view.page - 1)}
        className={btn}>← Prev</button>
      <span className="shrink-0 text-center tabular-nums">
        <span className="block text-content-muted">{view.from}-{view.to} of {view.total}</span>
        <span className="block text-content-subtle">page {view.page + 1}/{view.pages}</span>
      </span>
      <button type="button" disabled={view.page >= view.pages - 1} onClick={() => onGo(view.page + 1)}
        className={btn}>Next →</button>
    </nav>
  );
}

export default function DatasetGrid({ images, datasetId, datasetInstanceId = null, onStatus, onCaption, onCrop, onDelete,
                                      onMirror, onRegenerate, onScoreFace, scoringFaceIds, onAnalyzeFaces, onSwapFace, onReimprove, onView, onBatch, onAddTag, busy,
                                      /* Queue-lane gates (GitHub #44). `busy` is every pass and still guards
                                         every WRITE; these two are only what refuses a NEW queued job, and there
                                         are TWO of them because the launches they gate are different work:
                                         `improveBusy` for the ✨ batch and the per-tile re-improve (the backend
                                         answers 409 to a second improve batch), `generateBusy` for 🔄 / ✏️ retry,
                                         which enqueue a 'generate' the backend accepts freely. Merging them is
                                         exactly the bug this pair exists to prevent: the tiles then read the
                                         improve gate and stay grey for the whole improve batch — #44's own
                                         symptom, on the surface its release note promised. Both default to
                                         `busy`, so a caller that passes neither keeps the old blanket. */
                                      improveBusy = undefined, generateBusy = undefined,
                                      /* And the third question, for the writes that CURATE an image
                                         (keep/reject, caption, crop, mirror, rotate, delete, score,
                                         watermark): is a pass running that owns the rows? Queued work
                                         does not, and every one of those writes is defended server-side
                                         already. Defaults to `busy` like its two siblings. */
                                      curationBusy = undefined, nonces,
                                      mirroringIds, faceThresholds, datasetKind = 'character',
                                      onImproveBatch, kleinAvailable = false,
                                      eligibilityImages, dualCaptions = false,
                                      subjectType = '',
                                      // Server's reason why face scoring can't run here
                                      // (string) or null — auto-triage acts on face
                                      // scores, so it stands down when they can't be
                                      // trusted. Existing scores are NOT deleted.
                                      faceScoringBlocked = null,
                                      activity = null,
                                      // Which image the lightbox is currently on
                                      // (null when it is closed).
                                      viewingImageId = null,
                                      onBulkBusyChange, onIdentityChanged, onSelectionChange }) {
  const toast = useToast();
  const { caps } = useCapabilities();
  const [selected, setSelected] = useState(() => new Set());
  useEffect(() => {
    const alive = new Set((images || []).filter((image) => image.filename).map((image) => image.id));
    onSelectionChange?.(datasetId, [...selected].filter((id) => alive.has(id)));
  }, [datasetId, selected, images, onSelectionChange]);
  useEffect(() => () => onSelectionChange?.(datasetId, []), [datasetId, onSelectionChange]);
  // The last tile ticked without Shift — where a Shift-click range starts. A
  // ref: moving it must not redraw the grid.
  const selectAnchor = useRef(null);
  const bulkActionGateRef = useRef(null);
  if (!bulkActionGateRef.current) bulkActionGateRef.current = createBulkActionGate();
  const [bulkAction, setBulkAction] = useState(null);
  // Track Auto-triage by dataset AND opaque run token. Navigation can leave a
  // request settling in A while B is open; only A stays locked, and a late A
  // finish cannot delete a newer token for either dataset.
  const [autoTriageRuns, setAutoTriageRuns] = useState(() => new Map());
  const setAutoTriageRun = useCallback((runDatasetId, token, active) => {
    setAutoTriageRuns((previous) => (
      updateAutoTriageRuns(previous, runDatasetId, token, active)
    ));
  }, []);
  // Only the LAUNCH request is tracked locally; the batch's own progress comes
  // from the server (`activity`), so it survives a reload and a closed tab.
  const [launchingImprove, setLaunchingImprove] = useState(false);
  const improveLabel = improveBatchLabel(activity);
  // Klein is always offered (its button carries the reason when it can't run);
  // SeedVR2 joins the toolbar only once it is actually installed — until then it
  // is a Setup task, not a choice.
  const improveEngines = useMemo(() => availableImproveEngines(caps), [caps]);
  // Which SOURCE tiles have an upscale waiting for review (or still rendering).
  // Computed ONCE for the whole grid: per tile it would be a scan of every
  // sibling on every render, and a 400-image dataset renders a lot.
  const improvementStates = useMemo(
    () => improvementStateByParent(images), [images]);
  const autoTriageApplying = autoTriageRuns.has(datasetId);
  const bulkBusy = busy || launchingImprove || !!bulkAction || autoTriageApplying;
  // Same three local locks, but over the queue-lane gate: launching an improve
  // or a retry while a generation batch is still running is exactly what #44
  // asked for, and the backend queue serializes them anyway.
  const localLaunchLock = launchingImprove || !!bulkAction || autoTriageApplying;
  const improveLaunchBusy = (improveBusy ?? busy) || localLaunchLock;
  const curationWriteBusy = (curationBusy ?? busy) || localLaunchLock;
  const generateLaunchBusy = (generateBusy ?? busy) || localLaunchLock;
  /* WHAT BLOCKS WHAT — three answers, not one.
     `bulkBusy` blocks WRITES: a running pass owns the pixels, the statuses and
     the files, and a second writer would race it. That has never been in doubt.
     `selectionLocked` blocks the TICK BOXES, and only for the actions that are
     spending the selection right now (a bulk keep/reject/delete, an improve
     launch, an auto-triage apply) — each of those snapshots the ids at click
     time and CLEARS the selection when it returns, so a selection made while
     one is in flight would be silently thrown away. A dataset pass
     (`busy`: generation, captioning, watermark scan…) is deliberately NOT in
     that list: it was handed its own list of images when it started and cannot
     be shifted by anything ticked afterwards.
     READS are in neither list — inspecting an image writes nothing. */
  const selectionLocked = launchingImprove || !!bulkAction || autoTriageApplying;
  // The sentence a refused write shows, instead of going quietly grey. `activity`
  // is the server's snapshot (name, progress, time left); a purely local lock
  // has none and still gets an honest generic line.
  const busyReason = bulkBusy ? datasetBusyReason(busy ? activity : null) : null;
  useEffect(() => {
    onBulkBusyChange?.(bulkBusy);
    return () => onBulkBusyChange?.(false);
  }, [bulkBusy, onBulkBusyChange]);
  // Which page of the filtered list is on screen. Only the RENDERING is paged:
  // the selection, the bulk actions, auto-triage and every count keep reading
  // the full list (see gridPaging.js).
  const [page, setPage] = useState(0);
  useEffect(() => {
    setSelected(new Set());
    setLaunchingImprove(false);
    setPage(0);
  }, [datasetId]);
  // A filter, a delete or a status flip can shrink the list under the page the
  // user is standing on; land them on the last real page instead of a blank
  // grid that would read as data loss.
  useEffect(() => {
    setPage((p) => clampPage(p, (images || []).length));
  }, [images]);
  // The lightbox's ⟨ / ⟩ walk the WHOLE filtered list (see lightboxNavigation.js),
  // so they can carry the user off this page. Follow them, silently and without
  // scrolling — the grid is behind an overlay; this is only so that closing it
  // reveals the page the inspected image is actually on. No-op when the id is
  // already on this page, which is every step inside a page.
  useEffect(() => {
    if (viewingImageId == null) return;
    const index = (images || []).findIndex((i) => i && i.id === viewingImageId);
    if (index < 0) return;
    setPage((p) => (pageOfIndex(index) === p ? p : pageOfIndex(index)));
  }, [viewingImageId, images]);
  // Prune ids that vanished (deleted / poll refresh) so stale selections can't act.
  useEffect(() => {
    setSelected((prev) => {
      // The delete endpoint is synchronous, but refreshes the dataset before
      // its promise returns. Keep the exact selection visible until that return;
      // the action's own success path clears it immediately afterwards.
      if (bulkActionGateRef.current.active?.action === 'delete') return prev;
      const alive = new Set(images
        .filter((i) => i.filename && !isSmallImageRescueRow(i))
        .map((i) => i.id));
      const next = new Set([...prev].filter((id) => alive.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [images]);
  // Thumbnail size: a UI preference, not dataset data — persisted globally
  // (same lazy-init + effect pattern as `datasetGenerator` in VariationCatalog).
  // Runs before the early return below so hook order stays stable.
  const [tileSize, setTileSize] = useState(() => {
    try {
      const v = localStorage.getItem(TILE_SIZE_KEY);
      return v === 'S' || v === 'M' || v === 'L' ? v : 'M';
    } catch { return 'M'; }
  });
  useEffect(() => {
    try { localStorage.setItem(TILE_SIZE_KEY, tileSize); } catch { /* ignore — private mode */ }
  }, [tileSize]);
  // Same compact breakpoint the bank grid uses: phone/PWA widths get 5/4/3.
  const compactTiles = useMediaQuery(`(max-width: ${RAIL_SIDE_BY_SIDE_PX - 1}px)`);

  const cropSelection = selected.size === 1 && onCrop && !curationWriteBusy
    ? images?.find((img) => selected.has(img.id)) : null;
  const canCropSelection = cropSelection?.filename && improvementStates.get(cropSelection.id) !== 'generating';
  useSelectionShortcuts({
    enabled: !!images?.length && selected.size > 0 && !curationWriteBusy && typeof onBatch === 'function',
    selectedCount: selected.size,
    onKeep: () => act('keep'),
    onReject: () => act('reject'),
    onCrop: canCropSelection ? () => onCrop(cropSelection) : undefined,
    onError: (error) => toast.error(error?.message || 'Could not save the selection.'),
  });

  if (!images || !images.length) {
    return (
      <p id="ds-images-review" tabIndex={-1} data-workspace-focus
        className="text-content-subtle text-xs scroll-mt-20">
        No images yet.
      </p>
    );
  }
  // Rescue winners remain editable one-by-one (caption/crop), but their paired
  // provenance makes generic bulk status/delete unsafe. Never select them here.
  const selectable = images.filter((i) => i.filename && !isSmallImageRescueRow(i));
  // What is actually mounted. Everything below still reasons about `images`.
  const view = pageSlice(images, page, GRID_PAGE_SIZE);
  const goToPage = (next) => {
    setPage(clampPage(next, images.length));
    // Land at the top of the grid: the tiles under the cursor are now different
    // images, and finishing a page leaves you tens of thousands of pixels down
    // a page that no longer exists.
    try {
      document.getElementById('ds-images-review')?.scrollIntoView({ block: 'start' });
    } catch { /* no DOM (tests) — the page still changed, which is what matters */ }
  };
  const ids = [...selected];
  const improveUniverse = Array.isArray(eligibilityImages) ? eligibilityImages : images;
  // The dataset BEFORE the grid filters — `images` is what the filters left. Auto
  // triage needs both to tell "nothing to do" from "your filter is hiding it".
  const unfilteredImages = Array.isArray(eligibilityImages) ? eligibilityImages : images;
  const improveSelection = partitionKleinImproveSelection(improveUniverse, ids);
  const exclusionSummary = [...improveSelection.excluded.reduce((counts, item) => {
    counts.set(item.reason, (counts.get(item.reason) || 0) + 1);
    return counts;
  }, new Map())].map(([reason, count]) => `${count} ${reason}`).join(' · ');
  // Shift-click ticks the run from the last ticked tile to this one, over the
  // page on screen; see shared/rangeSelect.js.
  const toggle = (id, e) => {
    if (selectionLocked) return;
    // Read before the updater, which StrictMode runs twice.
    const anchor = selectAnchor.current;
    setSelected((prev) => {
      const order = view.items.filter((i) => i.filename && !isSmallImageRescueRow(i)).map((i) => i.id);
      const r = nextSelection(prev, order, id, anchor, { shift: Boolean(e && e.shiftKey) });
      selectAnchor.current = r.anchor;
      return r.selected;
    });
  };
  const act = async (action) => {
    if (bulkBusy || bulkActionGateRef.current.active || !ids.length) return;
    if (action === 'delete'
        && !window.confirm(`Permanently delete the ${ids.length} selected image(s) (files included)?`)) return;
    const actionIds = [...ids];
    const token = bulkActionGateRef.current.begin(action, actionIds.length);
    if (!token) return;
    setBulkAction(token);
    try {
      const affected = await onBatch(actionIds, action);
      // A resolved numeric result is the hook's success contract. On rejection
      // or an explicit failure, keep the selection ready for a retry.
      if (typeof affected === 'number') setSelected(new Set());
    } finally {
      bulkActionGateRef.current.finish(token);
      setBulkAction(null);
    }
  };
  // 🏷️ Add tag: one tag appended to the selected captions; the server skips
  // captions that already hold it and images not captioned yet.
  const addTag = async () => {
    if (bulkBusy || bulkActionGateRef.current.active || !ids.length) return;
    const tag = window.prompt(`Tag to add to the ${ids.length} selected image(s):`)?.trim();
    if (!tag) return;
    const added = await onAddTag([...ids], tag);
    if (typeof added === 'number') setSelected(new Set());
  };
  // Hand the whole selection to the server in ONE call. The client keeps the
  // eligibility partition (it already holds the rows, and the confirm must state
  // what will be skipped); the server re-checks it and owns the pacing.
  const improveSelected = async (engineId) => {
    const { eligible, excluded } = partitionKleinImproveSelection(improveUniverse, ids);
    if (!onImproveBatch || !eligible.length || improveLaunchBusy) return;
    if (improveEngineBlockedReason(engineId, {
      caps, engines: caps?.engines, eligibleCount: eligible.length,
    })) return;
    if (!window.confirm(improveConfirmMessage(engineId, {
      eligibleCount: eligible.length,
      excludedCount: excluded.length,
      exclusionSummary,
    }))) return;
    setLaunchingImprove(true);
    try {
      const result = await onImproveBatch(eligible.map((image) => image.id), engineId);
      if (result?.ok) {
        setSelected(new Set());
        toast.success(describeImproveLaunch(result));
      }
      // A failed launch already surfaced its own error toast (and the selection is
      // kept so the user can retry once the reason is fixed).
    } catch (error) {
      toast.error(`Could not start the improvement batch: ${error?.message || 'unknown error'}`);
    } finally {
      setLaunchingImprove(false);
    }
  };
  const batchBtn = `${btnShape({ size: 'sm' })} font-semibold`;

  return (
    <div id="ds-images-review" tabIndex={-1} data-workspace-focus
      className="flex flex-col gap-2 scroll-mt-20">
      <IdentityTools key={String(datasetId) + ':' + datasetInstanceId}
        source="dataset" scopeId={datasetId} imageIds={[...selected]}
        busy={bulkBusy} defaultKind={subjectType === 'anime' ? 'anime' : 'person'}
        onChanged={onIdentityChanged} />
      {/* Says what the pass BLOCKS, once, in words — the per-button titles name
          which pass, and a title is not readable on a touch screen at all. */}
      {busyReason && (
        <p role="status" aria-live="polite"
          className="rounded-lg border border-amber-400/30 bg-amber-400/5 px-2.5 py-1.5 text-2xs leading-snug text-amber-100/90">
          <span aria-hidden="true">🔒 </span>{READS_STAY_OPEN}
        </p>
      )}
      {onBatch && autoTriageAvailable(faceScoringBlocked) && (
        <AutoTriageBar images={images.filter((image) => !isSmallImageRescueRow(image))}
          allImages={unfilteredImages.filter((image) => !isSmallImageRescueRow(image))}
          datasetId={datasetId} faceThresholds={faceThresholds} onBatch={onBatch} onAnalyzeFaces={onAnalyzeFaces}
          busy={bulkBusy} applying={autoTriageApplying} onApplyingChange={setAutoTriageRun} />
      )}
      <div id="ds-images-bulk" tabIndex={-1}
        className="grid grid-cols-2 items-center gap-2 text-xs scroll-mt-20">
        {onBatch && (
          selected.size === 0 ? (
            <>
              {/* The grid shows one page at a time, so this button has to say
                  what it takes: EVERY image the current filters show, not the
                  500 on screen (same rule as the Bank's "whole filter, all
                  pages"). A selection also survives a page change. */}
              <button type="button" data-workspace-focus
                disabled={bulkBusy}
                title="Select all matching images across pages"
                onClick={() => setSelected(new Set(selectable.map((i) => i.id)))}
                className={btnClass()}>Select All ({selectable.length})</button>
            </>
          ) : (
            <div role="toolbar" aria-label="Bulk actions on the selection"
              className="col-span-full flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-indigo-400/40 bg-indigo-500/10 px-2.5 py-1.5">
              <span className="text-content font-semibold">{selected.size} selected</span>
              {bulkAction && (
                <span role="status" aria-live="polite" aria-atomic="true"
                  className="rounded-md border border-amber-400/40 bg-amber-500/10 px-2 py-1 text-amber-200">
                  {bulkActionMessage(bulkAction)}
                </span>
              )}
              <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4 max-sm:[&>button:last-child:nth-child(odd)]:col-span-full">
              <button type="button" disabled={curationWriteBusy} onClick={() => act('reject')}
                title="Reject the selected images (R)" aria-keyshortcuts="R"
                className={`${batchBtn} bg-red-600/80 text-white`}>✕ Reject<ShortcutKey>R</ShortcutKey></button>
              <button type="button" disabled={curationWriteBusy} onClick={() => act('keep')}
                title="Keep the selected images (K)" aria-keyshortcuts="K"
                className={`${batchBtn} bg-green-600/80 text-white`}>✓ Keep<ShortcutKey>K</ShortcutKey></button>
              <button type="button" disabled={curationWriteBusy} onClick={() => act('pending')}
                title="Back to undecided" className={`${batchBtn} bg-surface text-content border border-border`}>↺ Undecide</button>
              <button type="button" disabled={curationWriteBusy} onClick={() => act('clear_caption')}
                title="Clear captions on selected images."
                className={`${batchBtn} bg-surface text-content border border-border`}>🧹 Clear Captions</button>
              {onAddTag && (
                <button type="button" disabled={curationWriteBusy} onClick={addTag}
                  title="Add a tag to selected captions."
                  className={`${batchBtn} bg-surface text-content border border-border`}>🏷️ Add Tag</button>
              )}
              {/* One button per engine that can actually run, because the two
                  passes are a CHOICE, not two qualities of the same thing:
                  Klein re-renders detail (and can move skin and colour),
                  SeedVR2 resolves it and leaves the look alone (issue #32,
                  SurpassHR). Each button's title carries that sentence, so the
                  difference is readable before the click. Each action fills its grid cell. */}
              {onImproveBatch && improveEngines.map((engine) => {
                const blocked = improveEngineBlockedReason(engine.id, {
                  caps, engines: caps?.engines,
                  eligibleCount: improveSelection.eligible.length,
                });
                return (
                  <button key={engine.id} type="button"
                    onClick={() => improveSelected(engine.id)}
                    disabled={improveLaunchBusy || !!improveLabel || !!blocked}
                    title={blocked
                      ? `${blocked}${exclusionSummary ? ` ${exclusionSummary}.` : ''}`
                      : `${engine.summary}${exclusionSummary ? ` Excluded: ${exclusionSummary}.` : ''}`}
                    className={`${batchBtn} border border-indigo-400/50 bg-indigo-500/20 text-indigo-100`}>
                    {improveLabel || `${engine.emoji} ${engine.action} (${improveSelection.eligible.length})`}
                  </button>
                );
              })}
              <button type="button" disabled={curationWriteBusy} onClick={() => act('delete')}
                className={`${batchBtn} bg-red-500/15 border border-red-500/40 text-red-300`}>
                {bulkAction?.action === 'delete' ? bulkActionMessage(bulkAction) : <><Trash2 aria-hidden="true" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Delete</>}
              </button>
              </div>
              {onImproveBatch && improveSelection.excluded.length > 0 && (
                <span className="text-content-subtle" title={exclusionSummary}>
                  {improveSelection.excluded.length} not eligible
                </span>
              )}
              <span className="grid w-full grid-cols-2 gap-2">
                <button type="button" disabled={bulkBusy}
                  title="Select all matching images across pages"
                  onClick={() => setSelected(new Set(selectable.map((i) => i.id)))}
                  className={btnClass({ size: 'sm' })}>Select All ({selectable.length})</button>
                <button type="button" disabled={bulkBusy} onClick={() => setSelected(new Set())}
                  className={btnClass({ size: 'sm' })}>Clear Selection</button>
              </span>
              {/* A bulk improve is where the damage scales: the instruction that
                  turned ONE anime tile realistic is about to run on the whole
                  selection. w-full = its own line under the buttons, at every
                  width (Qeeyana, Reddit). */}
              {/* The anime-realism warning is about KLEIN's rewrite specifically —
                  a SeedVR2 pass does not restyle, so the note follows Klein. */}
              {onImproveBatch && kleinAvailable && improveSelection.eligible.length > 0 && (
                <KleinImproveNote subjectType={subjectType} datasetId={datasetId}
                  className="w-full border-t border-indigo-400/20 pt-1.5" />
              )}
            </div>
          )
        )}
        <TileSizeControl size={tileSize} onChange={setTileSize} titles={TILE_SIZE_TITLE} className="col-start-2 min-w-0" />
      </div>
      <GridPager view={view} onGo={goToPage} where="top" />
      <div className={`grid ${bankTileGridClass(tileSize, compactTiles)} gap-2`}>
        {view.items.map((img) => (
          <DatasetGridItem key={img.id} img={img} datasetId={datasetId} datasetInstanceId={datasetInstanceId} onStatus={onStatus} onCaption={onCaption}
            improvementState={improvementStates.get(img.id)}
            onSwapFace={onSwapFace} onCrop={onCrop} onDelete={onDelete} onMirror={onMirror}
            mirrorBusy={Boolean(mirroringIds?.has(img.id))} busy={bulkBusy}
            improveBusy={improveLaunchBusy} generateBusy={generateLaunchBusy}
            curationBusy={curationWriteBusy}
            busyReason={busyReason}
            onScoreFace={onScoreFace} scoreFaceBusy={Boolean(scoringFaceIds?.has(img.id))}
            faceScoringBusy={Boolean(scoringFaceIds?.size)}
            faceScoringBlocked={faceScoringBlocked}
            /* onRegenerate, onView and onReimprove are handed over UNCONDITIONALLY.
               Withholding a handler while its button's `disabled` says otherwise makes
               the button light up and do nothing — it happened to onView first, and it
               happened again here the moment 🔄 moved off `bulkBusy`. The refusal
               belongs in ONE place, the `disabled` the tile computes from the lane
               gates above, which already covers every case that must be refused. */
            onRegenerate={onRegenerate} onReimprove={onReimprove} onView={onView}
            selected={selected.has(img.id)}
            onToggleSelect={onBatch && !selectionLocked && !isSmallImageRescueRow(img) ? toggle : undefined}
            nonce={(nonces && nonces[img.id]) || 0} faceThresholds={faceThresholds}
            tileSize={tileSize} datasetKind={datasetKind} dualCaptions={dualCaptions} />
        ))}
      </div>
      <GridPager view={view} onGo={goToPage} where="bottom" />
    </div>
  );
}
