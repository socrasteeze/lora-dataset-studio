import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('the Bank delete confirmation input and button share the guarded submit path', () => {
  const source = readFileSync(new URL('./DeleteRejectedDialog.jsx', import.meta.url), 'utf8')
  const form = source.match(/<form\b[\s\S]*?<\/form>/)?.[0]
  assert.ok(form)
  assert.match(form, /<form onSubmit=\{\(event\) => \{ event\.preventDefault\(\); run\(\) \}\}/)
  assert.match(form, /<input id="delete-rejected-confirm"[^>]*enterKeyHint="go"/)
  assert.match(form, /<button ref=\{cancelRef\} type="button"/)
  assert.match(form, /<button type="submit"\s+disabled=\{busy \|\| !armed \|\| !check\.ready \|\| block\.blocked\}/)
})
