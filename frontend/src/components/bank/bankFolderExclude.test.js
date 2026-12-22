import assert from 'node:assert/strict'
import test from 'node:test'

import { ancestorExcluded, pendingFolderSave, saveFolders, sortFolders, toggleExcluded } from './bankFolderExclude.js'

test('rapid changes save only the first and latest lists and refresh after each', async () => {
  const first = Promise.withResolvers()
  const writes = []
  const saved = []
  const save = (list) => saveFolders(1, list, async (next) => {
    writes.push(next)
    if (writes.length === 1) await first.promise
    return next
  }, (next, latest) => saved.push([next, latest]), assert.fail)

  save(['one'])
  save(['one', 'two'])
  save([])
  const closing = pendingFolderSave(1)
  assert.deepEqual(writes, [['one']])
  first.resolve()
  await closing
  assert.deepEqual(writes, [['one'], []])
  assert.deepEqual(saved, [[['one'], false], [[], true]])
  assert.equal(pendingFolderSave(1), undefined)
})

test('a failed write only reverts the draft if no newer change is pending', async () => {
  const errors = []
  const save = (list) => saveFolders(2, list, async () => {
    throw new Error('Save failed')
  }, assert.fail, (error, latest) => errors.push([error.message, latest]))
  save(['one'])
  await save(['two'])
  assert.deepEqual(errors, [['Save failed', false], ['Save failed', true]])
  assert.equal(pendingFolderSave(2), undefined)
})

test('unchecking a folder stores it and drops folders already under it', () => {
  const next = toggleExcluded('alice', ['alice/indoor', 'bob'], false)
  assert.deepEqual(next, ['alice', 'bob'])
})

test('checking a folder removes only that path', () => {
  assert.deepEqual(toggleExcluded('alice/indoor', ['alice/indoor', 'bob'], true), ['bob'])
})

test('a sibling with a longer name stays beside the parent, not inside its children', () => {
  const rows = [
    { path: '_trash/anima', name: 'anima' },
    { path: '_trash/anima-cn-test', name: 'anima-cn-test' },
    { path: '_trash/anima/_goth_1010b', name: '_goth_1010b' },
    { path: '_trash/anima/_anima_refine_rerun_1010/personal', name: 'personal' },
  ]
  assert.deepEqual(sortFolders(rows).map((folder) => folder.path), [
    '_trash/anima',
    '_trash/anima/_anima_refine_rerun_1010/personal',
    '_trash/anima/_goth_1010b',
    '_trash/anima-cn-test',
  ])
})

test('a child of an excluded folder is not its own choice', () => {
  assert.equal(ancestorExcluded('alice/indoor', ['alice']), 'alice')
  assert.equal(ancestorExcluded('alice', ['alice']), null)
  assert.equal(ancestorExcluded('bob', ['alice']), null)
})
