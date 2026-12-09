/* 📐 The markers the responsive probe measures the Bank by.
 *
 * `scripts/responsiveProbe.mjs` renders the Bank workspace at real viewport
 * sizes and measures what came out. It finds the surfaces by attribute, never
 * by class — which leaves one hole: delete the attributes and it measures
 * nothing and says the page is fine. These assertions run in `node --test`, on
 * every commit, and keep the probe pointed at the right elements.
 *
 * ⚠️ Source text cannot tell you the layout is good; only the probe can. This
 * file guarantees that the thing which CAN tell you still has its markers.
 *
 * First measured 2026-08-23 on a throwaway instance: 412 violations on the
 * first run (a 1 550-px passes panel opening itself on a 360-px phone, 384
 * controls under 40 px, a header taking 38 % of the fold at rest), 0 after. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const workspace = read('./BankWorkspace.jsx');
const rail = read('./BankFilterRail.jsx');
const lightbox = read('./BankReviewLightbox.jsx');
const dupCompare = read('./DupCompareLightbox.jsx');
const passes = read('./BankPassesPanel.jsx');
const watermarks = read('./BankWatermarkPanel.jsx');
const page = read('../../pages/BankPage.jsx');
const probe = read('../../../scripts/responsiveProbe.mjs');

test('the Bank header and its sheets are marked for the responsive probe', () => {
  assert.match(workspace, /<header data-probe-chrome="header"/);
  for (const sheet of ['auto-reject', 'curate-diverse', 'curate-balanced', 'curate-text']) {
    // A sheet sits over the grid behind a click-to-close backdrop: a layer (not
    // budgeted, paired with nothing) that is still a panel of rows (fill).
    assert.ok(workspace.includes(`data-probe-chrome="${sheet}" data-probe-panel="${sheet}" data-probe-layer`),
      `the ${sheet} sheet lost its chrome/panel/layer markers`);
  }
});

test('the passes panel is a READING surface: asked for, one tap away, used against nothing', () => {
  const tag = workspace.match(/<div id="bank-passes-panel"[^>]*>/)?.[0];
  assert.ok(tag, 'the passes surface is missing');
  for (const marker of ['data-probe-chrome="passes"', 'data-probe-panel="passes"', 'data-probe-reading']) {
    assert.ok(tag.includes(marker), `passes lost ${marker}`);
  }
  // …and below lg it folds everything that is not a pass button: measured at
  // 360 px, the unfolded panel was ~1 500 px tall.
  assert.match(passes, /function Fold\(\{ compact, title, children \}\)/);
  assert.match(passes, /<Fold compact=\{compact\} title="Semantic engine">/);
  assert.doesNotMatch(passes, /<Fold compact=\{compact\} title="Edits"/);
  assert.match(read('BankEditPanel.jsx'), /onClick=\{\(\) => setOpen\(\(v\) => !v\)\} aria-expanded=\{open\}/);
  assert.doesNotMatch(passes, /<Fold compact=\{compact\} title="Watermarks"/);
  assert.match(passes, /<BankWatermarkPanel\b/);
  assert.match(watermarks, /const \[open, setOpen\] = useState\(false\)/);
  assert.match(watermarks, /onClick=\{\(\) => setOpen\(\(v\) => !v\)\} aria-expanded=\{open\}/);
  assert.match(watermarks, /\{open && \(\s*<div[^>]*>[\s\S]*?<LevelCard/);
  assert.match(passes, /<BankOverview payload=\{payload\} compact=\{compact\} \/>/);
  assert.match(workspace, /compact=\{!railIsColumnNow\}/);
});

test('statistics cannot open the passes panel at any viewport width', () => {
  assert.match(workspace, /const \[passesOpen, setPassesOpen\] = useState\(false\)/);
  assert.match(workspace, /setPassesOpen\(\(v\) => !v\)/);
  assert.doesNotMatch(workspace, /passesPanelStartsOpen|passesShouldOpen|setPassesOpen\(true\)/);
});

test('the rail is a layer when it is a drawer, and a panel always', () => {
  assert.match(rail, /data-probe-chrome=\{isDrawer \? 'rail' : undefined\} data-probe-layer=\{isDrawer \? '' : undefined\}/);
  assert.match(rail, /data-probe-panel="rail"/);
});

test('the review lightbox is a layer', () => {
  assert.match(lightbox, /data-probe-chrome="review" data-probe-layer/);
});

test('the duplicate comparison is a layer too', () => {
  assert.match(dupCompare, /data-probe-chrome="dup-compare" data-probe-layer/);
});

test('the bank list names its opener, so the probe can prime the workspace', () => {
  /* DIVERGENCE 5 — widened, not re-pointed. Upstream's opener is a bare <button>
     in the card, so its label interpolates the map variable `b`. This fork puts
     the same label on the card's Open button (the title now starts a rename).
     Pinning either literal would fail on the other tree while proving nothing
     extra — what the probe needs is that SOME opener in this file carries the
     label its `prime` selector matches on. Drop the alternation if the fork
     ever adopts upstream's bare button. */
  assert.match(page, /aria-label=\{`Open the bank \$\{(b|bank)\.name\}`\}/);
  assert.match(probe, /'#\/bank': \{/);
  // `:visible` is not decoration: the library renders its rows twice (compact
  // list + card grid, one hidden per breakpoint) and the HIDDEN twin comes
  // first in the DOM. Without it the prime waits on an element that will never
  // appear, reports "absent", and every state of the page is skipped — a run
  // that measures nothing while printing no violations.
  assert.match(probe, /prime: \['\[aria-label\^="Open the bank"\]:visible'\]/);
});

