import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createElement, render } from './support/mountJsx.mjs';

const { MemoryRouter } = await import('react-router');
const { default: DatasetSettingsModal } = await import('../src/components/dataset/DatasetSettingsModal.jsx');

for (const [path, parent] of [
  ['D:\\media\\LDS0001', 'D:\\media'], ['D:\\LDS0001', 'D:\\'],
  ['/media/LDS0001', '/media'], ['/LDS0001', '/'],
  ['\\\\server\\share\\LDS0001', '\\\\server\\share'],
]) {
  test(`Folder starts with the host parent for ${path}`, () => {
    const html = render(() => createElement(MemoryRouter, null, createElement(DatasetSettingsModal, {
      d: { name: 'Example', trigger_word: 'sample', storage_path: path },
    })));
    assert.match(html, />Name</);
    assert.match(html, />Parent Folder</);
    assert.ok(html.includes(`value="${parent}"`));
    assert.match(html, /type="checkbox"[^>]*\/>Rename folder to match name/);
    assert.doesNotMatch(html, /type="checkbox"[^>]*\bchecked=/);
    assert.match(html, />Move Folder</);
  });
}

test('The workspace settings wire the move action to the dataset hook', () => {
  const workspace = readFileSync(new URL('../src/components/dataset/DatasetWorkspace.jsx', import.meta.url), 'utf8');
  const hook = readFileSync(new URL('../src/hooks/useDataset.js', import.meta.url), 'utf8');
  assert.match(workspace, /onClick=\{\(\) => setSettingsOpen\(true\)\}[\s\S]*?Edit Settings/);
  assert.match(workspace, /onMove=\{ds\.moveFolder\}/);
  assert.match(hook, /postJson\(`\/api\/dataset\/\$\{currentId\}\/move`/);
});
