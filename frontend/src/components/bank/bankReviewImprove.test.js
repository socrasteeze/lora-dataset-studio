import assert from 'node:assert/strict'
import test from 'node:test'
import { improveOutcome, improveRequestBody, improveSheetItems } from './bankReviewImprove.js'

test('the sheet lists both upscale engines and Klein Edit with their readiness messages', () => {
  const seed = { id: 'seedvr2', disabled: true, reason: 'SeedVR2 not ready', title: 'SeedVR2 not ready. Restore detail.' }
  const klein = { id: 'klein', disabled: false, reason: null, title: 'Klein ready' }
  const items = improveSheetItems([klein, seed])
  assert.deepEqual(items.map(({ label }) => label), ['Upscale with SeedVR2', 'Upscale with Klein', 'Klein Edit'])
  for (const [index, engine] of [seed, klein, klein].entries()) {
    const item = items[index]
    assert.equal(item.engine, engine.id)
    assert.equal(item.title, engine.title)
    assert.equal(item.reason, engine.reason)
    assert.equal(item.disabled, engine.disabled)
    assert.doesNotMatch(item.label, /\u2014/)
  }
  const blocked = improveSheetItems([{ ...klein, disabled: true, reason: 'Klein not ready', title: 'Set up Klein.' }])
  assert.equal(blocked[0].disabled, true)
  assert.equal(blocked[2].disabled, true)
  assert.equal(blocked[2].reason, 'Klein not ready')
  assert.equal(blocked[2].title, 'Set up Klein.')
})

const ALL = ['keep', 'pending', 'reject']

test('a request repeats only the selected image and trims the optional instruction', () => {
  assert.deepEqual(improveRequestBody('seedvr2', 7), { engine: 'seedvr2', image_ids: [7], statuses: ALL, redo: true })
  assert.deepEqual(improveRequestBody('klein', 7, '   '), { engine: 'klein', image_ids: [7], statuses: ALL, redo: true })
  assert.deepEqual(improveRequestBody('klein', 7, '  Increase contrast.  '), {
    engine: 'klein', image_ids: [7], statuses: ALL, redo: true, prompt: 'Increase contrast.',
  })
})

test('activity waits for queue removal and job completion before reading the image', () => {
  const activity = { finished: true }
  assert.deepEqual(improveOutcome({ activity, queue_state: { state: 'pending' } }), { kind: 'pending' })
  assert.deepEqual(improveOutcome({ activity: { finished: false } }), { kind: 'pending' })
  assert.deepEqual(improveOutcome({ activity }), { kind: 'read-image' })
  assert.deepEqual(improveOutcome({ activity: null }), { kind: 'read-image' })
  assert.deepEqual(improveOutcome({ queue_state: { state: 'failed', error: 'Queue refused the job.' } }),
    { kind: 'error', error: 'Queue refused the job.' })
})

test('either edit version changing returns the edit state for the target', () => {
  const state = {
    edit_method: 'improve', edit_generation: 2, edit_history_count: 2,
    edit_sequence: 3, rotation: 0, width: 400, height: 400,
  }
  const after = { id: 7, ...state }
  for (const before of [{ ...state, edit_sequence: 2 }, { ...state, edit_generation: 1 }]) {
    assert.deepEqual(improveOutcome({ before, after }), { kind: 'changed', state })
  }
})

test('no change reports the activity error, detail, or fallback', () => {
  const before = { edit_generation: 2, edit_sequence: 3 }
  assert.deepEqual(improveOutcome({ before, after: before, activity: { finished: true, error: 'Failed', detail: 'Done' } }),
    { kind: 'error', error: 'Failed' })
  assert.deepEqual(improveOutcome({ before, after: null, activity: { finished: true, detail: 'Done' } }),
    { kind: 'error', error: 'Done' })
  assert.deepEqual(improveOutcome({ before: {}, after: { edit_sequence: null, edit_generation: 0 } }),
    { kind: 'error', error: 'It finished without a change.' })
})

test('one-image improvements carry the chosen peer without an edit prompt', () => {
  const body = improveRequestBody('seedvr2', 1, '', 'peer')
  assert.equal(body.device_id, 'peer')
  assert.equal(body.prompt, undefined)
})
