import test from 'node:test'
import assert from 'node:assert/strict'
import { engineBatches, localOnly } from './engineSelection.js'

test('Krea-only selection produces one local batch of nine', () => {
  const shots = Array.from({ length: 9 }, (_, i) => ({ label: String(i) }))
  assert.ok(localOnly(['krea']))
  assert.deepEqual(engineBatches(shots, ['krea'], 'all'), [{ generator: 'krea', variations: shots }])
})
