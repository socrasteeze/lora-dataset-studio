import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const popover = readFileSync(new URL('./CaptionOptionsPopover.jsx', import.meta.url), 'utf8');
const workspace = readFileSync(new URL('./DatasetWorkspace.jsx', import.meta.url), 'utf8');
const lab = readFileSync(new URL('./CaptionLab.jsx', import.meta.url), 'utf8');

test('caption format select starts with Auto and shows the backend family default', () => {
  const select = popover.match(/<select id="cap-opt-format"[\s\S]+?<\/select>/)?.[0];
  assert.ok(select);
  assert.match(select, /value=\{format \?\? ''\}/);
  assert.match(select, /<option value="">\{defaultFormat \? `Auto \(\$\{CAPTION_FORMAT_LABELS\[defaultFormat\]\}\)` : 'Auto'\}<\/option>\s*\{Object.entries/);
  assert.match(popover, /CAPTION_FORMAT_LABELS = \{ prose: 'Prose', booru: 'Booru', krea: 'Krea' \}/);
  assert.match(popover, /setFormat\(o\.format \|\| ''\)/);
  assert.match(popover, /setDefaultFormat\(opt\.default_format \|\| ''\)/);
  assert.match(select, /setFormat\(e\.target\.value\)/);
  assert.match(popover, /format === null \? \{\} : \{ format \}/);
  assert.match(popover, /const inputCls = .* !text-base/);
  assert.match(popover, /grid grid-cols-2 gap-2 pt-1/);
});

test('workspace leaves resolution to the backend and Lab displays the resolved format', () => {
  assert.match(workspace, /const captionFormat = d\.caption_format/);
  assert.match(workspace, /const effCaptionMode = captionFormat === 'booru' \? 'booru' : 'prose'/);
  assert.match(workspace, /ds\.caption\(\)/);
  assert.match(workspace, /ds\.recaption\(\)/);
  assert.match(lab, /setCaptionFormat\(resolved_format \|\| ''\)/);
});

test('Krea hides the caption length control', () => {
  assert.match(popover, /\{effectiveFormat !== 'krea' && <div[^>]*>\s*<label htmlFor="cap-opt-length"/);
});
