import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  canFinalizeCheckpoints, filterDatasetsByTrained, nextTrainedFilter, normalizeTrainedFilter, trainedPatch,
} from './datasetTraining.js'
import { groupDatasets } from '../../utils/datasetLibrary.js'

test('Link job submits the trimmed job and refreshes run history', () => {
  const controls = readFileSync(new URL('./DatasetTrainedControls.jsx', import.meta.url), 'utf8')
  assert.match(controls, /await postJson\(.*\/train\/link-job.*job: job\.trim\(\)[\s\S]*?onLinked\(\)/)
  assert.match(controls, /<Input id="job-name"[^>]*!text-base/)
})

test('quick mark and unmark move cards without changing run history or output', () => {
  for (const trained of [true, false]) {
    const patch = trainedPatch(trained, null, '')
    assert.deepEqual(patch, { trained })
    const row = { trained_families: trained ? [] : ['flux'], ...patch }
    assert.deepEqual(filterDatasetsByTrained([row], 'Trained'), trained ? [row] : [])
    assert.deepEqual(filterDatasetsByTrained([row], 'Active'), trained ? [] : [row])
    assert.equal(groupDatasets([row])[0].family, trained ? 'trained' : 'not-trained')
  }
  assert.deepEqual(trainedPatch(false, false, 'unused'), { trained: false })
  assert.deepEqual(trainedPatch(true, false, '  '), { trained: true, output_dir: null })
})

test('the trained filter restores a valid view and cycles like Banks', () => {
  assert.equal(normalizeTrainedFilter(null), 'Active')
  assert.equal(normalizeTrainedFilter('unknown'), 'Active')
  assert.equal(normalizeTrainedFilter('Trained'), 'Trained')
  assert.equal(nextTrainedFilter('Active'), 'Trained')
  assert.equal(nextTrainedFilter('Trained'), 'All')
  assert.equal(nextTrainedFilter('All'), 'Active')
})

test('the trained filter counts saved statuses and preserves list order', () => {
  const datasets = [
    { id: 1, trained: true },
    { id: 2, trained: false, trained_families: ['anima'] },
    { id: 3, trained: true },
    { id: 4 },
  ]
  assert.deepEqual(filterDatasetsByTrained(datasets, 'Active'), [datasets[1], datasets[3]])
  assert.deepEqual(filterDatasetsByTrained(datasets, 'Trained'), [datasets[0], datasets[2]])
  assert.equal(filterDatasetsByTrained(datasets, 'All').length, 4)
  assert.deepEqual(filterDatasetsByTrained([], 'Trained'), [])

  const panel = readFileSync(new URL('./DatasetListPanel.jsx', import.meta.url), 'utf8')
  assert.match(panel, /localStorage\.getItem\(TRAINED_FILTER_KEY\)/)
  assert.match(panel, /localStorage\.setItem\(TRAINED_FILTER_KEY, nextStatus\)/)
  assert.match(panel, /\{trainedFilter\} \{statusDatasets\.length\}/)
})

test('Finalize requires at least one manually starred checkpoint', () => {
  assert.equal(canFinalizeCheckpoints([]), false)
  assert.equal(canFinalizeCheckpoints([{ source: 'external', starred: true }]), false)
  assert.equal(canFinalizeCheckpoints([{ starred: false }, { step: 2000 }]), false)
  assert.equal(canFinalizeCheckpoints([{ starred: false }, { starred: true }]), true)

  const panel = readFileSync(new URL('./DatasetKeepers.jsx', import.meta.url), 'utf8')
  assert.match(panel, /disabled=\{blocked \|\| !canFinalizeCheckpoints\(checkpoints\)\}/)
})
