import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const frontend = path.resolve(here, '..')
const item = fs.readFileSync(path.join(frontend, 'src/components/dataset/DatasetGridItem.jsx'), 'utf8')
const css = fs.readFileSync(path.join(frontend, 'src/index.css'), 'utf8')

test('all image-card control groups share the hover-action contract', () => {
  assert.match(item, /dataset-grid-item rounded-lg/)
  assert.match(item, /dataset-grid-item__actions dataset-grid-item__select/)
  assert.match(item, /dataset-grid-item__actions absolute top-1 right-1/)
  assert.match(item, /dataset-grid-item__actions dataset-grid-item__caption-actions/)
})

test('fine pointers hide controls without reflow and hover or focus reveals them', () => {
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/)
  assert.match(css, /\.dataset-grid-item:hover \.dataset-grid-item__actions/)
  assert.match(css, /\.dataset-grid-item:focus-within \.dataset-grid-item__actions/)
  assert.match(css, /visibility: hidden/)
  assert.match(css, /pointer-events: none/)
  assert.doesNotMatch(css, /\.dataset-grid-item \.dataset-grid-item__actions\s*\{[^}]*display:\s*none/s)
})

test('narrow touch tiles reserve a caption editor target and one overlay row', () => {
  const compact = css.match(/@media \(pointer: coarse\) \{\s*@container \(max-width: 136px\) \{([\s\S]*?)\n  \}\n\}/)?.[1]
  assert.ok(compact)
  assert.match(compact, /\.flex-1 \{ padding-inline: 2px/)
  assert.match(compact, /grid-cols-4 \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) minmax\(28px, 1\.4fr\)/)
  assert.match(compact, /caption-actions > button:last-child:has\(> svg\) \{ display: none/)
  assert.match(compact, /actions\.absolute\.top-1 \{[^}]*flex-wrap: nowrap/)
  assert.match(compact, /actions\.absolute\.top-1 > button \{[^}]*flex: 0 0 20px;[^}]*width: 20px;[^}]*min-width: 20px;[^}]*min-height: 20px/)
  assert.match(compact, /button:has\(> span\),[^{}]*:nth-child\(2 of button:not\(:has\(> \*\)\)\) \{\s*display: none/)
  assert.match(compact, /__select \{[^}]*min-width: 0;[^}]*min-height: 0/)
  assert.match(compact, /dataset-tile-badges \{\s*inset: 37px 2px 2px 26px/)
})
