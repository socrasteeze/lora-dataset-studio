import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { flagGroups, multiFacetParams, normalizeBankFacets, toggleBankFacet } from './bankFilterValues.js'

const read = (f) => fs.readFileSync(new URL(`./${f}`, import.meta.url), 'utf8')
const rail = read('BankFilterRail.jsx')
const workspace = read('BankWorkspace.jsx')

/* The upstream Encre merge (f7543f826) dropped the old filter panel's header
   and its ✕ Why row without a sound: bankFilterSummary.js, clearAllFilters and
   the reject-reason counts all survived in the workspace, wired to nothing.
   Each test pins both ends of one wire, so the next merge that drops either
   side fails here instead of in a user's hands. */

test('the rail heads itself with what is filtering, in words', () => {
  assert.match(rail, /\{filterSummary\.text\}/)
  assert.match(rail, /title=\{filterSummary\.title\}/)
  assert.ok(workspace.includes('filterSummary={filterSummary}'),
    'BankWorkspace passes filterSummary to the rail')
})

test('the rail offers one click back to the whole bank', () => {
  assert.match(rail, /onClick=\{clearAllFilters\}/)
  assert.match(rail, /✕ Clear All/)
  // One-line fixed height, like every other small button in the rail.
  assert.match(rail, /<Button size="sm" noShrink[^>]*>\s*✕ Clear All/)
  assert.ok(workspace.includes('clearAllFilters={clearAllFilters}'),
    'BankWorkspace passes clearAllFilters to the rail')
})

test('the closed drawer button still says how many filters are on', () => {
  assert.match(workspace, /☰ Filters\{filterSummary\.count > 0 && \(/)
  assert.match(workspace, /title=\{filterSummary\.count \? filterSummary\.title : undefined\}/)
})

test('the rail renders the Why reject-reason chips', () => {
  assert.match(rail, /label="Why"/)
  assert.match(rail, /\(filter\.status\.includes\('reject'\) \|\| filter\.reason\.length > 0\) && shownReasons\.length > 0/)
  assert.match(rail, /toggleFacet\('reason', b\.id\)/)
  assert.match(rail, /reasonHint\(b\.id, FLAG_HINT\)/)
  assert.match(rail, /reasonCounts\[b\.id\] \?\? 0/)
  for (const prop of ['shownReasons={shownReasons}', 'reasonCounts={reasonCounts}',
    'reasonHint={reasonHint}']) {
    assert.ok(workspace.includes(prop), `BankWorkspace passes ${prop}`)
  }
})

/* The same merge left three more leftovers that WERE superseded, and were
   removed rather than restored. Pin the replacements, so the reasoning that
   justified the removal cannot quietly stop being true. */
test('the superseded controls live on in their new homes', () => {
  // The pass-device picker moved into the passes panel.
  assert.match(read('BankPassesPanel.jsx'), /<DevicePicker value=\{passDevice\}[^>]*kind="bank-pass"/)
  // The ↩ Undo banner moved into the pinned decision bar.
  assert.match(read('BankDecisionBar.jsx'), /onClick=\{onUndo\}/)
  assert.ok(workspace.includes('undoOffer={undoBar}'), 'BankWorkspace hands the undo offer to the bar')
  // The folding filter panel became the rail's own open/close.
  assert.match(workspace, /aria-controls="bank-filter-rail"/)
})

test('old strings, comma lists and arrays load into the same chip state', () => {
  const filters = normalizeBankFacets({ status: 'keep', medium: 'photo, anime', reason: ['manual', 'duplicate'] })
  assert.deepEqual(filters.status, ['keep'])
  assert.deepEqual(filters.medium, ['photo', 'anime'])
  assert.deepEqual(filters.reason, ['manual', 'duplicate'])
  assert.deepEqual(filters.angle, [])
  assert.match(workspace, /normalizeBankFacets\(\{ \.\.\.filter, \.\.\.patch \}\)/)
})

test('chips add, remove and send one legacy value or a comma list on the same key', () => {
  const one = toggleBankFacet({}, 'resBucket', 'res_1_2')
  assert.equal(new URLSearchParams(multiFacetParams(one)).toString(), 'res_bucket=res_1_2')
  const two = toggleBankFacet(one, 'resBucket', 'res_gt_4')
  assert.deepEqual(two.resBucket, ['res_1_2', 'res_gt_4'])
  assert.equal(new URLSearchParams(multiFacetParams(two)).get('res_bucket'), 'res_1_2,res_gt_4')
  assert.deepEqual(toggleBankFacet(two, 'resBucket', 'res_gt_4'), one)
  assert.deepEqual(multiFacetParams(toggleBankFacet(one, 'resBucket', 'res_1_2')), {})
  assert.match(workspace, /const params = multiFacetParams\(f\)/)
})

test('All resets the Status controls and their existing companion filters', () => {
  const filters = { status: ['keep', 'pending'], flag: ['blur', 'nsfw'], cluster: 0, style: 0, medium: ['photo'] }
  const patch = toggleBankFacet(filters, 'status', null)
  assert.deepEqual(patch, { status: [], flag: [], cluster: null, style: null })
  assert.deepEqual(multiFacetParams({ ...filters, ...patch }), { medium: 'photo' })
})

test('Quality and Score each keep their choices; Clean replaces only Quality', () => {
  let filter = { flag: 'blur' }
  for (const id of ['noise', 'nsfw', 'watermark']) filter = toggleBankFacet(filter, 'flag', id)
  assert.deepEqual(flagGroups(filter.flag), {
    quality: ['blur', 'noise'], score: ['nsfw', 'watermark'], group: null,
  })
  assert.deepEqual(multiFacetParams(filter), { flag: 'blur,noise,nsfw,watermark' })
  const clean = toggleBankFacet(filter, 'flag', 'clean')
  assert.deepEqual(clean.flag, ['clean', 'nsfw', 'watermark'])
  assert.deepEqual(toggleBankFacet(clean, 'flag', 'clean').flag, ['nsfw', 'watermark'])
  assert.deepEqual(toggleBankFacet(clean, 'flag', 'small').flag, ['small', 'nsfw', 'watermark'])
})

test('duplicate views and No Face are sole flags and can toggle off', () => {
  let filter = { flag: ['blur', 'nsfw'] }
  for (const id of ['dups', 'semantic_dups', 'no_face']) {
    filter = toggleBankFacet(filter, 'flag', id)
    assert.deepEqual(filter.flag, [id])
    assert.equal(flagGroups(filter.flag).group, id)
    assert.deepEqual(toggleBankFacet(filter, 'flag', id).flag, [])
  }
  assert.equal(flagGroups(['dups', 'blur']).group, null)
  assert.deepEqual(toggleBankFacet(filter, 'flag', 'blur').flag, ['blur'])
})
