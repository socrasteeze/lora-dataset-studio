/**
 * The Bank tile no longer paints a badge cluster over the image (hidden
 * Dec 10 2026: it blocked taps on the PWA). The selection mark still sits in
 * the top-left corner, and nothing else covers the thumbnail.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('the mark sits in the top-left corner', () => {
  const mark = read('../shared/SelectionMark.jsx')
  assert.match(mark, /absolute left-1 top-1/)
})

test('the tile renders no badge cluster over the image', () => {
  const tile = read('./BankTile.jsx')
  assert.doesNotMatch(tile, /tileBadges/)
  assert.doesNotMatch(tile, /pointer-events-auto/)
  assert.match(tile, /<SelectionMark \/>/)
})
