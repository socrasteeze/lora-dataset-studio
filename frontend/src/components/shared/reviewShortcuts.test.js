import test from 'node:test';
import assert from 'node:assert/strict';

import { cropKeyAction, gridKeyAction, ownsTypedKeys, reviewKeyAction, selectionKeyAction } from './reviewShortcuts.js';

const press = (key, extra = {}) => ({ key, target: null, ...extra });

test('held keys cannot decide or navigate through unseen images', () => {
  for (const key of ['k', 'r', 's', 'ArrowLeft', 'ArrowRight']) {
    assert.equal(reviewKeyAction(press(key, { repeat: true })), null);
  }
  assert.equal(reviewKeyAction(press('Escape', { repeat: true })), 'close');
});

test('the three verdicts are on K, R and S', () => {
  assert.equal(reviewKeyAction(press('k')), 'keep');
  assert.equal(reviewKeyAction(press('r')), 'reject');
  assert.equal(reviewKeyAction(press('s')), 'skip');
  // Caps Lock must not silently disarm the whole mode.
  assert.equal(reviewKeyAction(press('K')), 'keep');
  assert.equal(reviewKeyAction(press('R')), 'reject');
  assert.equal(reviewKeyAction(press('S')), 'skip');
});

test('→ IS skip, ← goes back, Esc closes', () => {
  // Moving on without judging is a skip — same action, two keys, so that a walk
  // with the arrows never quietly means something else than the ⏭ button.
  assert.equal(reviewKeyAction(press('ArrowRight')), 'skip');
  assert.equal(reviewKeyAction(press('ArrowLeft')), 'back');
  assert.equal(reviewKeyAction(press('Escape')), 'close');
});

test('a modified keystroke is never ours', () => {
  for (const mod of ['metaKey', 'ctrlKey', 'altKey', 'shiftKey']) {
    assert.equal(reviewKeyAction(press('k', { [mod]: true })), null, mod);
    assert.equal(reviewKeyAction(press('ArrowRight', { [mod]: true })), null, mod);
  }
  // ⌘R must reload the page, not reject the picture.
  assert.equal(reviewKeyAction(press('r', { metaKey: true })), null);
});

test('an unrelated key is left to the caller', () => {
  // The Bank still reads [ ] and M off the same event; returning null is what
  // lets it, instead of this module having to know about rotation and masks.
  for (const key of ['[', ']', 'm', 'Enter', 'Tab', ' ', 'ArrowUp']) {
    assert.equal(reviewKeyAction(press(key)), null, key);
  }
  assert.equal(reviewKeyAction(null), null);
  assert.equal(reviewKeyAction({}), null);
});

test('only TEXT entry swallows the shortcuts', () => {
  // The measured bug: the focus trap lands on the 🎲 Random-order checkbox when
  // the Bank review opens, and a blanket "input" guard made K/R/S inert until
  // the user clicked elsewhere.
  const el = (tagName, type) => ({ tagName, type });
  assert.equal(ownsTypedKeys(el('INPUT', 'checkbox')), false);
  assert.equal(ownsTypedKeys(el('INPUT', 'radio')), false);
  assert.equal(ownsTypedKeys(el('INPUT', 'button')), false);
  assert.equal(ownsTypedKeys(el('INPUT', 'submit')), false);
  assert.equal(ownsTypedKeys(el('INPUT', 'range')), false);
  assert.equal(ownsTypedKeys(el('INPUT', 'text')), true);
  assert.equal(ownsTypedKeys(el('INPUT', 'search')), true);
  assert.equal(ownsTypedKeys(el('TEXTAREA', '')), true);
  assert.equal(ownsTypedKeys(el('SELECT', '')), true);
  assert.equal(ownsTypedKeys({ isContentEditable: true }), true);
  assert.equal(ownsTypedKeys(null), false);

  assert.equal(reviewKeyAction(press('k', { target: el('INPUT', 'checkbox') })), 'keep');
  assert.equal(reviewKeyAction(press('k', { target: el('TEXTAREA', '') })), null);
  assert.equal(reviewKeyAction(press('ArrowLeft', { target: el('INPUT', 'text') })), null);
});

test('Escape answers even from inside a caption field', () => {
  // A field focused inside an overlay must never be able to trap the user in it.
  assert.equal(reviewKeyAction(press('Escape', { target: { tagName: 'TEXTAREA' } })), 'close');
});

