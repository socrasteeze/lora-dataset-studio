import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lightbox = readFileSync(new URL('./WatermarkReviewLightbox.jsx', import.meta.url), 'utf8');
const editor = readFileSync(new URL('./WatermarkRegionEditor.jsx', import.meta.url), 'utf8');
const workspace = readFileSync(new URL('./DatasetWorkspace.jsx', import.meta.url), 'utf8');
const hook = readFileSync(new URL('../../hooks/useDataset.js', import.meta.url), 'utf8');
const bankLightbox = readFileSync(new URL('../bank/BankReviewLightbox.jsx', import.meta.url), 'utf8');

// The review lightbox stacks a fixed image cell over a controls bar. On a short
// mobile viewport a portrait image used to keep its natural height, overflow the
// flex-1 cell, and let the absolutely-positioned region box/handles paint over —
// and steal pointer events from — "Reset detection" and the rest of the bar.
// The fix: the image cell is a size-query container and the media caps its height
// to that cell (100cqh), reserving room for the resize-handle overhang.
const MEDIA_CAP = 'max-h-[min(70vh,calc(100cqh_-_1.5rem))] max-w-[min(92vw,100cqw)]';

test('image cell is a size-query container so the media can fit it', () => {
  assert.match(lightbox, /flex-1 min-h-0 flex items-center justify-center p-3 \[container-type:size\]/);
});

test('every rendered image caps its height to the cell, not just 70vh', () => {
  // plain (cleaning / terminal-outcome) image branch
  assert.ok(lightbox.includes(`block ${MEDIA_CAP} select-none`),
    'plain img must cap height to 100cqh');
  // region editor wrapper + its image
  assert.ok(editor.includes(`relative inline-block ${MEDIA_CAP} leading-none`),
    'editor container must cap height to 100cqh');
  assert.ok(editor.includes(`block ${MEDIA_CAP} select-none`),
    'editor img must cap height to 100cqh');
});

test('no image is left with the old unbounded 70vh-only cap', () => {
  assert.doesNotMatch(lightbox, /max-h-\[70vh\] max-w-\[92vw\]/);
  assert.doesNotMatch(editor, /max-h-\[70vh\] max-w-\[92vw\]/);
});

// --- Restore original (undo a clean) --------------------------------------

