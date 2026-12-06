import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fieldClass } from '../src/components/common/controls.js'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')

const FLOW = [
  '../src/components/bank/PromoteDialog.jsx',
  '../src/components/bank/BankGroupPromoteDialog.jsx',
  '../src/components/dataset/FolderCategoryFields.jsx',
]

test('shared fields declare a 16px text size', () => {
  assert.match(fieldClass(), /\btext-base\b/)
})

test('promote-to-dataset controls use the shared 16px field style', () => {
  for (const rel of FLOW) {
    const src = read(rel)
    assert.doesNotMatch(src, /\bautoFocus\b/, `${rel} must not autofocus, which jumps the iOS visual viewport`)
    const fields = src.match(/<(input|select|textarea)\b/g) || []
    const styled = src.match(/\$\{fieldClass\(\)\} !text-base/g) || []
    assert.ok(fields.length > 0, `${rel} has no focusable fields`)
    assert.equal(
      styled.length,
      fields.length,
      `${rel} has ${fields.length} focusable fields and ${styled.length} shared 16px field styles`,
    )
  }
})
