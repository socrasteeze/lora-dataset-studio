/**
 * The Bank workspace's LAYOUT state — the "structure B" half of the redesign:
 * a top bar, a filter rail beside the grid it filters, and the analysis passes
 * in a panel opened on demand.
 *
 * Why this is a .js and not part of the component: the rail's folding rules and
 * the facet-group model are the only genuinely NEW logic the redesign adds, and
 * `node --test` cannot parse JSX. Logic that lives in the .jsx is logic that
 * cannot be tested, so it lives here and the component stays a renderer.
 *
 * The problem the structure solves: the workspace used to be four zones stacked
 * vertically, so adjusting a filter meant scrolling up, clicking, and scrolling
 * back down to see what changed. On a bank of 20 000+ images that round trip is
 * the cost — not the click count.
 */

/* ── The rail ───────────────────────────────────────────────────────────────
   It FOLDS rather than overflows. At 400 px a 15-rem rail beside a grid leaves
   neither of them usable, so below the breakpoint the rail is a drawer the top
   bar opens; from `lg` up it is a column and the toggle only decides whether
   the grid gets that width back. */

/** Below this the rail cannot share the row with the grid — matches Tailwind's
 *  `sm`, which every other responsive decision on this screen already uses. */
export const RAIL_SIDE_BY_SIDE_PX = 1024;

/** Fit normal page padding and the decision bar below the desktop panes.
 * Use document coordinates so a page scroll cannot grow the panes again.
 * Tall tool panels still leave a useful scroll area instead of hiding it. */
export function bankPaneHeight({ viewportHeight, paneTop, scrollY, bottomSpace }) {
  return Math.max(160, Math.floor(viewportHeight - paneTop - scrollY - bottomSpace));
}

/** Does the rail sit BESIDE the grid at this width, or over it as a drawer?
 *  A missing/absurd width answers "beside": the desktop layout is the one that
 *  degrades gracefully if it turns out to be wrong, whereas guessing "drawer"
 *  on a real desktop hides the filters behind a click nobody was told about. */
export function railIsColumn(width) {
  return !(typeof width === 'number' && Number.isFinite(width))
    || width >= RAIL_SIDE_BY_SIDE_PX;
}

/** Where the rail starts on a fresh visit. Open on a desktop — the filters are
 *  the point of the screen and hiding them by default would only teach people
 *  the old scroll habit somewhere new. Closed on a phone, where showing it
 *  means showing nothing else. */
export function railDefaultOpen(width) {
  return railIsColumn(width);
}

/* The rail's open/closed state is a SCREEN PREFERENCE, per the design note: it
   belongs with view state, never with the settings that describe what a dataset
   produces. Unlike the sort order it is NOT stored per bank — the sort that
   suits a 9 000-image dump genuinely differs from the one that suits a
   shortlist, but "do I want the filters showing" is about this screen and this
   monitor, and re-answering it per bank would be the friction, not the fix. */
export const RAIL_STORAGE_KEY = 'lds.bank.rail';

/** localStorage, or nothing at all: this module is imported by node tests, and
 *  a private-mode browser throws on ACCESS, not only on read. Injectable so the
 *  behaviour is testable without a DOM. */
function defaultStore() {
  try {
    return globalThis.localStorage || null;
  } catch { return null; }
}

/** The remembered rail state, or the width-appropriate default. Anything
 *  unreadable or unrecognised degrades to the default rather than to a guess:
 *  a corrupt preference must never be able to leave the screen with no way to
 *  reach the filters. */
export function loadRailOpen(width, store = defaultStore()) {
  // A column rail has no button to reopen it, so a stored "closed" never applies there.
  if (railIsColumn(width)) return true;
  try {
    const raw = store?.getItem(RAIL_STORAGE_KEY);
    if (raw === 'open') return true;
    if (raw === 'closed') return false;
  } catch { /* fall through to the default */ }
  return railDefaultOpen(width);
}

/** Remember the rail state. Storage failures are swallowed — a full quota must
 *  not break a toggle that otherwise worked. */
export function saveRailOpen(open, store = defaultStore()) {
  try {
    store?.setItem(RAIL_STORAGE_KEY, open ? 'open' : 'closed');
  } catch { /* private mode / quota — the session still has the right state */ }
  return !!open;
}

