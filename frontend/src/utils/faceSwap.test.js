import assert from 'node:assert/strict'
import test from 'node:test'
import { besideSources, swapForm } from './faceSwap.js'

test('Gallery places swaps after their parents without losing paged orphans', () => {
  const swap = (id, parent_image_id) => ({ id, parent_image_id, derivation_kind: 'face_swap' })
  const rows = [swap(6, 3), swap(5, 1), { id: 4 }, swap(3, 2), { id: 2 }]
  assert.deepEqual(besideSources(rows).map(row => row.id), [5, 4, 2, 3, 6])
})

test('ids on different surfaces keep their own namespace', () => {
  const data = swapForm({ kind: 'bank', id: 3 }, { kind: 'dataset', id: 3 })
  assert.deepEqual(Object.fromEntries(data), {
    target_kind: 'bank', target_id: '3', face_kind: 'dataset', face_id: '3',
  })
})
