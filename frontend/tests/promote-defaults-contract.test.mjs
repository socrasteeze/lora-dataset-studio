import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { TRAIN_TYPE_OPTIONS } from '../src/components/dataset/newDataset.js'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

test('promoting a new dataset defaults to Krea 2 and face + body', () => {
  const src = read('../src/components/bank/PromoteDialog.jsx')
  assert.match(src, /useState\('krea'\)/)
  assert.match(src, /useState\('body'\)/)
  assert.ok(TRAIN_TYPE_OPTIONS.some(([value, label]) => value === 'krea' && /Krea 2/.test(label)))
  assert.doesNotMatch(src, /useState\(DEFAULT_TRAIN_TYPE\)/)
  assert.doesNotMatch(src, /useState\('face'\)/)
})

test('the group promote dialog has no model or fidelity fields', () => {
  const src = read('../src/components/bank/BankGroupPromoteDialog.jsx')
  assert.doesNotMatch(src, /trainType|train_type|fidelity|TRAIN_TYPE/)
})