/* ── Thumbnail shape ────────────────────────────────────────────────────────
   Every shape supports Fit (letterbox) and Crop (center crop).
   Both are screen preferences. The shape `id` is persisted: never rename one. */
export const TILE_SHAPES = [
  { id: '3:4', frame: 'aspect-[3/4]' },
  { id: '4:3', frame: 'aspect-[4/3]' },
  { id: '1:1', frame: 'aspect-square' },
];
export const TILE_SHAPE_STORAGE_KEY = 'lds.bank.tileShape';

export function tileShapeFrame(id) {
  return (TILE_SHAPES.find((s) => s.id === id) || TILE_SHAPES[0]).frame;
}

export function loadTileShape(store = defaultStore()) {
  try {
    const raw = store?.getItem(TILE_SHAPE_STORAGE_KEY);
    if (TILE_SHAPES.some((s) => s.id === raw)) return raw;
  } catch { /* fall through to the default */ }
  return TILE_SHAPES[0].id;
}

export function saveTileShape(id, store = defaultStore()) {
  try {
    store?.setItem(TILE_SHAPE_STORAGE_KEY, id);
  } catch { /* private mode / quota — the session still has the right state */ }
  return id;
}

export const TILE_FIT_STORAGE_KEY = 'lds.bank.tileFit';

function normalizeTileFit(fit) {
  return fit === 'crop' ? 'crop' : 'fit';
}

export function loadTileFit(store = defaultStore()) {
  try {
    return normalizeTileFit(store?.getItem(TILE_FIT_STORAGE_KEY));
  } catch { return 'fit'; }
}

export function saveTileFit(value, store = defaultStore()) {
  const fit = normalizeTileFit(value);
  try { store?.setItem(TILE_FIT_STORAGE_KEY, fit); } catch { /* private mode / quota */ }
  return fit;
}

export function clickTileShape({ currentShape, currentFit, clickedId }) {
  const fit = normalizeTileFit(currentFit);
  if (clickedId !== currentShape) return { shape: clickedId, fit };
  return { shape: currentShape, fit: fit === 'crop' ? 'fit' : 'crop' };
}

export function tileFitClass(fit) {
  return normalizeTileFit(fit) === 'crop' ? 'object-cover' : 'object-contain';
}

export function tileShapeChipLabel(shapeId, currentShape, fit) {
  if (shapeId !== currentShape) return shapeId;
  return `${shapeId} ${normalizeTileFit(fit) === 'crop' ? 'Crop' : 'Fit'}`;
}

/* ── Thumbnail size ────────────────────────────────────────────────────────
   A screen preference like shape, not stored per bank. The default is Small.
   The storage key is versioned so a previous Medium starting size does not
   keep winning; a missing or unknown value starts on Small. */
export const TILE_SIZES = ['S', 'M', 'L']
export const TILE_SIZE_LABELS = { S: 'Small', M: 'Medium', L: 'Large' }
export const DEFAULT_TILE_SIZE = 'S'
export const TILE_SIZE_STORAGE_KEY = 'lds.bank.tileSize.v2'

/** Each desktop size has its own responsive column counts. */
export const BANK_TILE_GRID_DESKTOP = {
  S: 'grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 2xl:grid-cols-10',
  M: 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8',
  L: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6',
}

/** Compact / PWA layout uses a fixed column count: Small 5, Medium 4, Large 3. */
export const BANK_TILE_GRID_PWA = {
  S: 'grid-cols-5',
  M: 'grid-cols-4',
  L: 'grid-cols-3',
}

export function normalizeTileSize(raw) {
  return TILE_SIZES.includes(raw) ? raw : DEFAULT_TILE_SIZE
}

export function loadTileSize(store = defaultStore()) {
  try {
    return normalizeTileSize(store?.getItem(TILE_SIZE_STORAGE_KEY))
  } catch { return DEFAULT_TILE_SIZE }
}

export function saveTileSize(id, store = defaultStore()) {
  const size = normalizeTileSize(id)
  try { store?.setItem(TILE_SIZE_STORAGE_KEY, size) } catch { /* private mode / quota */ }
  return size
}

