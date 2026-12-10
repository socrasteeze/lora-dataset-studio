import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const lightbox = readFileSync(new URL('./BankReviewLightbox.jsx', import.meta.url), 'utf8')
const sheet = readFileSync(new URL('./BankImproveSheet.jsx', import.meta.url), 'utf8')

test('Bank Review mounts the improve sheet and guards the E shortcut', () => {
  assert.match(lightbox, /import BankImproveSheet from '\.\/BankImproveSheet\.jsx'/)
  assert.match(lightbox, /\{improveOpen && <BankImproveSheet/)
  assert.match(lightbox, /if \(maskId != null \|\| improveOpen \|\| pluginLayer/)
  assert.match(lightbox, /ownsTypedKeys\(e.target\)\) return[\s\S]*e.key\?\.toLowerCase\(\) === 'm'[\s\S]*e.key\?\.toLowerCase\(\) === 'e'/)
  assert.match(lightbox, /title="Edit \/ Improve \(E\)" aria-keyshortcuts="E"/)
  assert.match(lightbox, /Edit \/ Improve\{shortcut\('E'\)\}/)
})

test('the optional mask and improve buttons share a grid and sizing', () => {
  const row = lightbox.match(/<div className="grid grid-flow-col auto-cols-fr gap-2">\s*\{canEditMask\(img\) && \(([\s\S]*?)<\/div>/)?.[1]
  assert.ok(row)
  assert.match(row, /shortcut\('M'\)[\s\S]*\)\}\s*<button[\s\S]*shortcut\('E'\)/)
  assert.equal([...row.matchAll(/\$\{EDIT_BUTTON\}[^`]+\bpx-3\b/g)].length, 2)
  assert.match(lightbox, /const EDIT_BUTTON = '[^']*min-h-11[^']*whitespace-nowrap/)
})

test('the sheet uses a portal above Review and a phone-sized prompt field', () => {
  assert.match(sheet, /createPortal\([\s\S]*z-\[9997\][\s\S]*document.body/)
  assert.match(sheet, /<textarea autoFocus[\s\S]*text-base/)
  assert.match(sheet, /grid grid-flow-col auto-cols-fr gap-2[\s\S]*className=\{BUTTON\}>Cancel[\s\S]*className=\{BUTTON\}>Send/)
})
