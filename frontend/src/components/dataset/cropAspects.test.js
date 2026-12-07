import assert from 'node:assert/strict';
import test from 'node:test';
import { ASPECTS, aspectChipState, canFlip, flipAspect } from './cropAspects.js';

test('each rectangular ratio flips, keeps its chip pressed, and flips back', () => {
  for (const [baseLabel, base, landscapeLabel, landscape] of [
    ['3:4', 3 / 4, '4:3', 4 / 3],
    ['2:3', 2 / 3, '3:2', 3 / 2],
    ['9:16', 9 / 16, '16:9', 16 / 9],
  ]) {
    const preset = ASPECTS.find(([label]) => label === baseLabel);
    assert.equal(canFlip(base), true);
    assert.equal(canFlip(landscape), true);
    assert.equal(flipAspect(base), landscape);
    assert.equal(flipAspect(landscape), base);
    assert.deepEqual(aspectChipState(preset, base), { label: baseLabel, pressed: true });
    assert.deepEqual(aspectChipState(preset, landscape), { label: landscapeLabel, pressed: true });
    assert.deepEqual(aspectChipState(preset, null), { label: baseLabel, pressed: false });
  }
});

test('Flip has no effect on Free or 1:1', () => {
  for (const [label, value] of [['Free', null], ['1:1', 1]]) {
    const preset = ASPECTS.find(([candidate]) => candidate === label);
    assert.equal(canFlip(value), false);
    assert.equal(flipAspect(value), value);
    assert.deepEqual(aspectChipState(preset, value), { label, pressed: true });
  }
});
