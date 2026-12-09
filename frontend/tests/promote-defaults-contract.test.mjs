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

test('new character promotion prefills an editable lowercase trigger', () => {
  const src = read('../src/components/bank/PromoteDialog.jsx')
  assert.match(src, /\[newDsTrigger, setNewDsTrigger\] = useState\('zchar'\)/)
  assert.match(src, /kind === 'character' && !newDsTrigger\) setNewDsTrigger\('zchar'\)/)
  assert.match(src, /kind !== 'character' && newDsTrigger === 'zchar'\) setNewDsTrigger\(''\)/)
  assert.match(src, /id="promote-new-dataset-trigger"[^>]*value=\{newDsTrigger\}/)
  assert.match(src, /setNewDsTrigger\(e\.target\.value\.toLowerCase\(\)\)/)
  assert.match(src, /autoCapitalize="none" autoCorrect="off" spellCheck=\{false\}/)
})

test('both promotion dialogs sort the dataset list before storing it', () => {
  for (const dialog of ['PromoteDialog', 'BankGroupPromoteDialog']) {
    const src = read(`../src/components/bank/${dialog}.jsx`)
    assert.match(src, /setDatasets\(sortPromoteTargets\(d\.datasets\)\)/)
    assert.match(src, /\(datasets \|\| \[\]\)\.map\(/)
  }
})

test('new image dataset name fields uppercase typed text and request a capital keyboard', () => {
  const promote = read('../src/components/bank/PromoteDialog.jsx')
  assert.match(promote, /\[newDsName, setNewDsName\] = useState\(\(sourceBankName \|\| ''\)\.toUpperCase\(\)\)/)
  for (const [src, id, setter] of [
    [promote, 'promote-new-dataset-name', 'setNewDsName'],
    [read('../src/components/dataset/DatasetListPanel.jsx'), 'new-dataset-name', 'setName'],
    [read('../src/components/dataset/QuickSetDialog.jsx'), 'quick-set-name', 'setName'],
  ]) {
    const field = src.match(new RegExp(`id="${id}"[^>]*onChange=\\{[^\\n]+`))?.[0]
    assert.ok(field, `${id} has a change handler`)
    assert.match(field, /autoCapitalize="characters"/)
    assert.match(field, new RegExp(`${setter}\\(\\w+\\.target\\.value\\.toUpperCase\\(\\)\\)`))
  }
})