test('Restore original takes the Clean slot once a real edit ran, calling onRestore', () => {
  assert.match(lightbox, /onRestore/);                    // prop threaded through
  // Gated on a real pixel edit (cleanDetail set), not the "nothing to do" fallback.
  assert.match(lightbox,
    /const restorable = outcome === 'cleaned' && Boolean\(cleanDetail\[item\?\.id\]\)/);
  assert.match(lightbox, /\{restorable \? \(/);           // toggles the primary action button
  assert.match(lightbox, /↩ Restore original/);
  assert.match(lightbox, /await onRestore\(it\.id\)/);
});

test('restore drops the cleaned outcome + detail so the editor returns for a re-clean', () => {
  assert.match(lightbox, /setOutcomes\(\(m\) => \{ const n = \{ \.\.\.m \}; delete n\[it\.id\]; return n; \}\)/);
  assert.match(lightbox, /setCleanDetail\(\(m\) => \{ const n = \{ \.\.\.m \}; delete n\[it\.id\]; return n; \}\)/);
});

test('r triggers restore, mirroring the c/d/x shortcuts', () => {
  assert.match(lightbox, /k === 'r'[\s\S]{0,50}doRestore\(\)/);
});

test('workspace wires onRestore and the hook exposes restoreWatermarkImage', () => {
  assert.match(workspace, /onRestore=\{\(id\) => ds\.restoreWatermarkImage\(id\)\}/);
  assert.match(hook, /const restoreWatermarkImage = useCallback/);
  assert.match(hook, /image\/\$\{imageId\}\/watermark-restore/);
  // Cache-busts the touched thumbnail so the restored original actually shows.
  assert.match(hook, /if \(d\.ok\) \{\s*setNonces/);
});

test('Keep is offered after Clean or a repair in this session', () => {
  assert.match(lightbox, /const canKeep = outcome === 'cleaned' \|\| repairedIds\.has\(item\?\.id\)/);
  assert.match(lightbox, /\{canKeep && \(\s*<button type="button" onClick=\{doKeep\} disabled=\{actionBlocked\}/);
  assert.match(lightbox, /Keep <kbd [^>]*>k<\/kbd>/);
});

test('k invokes Keep behind the review shortcut guards', () => {
  assert.match(lightbox, /if \(isInteractiveShortcutTarget\(e\.target\)\) return;[\s\S]*?if \(repairOpen\) return;[\s\S]*?k === 'k' && canKeep\) \{ e\.preventDefault\(\); doKeep\(\); \}/);
  assert.match(lightbox, /· <kbd>k<\/kbd> keep/);
});

test('Keep dismisses the flag before advancing and preserves a cleaned outcome', () => {
  assert.match(lightbox, /run\('keep', async \(it\) => \{\s*const d = await onDismiss\(it\.id\);\s*if \(!d\?\.ok\) return \{ note: \{ tone: 'err'/);
  assert.match(lightbox, /return \{ key: outcome === 'cleaned' \? undefined : 'kept', advanceAfter: true \}/);
  assert.match(lightbox, /if \(advanceAfter \|\| \(key && AUTO_ADVANCE\.has\(key\)\)\) advance\(\)/);
  assert.match(lightbox, /AUTO_ADVANCE = new Set\(\['dismissed', 'rejected'\]\)/);
  assert.match(lightbox, /kept: \{ [^\n]*text: 'Kept', [^\n]*terminal: true/);
  assert.match(lightbox, /RECAP_ORDER = \[[^\n]*'kept'/);
  assert.match(lightbox, /RECAP_WORD = \{[^\n]*kept: 'kept'/);
});

test('Curation opens the shared flagged queue at the selected thumbnail', () => {
  assert.match(workspace, /const flaggedImages = images\.filter\(\(i\) => i\.watermark_state === 'detected'\)/);
  const curation = workspace.slice(workspace.indexOf('id="ds-curation-watermarks"'));
  assert.match(curation, /id="ds-curation-review-flagged"[^>]*?onClick=\{\(\) => setReviewQueue\(\{ images: flaggedImages \}\)/);
  assert.match(curation, /\{flaggedImages\.length > 0 && \(\s*<div id="ds-curation-flagged-strip"[^>]*overflow-x-auto[^>]*>\s*\{flaggedImages\.map/);
  assert.match(curation, /setReviewQueue\(\{ images: flaggedImages, initialImageId: img\.id \}\)/);
  assert.match(curation, /<img src=\{datasetThumbUrl\([^\n]*, 256\)\}\s*alt="Flagged image" loading="lazy"/);
  assert.match(workspace, /queue=\{reviewQueue\.images\}\s*initialImageId=\{reviewQueue\.initialImageId\}/);
  assert.match(lightbox, /useState\(\(\) => initialImageId == null\s*\? 0 : Math\.max\(0, queue\.findIndex\(\(image\) => image\.id === initialImageId\)\)\)/);
});

// --- crop-vs-inpaint choice (user controls the removal method) --------------

test('lightbox offers a per-image crop/inpaint choice only when a safe crop exists', () => {
  // canCrop is gated on a border crop being available AND no manual zones.
  assert.match(lightbox, /const canCrop = Boolean\(item\) && !manual && item\.watermark_route === 'crop'/);
  // The choice defaults to the persisted preference and resolves to useCrop.
  assert.match(lightbox, /caps\?\.watermark_allow_crop !== false/);
  assert.match(lightbox, /const useCrop = canCrop &&/);
  // The Method group only renders when a crop is actually on the table.
  assert.match(lightbox, /\{canCrop && !\(oc && oc\.terminal\) && \(/);
  assert.match(lightbox, /aria-label="Removal method"/);
  assert.match(lightbox, /✂ Crop/);
  assert.match(lightbox, /<Brush [^>]*\/>Inpaint/);
});

test('the chosen method flows into the planned route and the clean call', () => {
  // effectiveRoute folds the choice in (crop, or the crop-disabled fallback).
  assert.match(lightbox, /useCrop \? 'crop' : \(canCrop \? item\.watermark_route_nocrop : item\.watermark_route\)/);
  // Clean forwards allow_crop only when a crop is on the table.
  assert.match(lightbox, /const allowCropArg = canCrop \? useCrop : undefined/);
  assert.match(lightbox, /await onClean\(it\.id, method, allowCropArg\)/);
  // The engine toggle is greyed while Crop is chosen (a crop needs no engine).
  assert.match(lightbox, /disabled=\{working \|\| useCrop\}/);
});

test('workspace + hook thread allow_crop through clean, and the batch bar toggles the preference', () => {
  // Per-image override reaches the hook.
  assert.match(workspace, /onClean=\{\(id, method, allowCrop\) => ds\.cleanWatermarkImages\(\[id\], method, allowCrop\)\}/);
  assert.match(hook, /const cleanWatermarkImages = useCallback\(async \(ids, method, allowCrop\)/);
  assert.match(hook, /typeof allowCrop === 'boolean' \? \{ allow_crop: allowCrop \}/);
  // The batch bar exposes + persists the same "Allow auto-crop" preference.
  assert.match(workspace, /const allowAutoCrop = caps\.watermark_allow_crop !== false/);
  assert.match(workspace, /config: \{ watermark: \{ allow_crop: Boolean\(value\) \} \}/);
  assert.match(workspace, /aria-checked=\{allowAutoCrop\}/);
});
test('Bank review restores only the displayed cleaned image through undo', () => {
  assert.match(bankLightbox, /const canRestore = img\?\.watermark_state === 'cleaned'/);
  assert.match(bankLightbox, /watermark\/undo`, \{ image_ids: \[id\] \}/);
  assert.match(bankLightbox, /canRestore && e\.key\.toLowerCase\(\) === 'r'\) \{\s*e\.preventDefault\(\)\s*restoreOriginal\(\)/);
  assert.match(bankLightbox, /↩ Restore original/);
  assert.match(bankLightbox, /const restoreBlock = img\?\.watermark_clean_in_place \? sourceWriteBlock : null/);
  assert.match(bankLightbox, /if \(restoreBlock\) \{\s*setError\(restoreBlock\)\s*return/);
  assert.match(bankLightbox, /onClick=\{restoreOriginal\} disabled=\{controlsBusy \|\| !!restoreBlock\}/);
});
