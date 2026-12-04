import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  BANK_TILE_GRID_DESKTOP, BANK_TILE_GRID_PWA, DEFAULT_TILE_SIZE,
  RAIL_FOLDED_GROUPS, RAIL_PRIMARY_GROUPS,
  RAIL_SIDE_BY_SIDE_PX, RAIL_STORAGE_KEY, TILE_SIZE_STORAGE_KEY,
  bankPaneHeight, bankTileGridClass, foldedCount, loadRailOpen, loadTileSize,
  normalizeTileSize, passesButtonLabel,
  railDefaultOpen, railGroups, railIsColumn, saveRailOpen, saveTileSize,
} from './bankLayout.js'

/** A localStorage stand-in. `failing` reproduces the private-mode browser, which
 *  throws on ACCESS — the case that made gridSort.js inject its store too. */
function fakeStore(initial = {}, { failing = false } = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem(k) { if (failing) throw new Error('denied'); return data.has(k) ? data.get(k) : null },
    setItem(k, v) { if (failing) throw new Error('denied'); data.set(k, String(v)) },
    removeItem(k) { if (failing) throw new Error('denied'); data.delete(k) },
    get size() { return data.size },
  }
}

test('desktop panes leave room for shell padding instead of creating page overflow', () => {
  const height = bankPaneHeight({ viewportHeight: 900, paneTop: 300, scrollY: 0, bottomSpace: 24 });
  assert.equal(300 + height + 24, 900);
  assert.equal(bankPaneHeight({ viewportHeight: 900, paneTop: 288, scrollY: 12, bottomSpace: 24 }), height);
});

test('the decision bar fits below panes without adding a second page scroll', () => {
  const height = bankPaneHeight({ viewportHeight: 900, paneTop: 300, scrollY: 0, bottomSpace: 144 });
  assert.equal(300 + height + 144, 900);
});

test('a tall tools section retains a usable pane and permits necessary page scrolling', () => {
  assert.equal(bankPaneHeight({ viewportHeight: 600, paneTop: 560, scrollY: 0, bottomSpace: 24 }), 160);
});

test('the rail sits beside the grid only once the grid still has room', () => {
  assert.equal(railIsColumn(1440), true)
  assert.equal(railIsColumn(RAIL_SIDE_BY_SIDE_PX), true)
})

/* The threshold is about the GRID, not about the rail. A 17rem rail fits from
   ~640 px, which is why it first sat there — but it left the grid ~350 px, two
   thumbnails wide, and the screen stopped being a triage screen. The rail is a
   drawer until the grid keeps a workable width. */
test('a 20rem rail never leaves the grid narrower than a usable strip', () => {
  const RAIL_PX = 20 * 16
  assert.ok(RAIL_SIDE_BY_SIDE_PX - RAIL_PX >= 700,
    `at ${RAIL_SIDE_BY_SIDE_PX}px the grid would get ${RAIL_SIDE_BY_SIDE_PX - RAIL_PX}px`)
  assert.equal(railIsColumn(800), false, '800px still belongs to the drawer')
})

test('at 400 px the rail is a drawer, not a column — it folds instead of overflowing', () => {
  // The whole point of the 400 px requirement: a 15-rem rail beside a grid at
  // this width leaves neither usable.
  assert.equal(railIsColumn(400), false)
  assert.equal(railDefaultOpen(400), false)
})

test('an unknown width answers "beside", never "hidden"', () => {
  // Guessing "drawer" on a real desktop would hide the filters behind a click
  // nobody was told about. The desktop layout is the safe degradation.
  for (const w of [undefined, null, NaN, 'wide']) {
    assert.equal(railIsColumn(w), true, `width ${String(w)}`)
    assert.equal(railDefaultOpen(w), true, `width ${String(w)}`)
  }
})

test('the rail opens by default on a desktop', () => {
  assert.equal(railDefaultOpen(1440), true)
})

test('a remembered drawer state wins over the width default', () => {
  assert.equal(loadRailOpen(400, fakeStore({ [RAIL_STORAGE_KEY]: 'closed' })), false)
  assert.equal(loadRailOpen(400, fakeStore({ [RAIL_STORAGE_KEY]: 'open' })), true)
})

test('a column rail ignores a stored "closed": a desktop has no button to reopen it', () => {
  assert.equal(loadRailOpen(1440, fakeStore({ [RAIL_STORAGE_KEY]: 'closed' })), true)
})

test('a corrupt preference degrades to the width default, never to "no filters"', () => {
  // A stored value from a future build, a truncated write, anything: the user
  // must not end up on a screen with no way to reach the filters.
  for (const raw of ['', 'yes', '1', 'OPEN', '{}']) {
    assert.equal(loadRailOpen(1440, fakeStore({ [RAIL_STORAGE_KEY]: raw })), true, raw)
    assert.equal(loadRailOpen(400, fakeStore({ [RAIL_STORAGE_KEY]: raw })), false, raw)
  }
})

test('a storage that throws on access still yields a usable rail', () => {
  assert.equal(loadRailOpen(1440, fakeStore({}, { failing: true })), true)
  assert.equal(loadRailOpen(400, fakeStore({}, { failing: true })), false)
  // …and saving must not throw either: a full quota must not break a toggle.
  assert.equal(saveRailOpen(true, fakeStore({}, { failing: true })), true)
})

test('saving then loading round-trips both states', () => {
  const store = fakeStore()
  saveRailOpen(false, store)
  assert.equal(loadRailOpen(400, store), false)
  saveRailOpen(true, store)
  assert.equal(loadRailOpen(400, store), true)
})