export function bankTileGridClass(tileSize, compact) {
  const size = normalizeTileSize(tileSize)
  return (compact ? BANK_TILE_GRID_PWA : BANK_TILE_GRID_DESKTOP)[size]
}

/* ── Remembered folds ───────────────────────────────────────────────────────
   Which Bank blocks the user left open or closed. Before this they reset on
   every visit, and the defaults put the first image below the fold at
   1440×900. Keys are stored identifiers — never rename one. */
export const FOLD_KEYS = {
  more: 'lds.bank.fold.more',        // rail ▸ More filters
  curate: 'lds.bank.fold.curate',    // ③ Curate block above the grid
};

/** A remembered boolean, or `fallback` when nothing (valid) is stored. */
export function loadFold(key, fallback, store = defaultStore()) {
  try {
    const raw = store?.getItem(key);
    if (raw === 'open') return true;
    if (raw === 'closed') return false;
  } catch { /* fall through */ }
  return fallback;
}

export function saveFold(key, open, store = defaultStore()) {
  try { store?.setItem(key, open ? 'open' : 'closed'); } catch { /* keep session state */ }
  return !!open;
}

/** The finished_at of the Launch-all report this bank's user dismissed, so a
 *  dismissed report stays dismissed until a NEW run replaces it. */
export function loadDismissedReport(bankId, store = defaultStore()) {
  try {
    const n = Number(store?.getItem(`lds.bank.${bankId}.reportDismissed`));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch { return null; }
}

export function saveDismissedReport(bankId, finishedAt, store = defaultStore()) {
  try { store?.setItem(`lds.bank.${bankId}.reportDismissed`, String(finishedAt)); } catch { /* ignore */ }
  return finishedAt;
}

/* ── The facet groups ───────────────────────────────────────────────────────
   All of triage lives in the rail. The split is by HOW OFTEN a facet is
   reached, not by which pass produced it: Status and Quality are the everyday
   gesture, the six measured axes below them are the occasional one. Folding the
   occasional ones is what keeps the whole rail on one screen without a scroll.

   `id`s are stored in localStorage (which sections a user left open), so they
   are covered by the repo's rule on stored identifiers: never rename one
   without an alias path. */

/** Always visible, in rail order. */
export const RAIL_PRIMARY_GROUPS = ['status', 'quality', 'groups'];

/** Folded below, in rail order. */
export const RAIL_FOLDED_GROUPS = [
  'score', 'framing', 'medium', 'angle', 'resolution', 'origin',
];


/**
 * Which rail groups render, given what the passes have actually produced.
 *
 * `availability` is a plain {id: boolean} — the component keeps computing those
 * booleans exactly as it did before (`availableScoreFlags.length > 0`,
 * `shownFramings.length > 0`, …), because those conditions are the existing,
 * already-correct answer to "has this pass produced anything". This function
 * only decides ORDER and FOLDING, so moving a facet into the rail cannot
 * change when it appears.
 *
 * A group whose data does not exist is omitted, never rendered empty: an empty
 * "🎨 Medium" heading reads as a broken pass rather than as one never run.
 */
export function railGroups(availability = {}) {
  const shown = (id) => availability[id] !== false;
  return {
    primary: RAIL_PRIMARY_GROUPS.filter(shown),
    folded: RAIL_FOLDED_GROUPS.filter(shown),
  };
}

/** How many measured axes are folded away right now — the number the "More
 *  filters" disclosure prints. A disclosure that does not say how much it
 *  hides is a disclosure nobody opens. */
export function foldedCount(availability = {}) {
  return railGroups(availability).folded.length;
}

/* ── The passes panel ───────────────────────────────────────────────────────
   ① Analyze became a panel opened on demand. All eight passes stay, with their
   existing dialogs untouched — the panel is a container, not a rewrite of what
   the buttons do. */

/**
 * The label of the ⚙ Passes button. It carries the state of the work rather
 * than just naming the panel: while a pass is running the button is the only
 * thing still visible once the panel is closed, and "⚙ Passes" alone would hide
 * the fact that the bank is busy behind a click.
 */
export function passesButtonLabel(live) {
  return live ? '⚙ Passes (running)' : '⚙ Passes';
}
