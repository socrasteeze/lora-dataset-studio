/* The Bank grid tile, rendered (see support/mountJsx.mjs: no layout, no
 * events — this proves what the tile SAYS, not how big it is on a phone; the
 * responsive probe owns that).
 *
 * Pinned: the reject reason in words, distinct flag badges with full names,
 * the three-badge cap with "+n", the caption-author chip the Dataset tile
 * already shows, and the finger-sized action hooks. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

import { render } from './support/mountJsx.mjs'

const { default: BankTile } = await import('../src/components/bank/BankTile.jsx')

const noop = () => {}
const tile = (over = {}) => render(BankTile, {
  bankId: 7, selected: false, onToggle: noop, onReview: noop,
  img: { id: 11, name: 'shot.jpg', status: 'pending', flags: [], ...over },
})

test('a rejected tile names the reason, not the raw id', () => {
  const html = tile({ status: 'reject', reject_reason: 'low_aesthetic' })
  assert.match(html, />✕ Low aesthetic</)
  assert.doesNotMatch(html, /low_aesthetic/)
})

test('Blurry and Black bars no longer both read "Bl"', () => {
  const html = tile({ flags: ['blur', 'bars'] })
  assert.match(html, /title="Blurry" aria-label="Blurry"[^>]*>Blur</)
  assert.match(html, /title="Black bars" aria-label="Black bars"[^>]*>Bars</)
  assert.doesNotMatch(html, />Bl</)
})

test('the badge stack stops at three and a "+n" names the rest', () => {
  const html = tile({
    status: 'keep', promoted_dataset_id: 1, flags: ['blur', 'noise', 'small'],
    framing: 'portrait',
  })
  assert.match(html, />✓</)
  assert.match(html, />⬆</)
  assert.match(html, />Blur</)
  assert.doesNotMatch(html, />Noise</)
  assert.match(html, /title="Noisy, Small, portrait"[^>]*>\+3</)
})

test('the caption author shows on the tile, the way the Dataset tile shows it', () => {
  const html = tile({ caption: 'a woman on a beach', caption_origin: 'joycaption' })
  assert.match(html, /class="bank-tile__origin[^"]*"[^>]*>JoyCaption</)
  const own = tile({ caption: 'my words', caption_origin: 'asserted' })
  assert.match(own, /class="bank-tile__origin[^"]*text-emerald-300[^"]*"[^>]*>✍ you</)
  // Silence when the author was never recorded, or there is no caption at all.
  assert.doesNotMatch(tile({ caption: 'old caption' }), /bank-tile__origin/)
  assert.doesNotMatch(tile({ caption_origin: 'joycaption' }), /bank-tile__origin/)
})

test('Review and Open are the only actions in the Bank tile strip', () => {
  for (const html of [tile(), tile({ caption: 'red dress, standing outdoors' })]) {
    assert.match(html, /<div class="bank-tile__actions">/)
    const actions = html.match(/class="bank-tile__action[ "]/g) || []
    assert.equal(actions.length, 2)
    assert.match(html, /aria-label="Review from shot\.jpg" class="bank-tile__action group\/act"/)
    assert.match(html, /aria-label="Open shot\.jpg full size" class="bank-tile__action group\/act no-underline"/)
    assert.doesNotMatch(html, /Use the tags of|Tags unavailable|lucide-tag/)
  }
})

test('the Bank tile overlay stays out of the image frame flow', () => {
  const html = tile({ flags: ['blur', 'bars'], caption: 'example caption', caption_origin: 'joycaption' })
  assert.match(html, /<li class="relative /)
  assert.doesNotMatch(html, /<li class="[^"]*\bgrid\b|\b(?:col|row)-start-1\b/)
  assert.match(html, /<div class="[^"]*\babsolute inset-0\b[^>]*>[\s\S]*aria-label="Blurry"[\s\S]*bank-tile__origin[\s\S]*bank-tile__actions/)
})

test('Bank actions share the available width and keep 40px hit height on every pointer', () => {
  const css = fs.readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  assert.match(css, /\.bank-tile__actions \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/)
  assert.match(css, /\.bank-tile__actions \{[^}]*width: min\(100%, 80px\)/)
  assert.match(css, /\.bank-tile__action \{[^}]*min-height: 40px/)
  assert.doesNotMatch(css, /\.bank-tile__actions \{[^}]*\bleft:\s*2\.5rem/)
})