test('an anchor that exists but cannot be clicked STOPS the run — it never skips', () => {
  /* The `:visible` above is the fix; this is the guard that makes the same
     mistake impossible to repeat quietly. "absent" used to answer two opposite
     questions with one word: an instance with nothing to open (benign, and the
     coverage line says so) and an anchor sitting right there that the probe
     could not reach (the run is void — it measures the LIST while claiming the
     workspace). Only the second is a failure, and it exits 2, the code this
     script reserves for "did not run".
     Proved on fixtures, 2026-08-29: a page whose anchor is display:none exits
     2 with the cause named; a page with no anchor at all still exits 0. */
  assert.match(probe, /const exists = await page\.locator\(selector\.replace\(\/:visible\\b\/g, ''\)\)\.count\(\);/);
  assert.match(probe, /\} else if \(exists\) \{[^]{0,400}unreachable = \{/);
  assert.match(probe, /but none can be clicked/);
  // The teardown ordering is load-bearing: exiting inside the loop would leave
  // a headless browser alive on every void run.
  assert.match(probe, /await browser\.close\(\);\s*\n\s*\}[^]{0,240}if \(unreachable\) cannotRun\(/);
});

test('the header keeps portrait actions visible and short windows compact', () => {
  // the source-path row is a desktop gesture; the counters fold into ⚙ Passes
  // below sm; portrait actions use three columns and can grow with labels;
  // desktop and a phone held sideways keep the scrolling row.
  assert.match(workspace, /className="hidden min-w-0 grow items-center gap-2 sm:flex \[@media\(max-height:500px\)\]:!hidden"/);
  assert.match(workspace, /className="hidden min-w-0 sm:block xl:hidden \[@media\(max-height:500px\)\]:!hidden"/);
  assert.match(workspace, /data-probe-reading>\s*\{\(\s*<div className="mb-2 sm:hidden">\s*<BankStatsStrip/);
  const strip = read('./BankStatsStrip.jsx');
  assert.match(strip, /flex h-10 min-w-0 shrink-0.*overflow-x-auto overflow-y-hidden whitespace-nowrap/);
  // Three: its own row below xl, the action row's gap from xl, the passes panel on a phone.
  assert.equal((workspace.match(/<BankStatsStrip/g) || []).length, 3);
  assert.match(workspace, /className="hidden min-w-0 flex-1 px-2 xl:block \[@media\(max-height:500px\)\]:!hidden"/);
  assert.match(workspace, /grid min-w-0 grid-cols-3 items-stretch gap-2 \[&>button\]/);
  const actions = workspace.slice(workspace.indexOf('{/* The decisive actions.'), workspace.indexOf('</header>'));
  assert.match(actions, /\[&>button\]:h-auto/);
  assert.match(actions, /\[&>button\]:whitespace-normal/);
  assert.match(actions, /lg:overflow-x-auto lg:overflow-y-hidden/);
  assert.match(actions, /\[@media\(max-height:500px\)\]:overflow-x-auto/);
  assert.match(actions, /col-span-3[^\"]*sm:col-span-1 lg:col-auto/);
  assert.equal((actions.match(/<Button type="button" size="md" noShrink/g) || []).length, 6);
  assert.match(actions, /\[@media\(max-height:500px\)\]:flex \[@media\(max-height:500px\)\]:h-12/);
  assert.match(workspace, /<header data-probe-chrome="header"\s+className="[^"]*\[@media\(max-height:500px\)\]:space-y-1/);
});

test('result and selection counts sit outside the six-action grid', () => {
  const grid = workspace.indexOf('grid w-full grid-cols-3 items-stretch gap-1.5 xl:grid-cols-6');
  assert.ok(grid > 0);
  const readout = workspace.slice(workspace.lastIndexOf('<p ', grid), grid);
  assert.match(readout, /shown/);
  assert.match(readout, /className="whitespace-nowrap text-content-subtle">of /);
  assert.match(readout, /selected\.size\.toLocaleString\(\)\} selected/);
  assert.doesNotMatch(workspace, /<span className=\{.*TOOLBAR_CELL/);
  assert.equal((workspace.match(/className=\{\x60\$\{TOOLBAR_CELL\}/g) || []).length, 6);
});

test('the probe knows what a layer is, and charges it to no budget', () => {
  // the budget exemption names both kinds of not-in-your-way surface...
  assert.match(probe, /el\.hasAttribute\('data-probe-reading'\) \? 'reading'/);
  assert.match(probe, /: el\.hasAttribute\('data-probe-layer'\) \? 'layer' : null/);
  // ...and the overlap check pairs a layer with nothing
  assert.match(probe, /chrome\[i\]\.el\.hasAttribute\('data-probe-layer'\)/);
  // only VISIBLE chrome counts: a marker inside a closed <details> keeps a box
  assert.match(probe, /checkVisibility/);
});

test('the ✨ improve window is a state the probe actually opens', () => {
  /* It is the densest dialog on this page — the whole Klein panel (instruction
     editor, model, LoRA preset with its strengths, output size) stacked over a
     phone screen — and it had no probe state at all while the bank only NAMED
     those settings. The two openers are a user's own path: the ✂ Edits section,
     then the button that launches the pass. */
  // THREE clicks, and the first one is the one that is easy to forget: ✂ Edits
  // lives INSIDE the passes panel, so a state that starts at #bank-edits opens
  // nothing and skips in silence.
  assert.match(probe, /name: 'improve', open: \['\[aria-controls="bank-passes-panel"\]',/);
  assert.match(probe, /'#bank-edits button:visible',/);
  assert.match(probe, /'button:visible:has-text\("Upscale & improve"\)'\]/);
  // ...and both openers still exist on the page, or the state silently skips.
  const editPanel = read('BankEditPanel.jsx');
  assert.match(editPanel, /id="bank-edits"/);
  assert.match(editPanel, /✨ Upscale &amp; improve/);
});
