import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const popover = readFileSync(new URL('./CaptionOptionsPopover.jsx', import.meta.url), 'utf8');
const workspace = readFileSync(new URL('./DatasetWorkspace.jsx', import.meta.url), 'utf8');

test('appearance toggles are character-only and do not save until a row is flipped', () => {
  assert.match(popover, /export const APPEARANCE_FAMILIES = \[/);
  assert.match(popover, /makeup: 'describe'/);
  assert.match(popover, /onClick=\{\(\) => flipAppearance\(fam\.id, state\)\}/);
  assert.match(popover, /kind !== 'concept' && kind !== 'style'/);
  assert.match(popover, /\{showAppearance && \(\s*<div[^>]*>\s*<span[^>]*>Appearance in captions<\/span>/);
  assert.match(popover, /if \(appearanceDirty\) \{/);
  assert.match(popover, /setAppearanceDefaults\(opt\.appearance_defaults \|\| APPEARANCE_DEFAULTS\)/);
  assert.match(popover, /shownAppearance = \{ \.\.\.appearanceDefaults, \.\.\.\(appearance \|\| \{\}\)/);
  assert.match(popover, /payload\.appearance = shownAppearance/);
  assert.match(workspace, /kind=\{d\.kind\}/);
  assert.doesNotMatch(workspace, /Words watched for:|d\.caption_leak\?\.watched/);
});