test('the everyday facets stay visible and the measured axes fold below', () => {
  const { primary, folded } = railGroups()
  assert.deepEqual(primary, ['status', 'quality', 'groups'])
  assert.deepEqual(folded, ['score', 'framing', 'medium', 'angle', 'resolution', 'origin'])
})

test('a group whose pass produced nothing is omitted, never rendered empty', () => {
  // An empty "🎨 Medium" heading reads as a broken pass rather than an unrun one.
  const { primary, folded } = railGroups({ medium: false, origin: false, quality: false })
  assert.deepEqual(primary, ['status', 'groups'])
  assert.deepEqual(folded, ['score', 'framing', 'angle', 'resolution'])
})

test('the folded count is what the disclosure prints, and it follows availability', () => {
  assert.equal(foldedCount(), RAIL_FOLDED_GROUPS.length)
  assert.equal(foldedCount({ score: false, angle: false }), RAIL_FOLDED_GROUPS.length - 2)
})

test('no facet is claimed by both halves of the rail', () => {
  const overlap = RAIL_PRIMARY_GROUPS.filter((g) => RAIL_FOLDED_GROUPS.includes(g))
  assert.deepEqual(overlap, [])
})

test('the passes button says the bank is busy, because the panel can be closed over a run', () => {
  assert.equal(passesButtonLabel(false), '⚙ Passes')
  assert.equal(passesButtonLabel(true), '⚙ Passes (running)')
})

/* ── The drawer is painted, not tinted ──────────────────────────────────────
   Same trap the Canvas already fell into (canvasChromeLayering.test.js):
   `bg-surface` and `bg-surface-overlay` read as synonyms and are not. The
   first is a 4 %-alpha white tint for lifting a card off the OPAQUE page
   background; the second is the near-opaque panel token for anything that
   FLOATS over content. Painted with the tint, the drawer is a sheet of glass —
   the grid and the header are legible straight through the open filters.
   A source test, because `node --test` cannot parse JSX and the symptom reads
   as a z-index bug nobody can locate. */
test('the filter drawer floats on an OPAQUE panel, never on the card tint', () => {
  const HERE = dirname(fileURLToPath(import.meta.url))
  const src = readFileSync(join(HERE, 'BankFilterRail.jsx'), 'utf8')
  // The drawer branch of the rail's root <aside>: the line that carries the
  // `fixed` positioning is the one that floats over the grid.
  const drawer = src.split('\n').find((l) => /\bfixed\b/.test(l) && /inset-y-0/.test(l))
  assert.ok(drawer, 'the drawer branch must keep its fixed inset-y-0 handle')
  assert.match(drawer, /\bbg-surface-overlay\b/, 'the drawer floats on a transparent panel')
  // …and never the bare tint, nor the opaque token thinned back into glass.
  assert.doesNotMatch(drawer, /\bbg-surface\b(?!-)/)
  assert.doesNotMatch(drawer, /bg-surface-overlay\/\d/)
})

test('the bank tile size defaults to Small', () => {
  assert.equal(DEFAULT_TILE_SIZE, 'S')
  assert.equal(normalizeTileSize(null), 'S')
  assert.equal(normalizeTileSize(''), 'S')
  assert.equal(normalizeTileSize('XL'), 'S')
  assert.equal(normalizeTileSize('M'), 'M')
  assert.equal(normalizeTileSize('L'), 'L')
  assert.equal(loadTileSize(fakeStore()), 'S')
})

test('a remembered bank tile size round-trips, and junk falls back to Small', () => {
  const store = fakeStore()
  assert.equal(saveTileSize('L', store), 'L')
  assert.equal(loadTileSize(store), 'L')
  assert.equal(store.getItem(TILE_SIZE_STORAGE_KEY), 'L')
  assert.equal(loadTileSize(fakeStore({ [TILE_SIZE_STORAGE_KEY]: 'nope' })), 'S')
  assert.equal(loadTileSize(fakeStore({}, { failing: true })), 'S')
  assert.equal(saveTileSize('M', fakeStore({}, { failing: true })), 'M')
})

test('the compact PWA grid uses 5, 4 and 3 columns', () => {
  assert.equal(BANK_TILE_GRID_PWA.S, 'grid-cols-5')
  assert.equal(BANK_TILE_GRID_PWA.M, 'grid-cols-4')
  assert.equal(BANK_TILE_GRID_PWA.L, 'grid-cols-3')
  assert.equal(bankTileGridClass('S', true), 'grid-cols-5')
  assert.equal(bankTileGridClass('M', true), 'grid-cols-4')
  assert.equal(bankTileGridClass('L', true), 'grid-cols-3')
  assert.equal(bankTileGridClass(null, true), 'grid-cols-5')
})

test('the desktop grid keeps Small and Medium and steps down for Large', () => {
  assert.equal(BANK_TILE_GRID_DESKTOP.S, 'grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 2xl:grid-cols-10')
  assert.equal(BANK_TILE_GRID_DESKTOP.M, 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8')
  assert.equal(BANK_TILE_GRID_DESKTOP.L, 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6')
  assert.equal(bankTileGridClass('S', false), BANK_TILE_GRID_DESKTOP.S)
  assert.equal(bankTileGridClass('M', false), BANK_TILE_GRID_DESKTOP.M)
  assert.equal(bankTileGridClass('L', false), BANK_TILE_GRID_DESKTOP.L)
})
