import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_TRAIN_TYPE, TRAIN_TYPE_OPTIONS, canCreateDataset,
} from './newDataset.js';

test('the target model list is alphabetical and starts on Anima', () => {
  const labels = TRAIN_TYPE_OPTIONS.map(([, label]) => label);
  assert.deepEqual(labels, [...labels].sort((a, b) => a.localeCompare(b)));
  assert.equal(DEFAULT_TRAIN_TYPE, 'anima');
  assert.ok(TRAIN_TYPE_OPTIONS.some(([value]) => value === DEFAULT_TRAIN_TYPE));
});

/* ── the creation rule, per kind ───────────────────────────────────────────── */

test('a character needs a name and a trigger', () => {
  assert.equal(canCreateDataset({ name: 'Emma', trigger: 'zchar_emma' }), true);
  assert.equal(canCreateDataset({ name: '', trigger: 'zchar_emma' }), false);
  assert.equal(canCreateDataset({ name: 'Emma', trigger: '' }), false);
});

test('a style needs NO trigger — its token is internal', () => {
  // The server keeps a `zsty_<id>` for run/LoRA filenames; the user never types
  // it, so demanding one here would be stricter than POST /api/dataset/create.
  assert.equal(canCreateDataset({ name: 'Ink wash', trigger: '', kind: 'style' }), true);
  assert.equal(canCreateDataset({ name: '', trigger: '', kind: 'style' }), false);
});

test('a concept needs the description the captions will omit', () => {
  const base = { name: 'Cim', trigger: 'cim_act', kind: 'concept' };
  assert.equal(canCreateDataset(base), false);
  assert.equal(canCreateDataset({ ...base, conceptDesc: 'two people embracing' }), true);
  // …and it still needs a trigger, unlike a style.
  assert.equal(canCreateDataset({ ...base, trigger: '', conceptDesc: 'x' }), false);
});

test('an unknown or missing kind reads as a character, on both surfaces', () => {
  // normalize_kind stores NULL for character, so '' / null / 'character' /
  // nonsense must all behave identically — the promote dialog sends no kind at
  // all, and it must not accidentally get the style exemption.
  for (const kind of [undefined, null, '', 'character', 'CHARACTER', 'nonsense']) {
    assert.equal(canCreateDataset({ name: 'A', trigger: 't', kind }), true, String(kind));
    assert.equal(canCreateDataset({ name: 'A', trigger: '', kind }), false, String(kind));
  }
});

test('whitespace is not a value', () => {
  assert.equal(canCreateDataset({ name: '   ', trigger: 't' }), false);
  assert.equal(canCreateDataset({ name: 'A', trigger: '   ' }), false);
  assert.equal(canCreateDataset({
    name: 'A', trigger: 't', kind: 'concept', conceptDesc: '  ',
  }), false);
});

test('it answers a strict boolean, and never throws on junk', () => {
  // The inline version evaluated to '' for a blank name. Both consumers coerce,
  // but a rule worth testing is worth asserting false against.
  assert.strictEqual(canCreateDataset({ name: '', trigger: '' }), false);
  assert.strictEqual(canCreateDataset({}), false);
  assert.strictEqual(canCreateDataset(), false);
});
