/**
 * Image-bank thumbnails are 3:4 portrait on every surface that shows one. The
 * grid alone can switch shape and choose between Fit and Crop.
 *
 * A landscape crop (the old fixed h-24 / h-36 tile, the square preview strip)
 * hides the body of a typical bank photo — the framing you are there to judge.
 * Pinning the ratio here is what stops a later "make the tiles shorter" pass
 * from restoring that crop on one surface and leaving the others portrait.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  TILE_FIT_STORAGE_KEY, TILE_SHAPES, TILE_SHAPE_STORAGE_KEY, clickTileShape,
  loadTileFit, loadTileShape, saveTileFit, saveTileShape, tileFitClass, tileShapeChipLabel, tileShapeFrame,
} from './bankLayout.js'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

const PORTRAIT = /aspect-\[3\/4\]/

test('the bank grid tile defaults to 3:4 Fit and applies the fit class to the image', () => {
  const tile = read('./BankTile.jsx')
  assert.match(tile, /tileShapeFrame\(shape\)/)
  assert.match(tile, /fit = 'fit'/)
  assert.match(tile, /<img\b[^>]*className=\{`h-full w-full \$\{tileFitClass\(fit\)\}`\}/)
  assert.equal(tileFitClass(), 'object-contain')
  assert.equal(tileFitClass('fit'), 'object-contain')
  assert.equal(tileFitClass('crop'), 'object-cover')
  assert.doesNotMatch(tile, /\bh-24\b|\bh-36\b/)
  assert.doesNotMatch(tile, /size === 'S'/)
  assert.equal(loadTileShape(null), '3:4')
  assert.match(tileShapeFrame('3:4'), PORTRAIT)
  assert.equal(tileShapeFrame('4:3'), 'aspect-[4/3]')
  assert.equal(tileShapeFrame('1:1'), 'aspect-square')
  assert.match(tileShapeFrame('corrupt'), PORTRAIT)
})

test('the thumbnail shape is remembered, and a bad stored value falls back', () => {
  const data = {}
  const store = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v } }
  saveTileShape('1:1', store)
  assert.equal(loadTileShape(store), '1:1')
  data[TILE_SHAPE_STORAGE_KEY] = 'wide'
  assert.equal(loadTileShape(store), '3:4')
})

test('the thumbnail fit preference round-trips and defaults to Fit', () => {
  const data = {}
  const store = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v } }
  assert.equal(loadTileFit(null), 'fit')
  assert.equal(loadTileFit(store), 'fit')
  data[TILE_FIT_STORAGE_KEY] = 'wide'
  assert.equal(loadTileFit(store), 'fit')
  for (const fit of ['crop', 'fit']) {
    assert.equal(saveTileFit(fit, store), fit)
    assert.equal(data['lds.bank.tileFit'], fit)
    assert.equal(loadTileFit(store), fit)
  }
})

test('clicking the active shape toggles Fit and Crop for every shape', () => {
  for (const { id } of TILE_SHAPES) {
    assert.deepEqual(clickTileShape({ currentShape: id, currentFit: 'fit', clickedId: id }), { shape: id, fit: 'crop' })
    assert.deepEqual(clickTileShape({ currentShape: id, currentFit: 'crop', clickedId: id }), { shape: id, fit: 'fit' })
  }
})

test('clicking an inactive shape preserves the fit preference', () => {
  for (const fit of ['fit', 'crop']) {
    assert.deepEqual(clickTileShape({ currentShape: '3:4', currentFit: fit, clickedId: '4:3' }), { shape: '4:3', fit })
  }
})

test('only the active shape chip shows the fit mode', () => {
  for (const { id } of TILE_SHAPES) {
    assert.equal(tileShapeChipLabel(id, id, 'fit'), `${id} Fit`)
    assert.equal(tileShapeChipLabel(id, id, 'crop'), `${id} Crop`)
  }
  assert.equal(tileShapeChipLabel('3:4', '4:3', 'crop'), '3:4')
})

test('the bank-list preview strip matches the grid (3:4, not square)', () => {
  const page = read('../../pages/BankPage.jsx')
  assert.match(page, PORTRAIT)
  assert.doesNotMatch(page, /aspect-square/)
})

test('the duplicate picker uses the same 3:4 crop', () => {
  const dups = read('./DupGroupsPanel.jsx')
  assert.match(dups, PORTRAIT)
  assert.doesNotMatch(dups, /h-24 w-full object-cover/)
})