test('full-screen culling uses Left reject, Right keep and Down back', () => {
  const cull = (key, extra) => reviewKeyAction(press(key, extra), { decisionArrows: true });
  assert.equal(cull('ArrowLeft'), 'reject');
  assert.equal(cull('ArrowRight'), 'keep');
  assert.equal(cull('ArrowDown'), 'back');
  assert.equal(cull('k'), 'keep');
  assert.equal(cull('r'), 'reject');
  assert.equal(cull('s'), 'skip');
  assert.equal(reviewKeyAction(press('ArrowLeft')), 'back');
  assert.equal(reviewKeyAction(press('ArrowRight')), 'skip');
  assert.equal(reviewKeyAction(press('ArrowDown')), null);
});

test('culling arrows respect held keys, modifiers and editable fields', () => {
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowDown']) {
    for (const guard of ['repeat', 'ctrlKey', 'metaKey', 'altKey', 'shiftKey', 'defaultPrevented', 'isComposing']) {
      assert.equal(reviewKeyAction(press(key, { [guard]: true }), { decisionArrows: true }), null);
    }
    for (const target of [
      { tagName: 'INPUT', type: 'text' }, { tagName: 'INPUT', type: 'range' },
      { tagName: 'INPUT', type: 'radio' }, { tagName: 'TEXTAREA' },
      { tagName: 'SELECT' }, { isContentEditable: true },
    ]) {
      assert.equal(reviewKeyAction(press(key, { target }), { decisionArrows: true }), null);
    }
  }
  assert.equal(reviewKeyAction(press('ArrowLeft', { target: { tagName: 'INPUT', type: 'checkbox' } }),
    { decisionArrows: true }), 'reject');
});

test('bulk selection accepts only unmodified K and R, never navigation keys', () => {
  for (const key of ['k', 'K']) assert.equal(selectionKeyAction(press(key)), 'keep');
  for (const key of ['r', 'R']) assert.equal(selectionKeyAction(press(key)), 'reject');
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowDown', 's', 'c', 'C', 'Escape', 'Enter', ' ']) {
    assert.equal(selectionKeyAction(press(key)), null);
  }
  for (const key of ['k', 'r']) {
    assert.equal(selectionKeyAction(press(key, { repeat: true })), null);
    assert.equal(selectionKeyAction(press(key, { ctrlKey: true })), null);
    assert.equal(selectionKeyAction(press(key, { defaultPrevented: true })), null);
    assert.equal(selectionKeyAction(press(key, { isComposing: true })), null);
    assert.equal(selectionKeyAction(press(key, { target: { tagName: 'INPUT', type: 'search' } })), null);
  }
});

test('crop accepts plain C without changing the review grammar', () => {
  for (const key of ['c', 'C']) {
    assert.equal(cropKeyAction(press(key)), 'crop');
    assert.equal(reviewKeyAction(press(key)), null);
  }
  assert.equal(cropKeyAction(press('k')), null);
  assert.equal(cropKeyAction(null), null);
  for (const guard of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey', 'repeat', 'isComposing', 'defaultPrevented']) {
    assert.equal(cropKeyAction(press('c', { [guard]: true })), null, guard);
  }
});

test('crop respects typing and accepts C from non-text controls', () => {
  for (const target of [
    { tagName: 'INPUT', type: 'text' }, { tagName: 'TEXTAREA' },
    { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true },
  ]) {
    assert.equal(cropKeyAction(press('c', { target })), null);
  }
  for (const type of ['checkbox', 'radio', 'button', 'range']) {
    assert.equal(cropKeyAction(press('c', { target: { tagName: 'INPUT', type } })), 'crop');
  }
  assert.equal(cropKeyAction(press('c', { target: { tagName: 'BUTTON' } })), 'crop');
});

test('grid crop needs one selected image and an available crop action', () => {
  for (const selectedCount of [0, 1, 2, 8]) {
    for (const cropAvailable of [false, true]) {
      const options = { selectedCount, cropAvailable };
      assert.equal(gridKeyAction(press('c'), options), selectedCount === 1 && cropAvailable ? 'crop' : null);
      assert.equal(gridKeyAction(press('k'), options), selectedCount > 0 ? 'keep' : null);
      assert.equal(gridKeyAction(press('r'), options), selectedCount > 0 ? 'reject' : null);
    }
  }
});
