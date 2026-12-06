import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const panel = readFileSync(new URL('./DatasetListPanel.jsx', import.meta.url), 'utf8');

test('library preview visibility is persistent and suppresses image mounts', () => {
  assert.match(panel, /const PREVIEWS_VISIBLE_KEY = 'datasetLibraryPreviewsVisible';/);
  assert.match(panel, /localStorage\.getItem\(PREVIEWS_VISIBLE_KEY\) !== '0'/);
  assert.match(panel, /localStorage\.setItem\(PREVIEWS_VISIBLE_KEY, showPreviews \? '1' : '0'\)/);
  assert.match(panel, /pressed=\{showPreviews\}/);
  assert.match(panel, />\s*Previews\s*</);
  assert.doesNotMatch(panel, /Show Previews|Hide Previews|Hide image previews|Show image previews/);

  const tile = panel.slice(panel.indexOf('function DatasetTile'), panel.indexOf('/** The creation form'));
  const imageGuard = /showPreviews && previewName \?\s*\(\s*<img/s;

  assert.match(panel, /function tilePreviewName\(d\)/);
  assert.match(panel, /d\?\.ref_filename \|\| d\?\.preview_filename/);
  assert.match(tile, imageGuard);
  assert.doesNotMatch(panel, /function DatasetRow/);
  assert.equal((panel.match(/showPreviews=\{showPreviews\}/g) || []).length, 1);
});
