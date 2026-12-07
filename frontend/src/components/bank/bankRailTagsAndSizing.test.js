import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chipCounts } from './bankFacetCounts.js'
import { FRAMING_BUCKETS, ORIGIN_BUCKETS, RES_BUCKETS } from './bankFacets.js'
import { ANGLE_BUCKETS, MEDIUM_BUCKETS, shownBuckets } from './bankMedium.js'

const read = (f) => fs.readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')
const rail = read('BankFilterRail.jsx')
const workspace = read('BankWorkspace.jsx')
const atoms = read('BankAtoms.jsx')

/* The upstream Encre merge (f7543f826) moved every filter into the rail and
   dropped the 🔖 tag block without a sound: the server filter, the facet fetch
   and the workspace handlers all survived, wired to nothing. These pin both
   ends of the wire, so the next merge that drops one side fails here. */
test('the rail renders each tag facet as a multiselect menu', () => {
  assert.match(rail, /aria-label="Tag filters"/)
  assert.match(rail, /type="checkbox"/)
  assert.match(rail, /onToggle\(option\.name\)/)
  assert.match(rail, /tagGroups\.facets/)
  assert.match(rail, /other=\{tagGroups\.other\}/)
  assert.doesNotMatch(rail, /All other tags/)
  assert.doesNotMatch(rail, /long tail trimmed/)
})

test('the workspace hands the rail its tag state and handlers', () => {
  for (const prop of ['tagFiltersShown={tagFiltersShown}', 'tagGroups={grouped}',
    'toggleFacetTag={toggleFacetTag}', 'selectFacetTags={selectFacetTags}', 'wd14Tags={filter.wd14Tags}']) {
    assert.ok(workspace.includes(prop), `BankWorkspace passes ${prop}`)
  }
  assert.equal(workspace.includes('setFacetTag='), false)
  assert.equal(workspace.includes('tagTruncated='), false)
})

/* Uneven controls: a label allowed to wrap doubles its button's height beside
   one-line neighbours. Buttons in the rail keep one line and one height. */
test('status tiles and chips keep one line and a fixed desktop height', () => {
  assert.match(rail, /controlHeight\('md'\)\} flex min-w-0 items-center justify-between gap-2 whitespace-nowrap/)
  assert.match(atoms, /inline-flex min-h-10 lg:min-h-0 lg:h-7 items-center whitespace-nowrap rounded-full/)
})

test('facet headings sit above two equal columns without spanning the last chip', () => {
  const group = atoms.slice(atoms.indexOf('export function FilterGroup'), atoms.indexOf('export function PassButton'))
  assert.match(group, /<GroupLabel>\{label\}<\/GroupLabel>\s*<div className="grid grid-cols-2/)
  assert.doesNotMatch(group, /col-span|flex-wrap|:grow/)
})

test('both rail modes share one View row and one Shape row with equal segments', () => {
  const view = rail.slice(rail.indexOf('<GroupLabel>View'))
  assert.match(rail, /const SEGMENTS = 'grid min-w-0 grid-cols-3 /)
  assert.match(view, /<Select size="sm" value=\{filter\.sort\}/)
  assert.match(view, /aria-label="Tile size" className=\{SEGMENTS\}/)
  assert.match(view, /TILE_SIZES\.map[\s\S]*setTileSize\(s\)[\s\S]*TILE_SIZE_LABELS\[s\]/)
  assert.match(view, /<GroupLabel>Shape<\/GroupLabel>[\s\S]*aria-label="Thumbnail shape" className=\{SEGMENTS\}/)
  assert.match(view, /TILE_SHAPES\.map[\s\S]*active=\{tileShape === s\.id\} onClick=\{\(\) => onTileShapeClick\(s\.id\)\}/)
  assert.match(view, /tileShapeChipLabel\(s\.id, tileShape, tileFit\)/)
  assert.match(workspace, /clickTileShape\(\{ currentShape: tileShape, currentFit: tileFit, clickedId \}\)/)
  assert.match(workspace, /tileShape=\{tileShape\} tileFit=\{tileFit\} onTileShapeClick=\{onTileShapeClick\}/)
  assert.match(workspace, /<Tile\b[^>]*shape=\{tileShape\} fit=\{tileFit\}/)
  assert.doesNotMatch(view, /isDrawer|Medium Tiles|Small Tiles/)
})

test('each measured facet uses its displayed counts, including Origin', () => {
  for (const [shown, buckets, counts, key] of [
    ['ResBuckets', 'RES_BUCKETS', 'resBuckets', 'resBucket'],
    ['Framings', 'FRAMING_BUCKETS', 'framingCounts', 'framing'],
    ['Origins', 'ORIGIN_BUCKETS', 'originCounts', 'origin'],
    ['Mediums', 'MEDIUM_BUCKETS', 'mediumCounts', 'medium'],
    ['Angles', 'ANGLE_BUCKETS', 'angleCounts', 'angle'],
  ]) {
    assert.ok(workspace.includes(`const shown${shown} = shownBuckets(${buckets}, ${counts}, filter.${key})`))
    assert.ok(rail.includes(`shown${shown}.map`))
    assert.ok(rail.includes(`${counts}[b.id] ?? 0`))
    assert.ok(rail.includes(`active={filter.${key}.includes(b.id)}`))
    assert.ok(rail.includes(`toggleFacet('${key}', b.id)`))
  }
  assert.match(workspace, /SCORE_REJECT_FLAGS\.filter\(\(f\) => flags\[f\] > 0 \|\| selectedScoreFlags\.includes\(f\)\)/)
  assert.match(rail, /shownScoreFlags\.map/)
})

test('an empty inactive bucket stays hidden while an active zero stays visible', () => {
  const nonzero = { angles: { frontal: 3, profile: 10 }, origins: { ai: 2, camera: 10 } }
  const zeros = { angles: { frontal: 3, profile: 0 }, origins: { ai: 2, camera: 0 } }
  const { print } = chipCounts(nonzero, zeros)
  for (const [buckets, counts, matching, empty] of [
    [ANGLE_BUCKETS, print.angles, 'frontal', 'profile'],
    [ORIGIN_BUCKETS, print.origins, 'ai', 'camera'],
  ]) {
    assert.deepEqual(shownBuckets(buckets, counts, null).map((b) => b.id), [matching])
    assert.deepEqual(shownBuckets(buckets, counts, empty).map((b) => b.id), [matching, empty])
    assert.deepEqual(shownBuckets(buckets, {}, empty).map((b) => b.id), [empty])
    assert.deepEqual(shownBuckets(buckets, {}, [matching, empty]).map((b) => b.id), [matching, empty])
  }
})

test('measured labels are text only, and resolution uses hyphens', () => {
  for (const buckets of [ANGLE_BUCKETS, FRAMING_BUCKETS, MEDIUM_BUCKETS, ORIGIN_BUCKETS]) {
    for (const { label } of buckets) assert.match(label, /^[A-Za-z0-9 -]+$/)
  }
  assert.deepEqual(RES_BUCKETS.map((b) => b.label), ['< 0.25 MP', '0.25-1 MP', '1-2 MP', '2-4 MP', '4+ MP'])
  assert.match(rail, /<FilterGroup label="Angle">/)
  assert.match(rail, /Measure Missing Angles/)
  assert.doesNotMatch(rail, /mediumNote|angleState\.note/)
})

test('the workspace defaults the bank grid to Small tiles', () => {
  assert.match(workspace, /useState\(\(\) => loadTileSize\(\)\)/)
  assert.match(workspace, /bankTileGridClass\(tileSize, !railIsColumnNow\)/)
  assert.equal(workspace.includes("useState('M')"), false)
})
