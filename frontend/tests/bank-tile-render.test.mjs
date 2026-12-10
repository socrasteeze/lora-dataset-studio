/* The Bank grid tile, rendered (see support/mountJsx.mjs: no layout, no
 * events — this proves what the tile SAYS, not how big it is on a phone; the
 * responsive probe owns that).
 *
 * Pinned: no badge chips over the image (hidden Dec 10 2026), the
 * caption-author chip the Dataset tile already shows, and the Review bar
 * below the image. The badge wording itself is still tested in
 * src/components/bank/bankTileBadges.test.js. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { parseFragment, serialize } from 'parse5'

import { render } from './support/mountJsx.mjs'

const { default: BankTile } = await import('../src/components/bank/BankTile.jsx')

const noop = () => {}
const tile = (over = {}, shape) => render(BankTile, {
  bankId: 7, selected: false, shape, onToggle: noop, onReview: noop,
  img: { id: 11, name: 'shot.jpg', status: 'pending', flags: [], ...over },
})
const tileElement = (html) => parseFragment(html).childNodes.find(node => node.tagName === 'li')
const attribute = (node, key) => node.attrs.find(attr => attr.name === key)?.value

test('the tile shows no badge chips over the image, whatever its flags or status', () => {
  for (const html of [
    tile({ status: 'reject', reject_reason: 'low_aesthetic' }),
    tile({ flags: ['blur', 'bars'] }),
    tile({ status: 'keep', promoted_dataset_id: 1, flags: ['blur', 'noise', 'small'], framing: 'portrait' }),
  ]) {
    assert.doesNotMatch(html, />✕|>✓<|⬆|>Blur<|>Bars<|>\+\d+</)
    assert.doesNotMatch(html, /pointer-events-auto/)
  }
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

test('every Bank tile has one full-width 18px Review bar after its image frame', () => {
  const captioned = { caption: 'example caption', caption_origin: 'joycaption' }
  for (const [html, ratioClass] of [
    [tile(), 'aspect-[3/4]'],
    [tile(captioned, '1:1'), 'aspect-square'],
    [tile(captioned, '4:3'), 'aspect-[4/3]'],
  ]) {
    const children = tileElement(html).childNodes
    assert.deepEqual(children.map(node => node.tagName), ['div', 'button'])
    const [frame, review] = children
    assert.ok(attribute(frame.childNodes[0], 'class').split(' ').includes(ratioClass))
    assert.match(serialize(frame.childNodes[0]), /<img\b/)
    assert.equal(html.match(/<button\b/g)?.length, 2)
    assert.equal(attribute(review, 'aria-label'), 'Review from shot.jpg')
    assert.equal(attribute(review, 'title'), 'Review from this image · full size, one at a time, with Keep/Reject/Skip')
    const classes = attribute(review, 'class').split(' ')
    for (const cls of ['block', 'w-full', 'h-[18px]', 'whitespace-nowrap', 'bg-teal-700', 'text-white']) {
      assert.ok(classes.includes(cls), 'Review bar lacks ' + cls)
    }
    assert.match(serialize(review), /<span aria-hidden="true">▶<\/span> Review$/)
    assert.doesNotMatch(html, /<a\b|⛶/)
    assert.doesNotMatch(html, /Use the tags of|Tags unavailable|lucide-tag/)
  }
})

test('the caption author chip stays inside the image frame', () => {
  const html = tile({ flags: ['blur', 'bars'], caption: 'example caption', caption_origin: 'joycaption' })
  const frame = tileElement(html).childNodes[0]
  assert.ok(attribute(frame, 'class').split(' ').includes('relative'))
  const origin = frame.childNodes.find(node => node.tagName === 'span')
  assert.match(attribute(origin, 'class'), /\bbank-tile__origin\b/)
})
