import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const grid = read('./DatasetGrid.jsx');
const workspace = read('./DatasetWorkspace.jsx');
const menu = read('./DatasetGridMenu.jsx');

test('Images groups filters, view and tools in one three-column toolbar', () => {
  assert.match(grid, /grid-toolbar" className="[^"]*grid-cols-3[^"]*"/);
  assert.match(grid, /label="Filters"[\s\S]*?\{filterControls\}[\s\S]*?label="View"[\s\S]*?\{sortControl\}[\s\S]*?<TileSizeControl[\s\S]*?label="Tools"[\s\S]*?Analyze Faces[\s\S]*?Auto-triage[\s\S]*?\{identityUndo\}/);
  assert.match(menu, /popoverTarget=\{id\}/);
  assert.match(menu, /popover="auto"/);
  assert.match(grid, /hidden=\{!autoTriageOpen\}[\s\S]*?<AutoTriageBar[\s\S]*?\{children\}/);
  assert.match(workspace, /filterControls=\{<>\s*<GridStatusFilter[\s\S]*?<IdentityFilter/);
  assert.match(workspace, /identityLabel=\{identityFilter[\s\S]*?onRemoveIdentity=\{\(\) => setIdentityFilter\(''\)\}/);
  assert.match(workspace, /onClick=\{\(\) => setIdentityVersion\(\(value\) => value \+ 1\)\}>Retry Filter/);
});

test('selected images have four equal columns, with secondary actions under More', () => {
  assert.match(grid, /aria-label="Bulk actions on the selection"[\s\S]*?grid-cols-4 gap-1/);
  assert.match(grid, /Reject<ShortcutKey>R<\/ShortcutKey>[\s\S]*?Keep<ShortcutKey>K<\/ShortcutKey>[\s\S]*?Undecide<\/button>[\s\S]*?label="More"/);
  assert.match(grid, /label="More"[\s\S]*?<IdentityTools[\s\S]*?onOpen=\{close\}[\s\S]*?Add Tag[\s\S]*?Clear Captions[\s\S]*?improveEngines\.map[\s\S]*?Delete[\s\S]*?<\/DatasetGridMenu>/);
});
