import assert from 'node:assert/strict'
import test from 'node:test'
import { Children } from 'react'
import { render } from './support/mountJsx.mjs'
import { readSource } from './support/readSource.mjs'

const { default: BankReviewLightbox } = await import('../src/components/bank/BankReviewLightbox.jsx')
const { default: CropModal } = await import('../src/components/dataset/CropModal.jsx')

function ratioLabels(markup) {
  const group = markup.match(/aria-label="Crop aspect ratio"[^>]*>(.*?)<\/div>/s)[1]
  return [...group.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map((match) => match[1])
}

function review(watermarkState) {
  return render(BankReviewLightbox, {
    bankId: 7, ids: [1], onClose: () => {},
    seedImages: [{ id: 1, name: 'Demo', status: 'pending', width: 400, height: 600,
      flags: [], watermark_state: watermarkState }],
  })
}

test('Review starts with the normal controls and compact crop tools', () => {
  const markup = review('unchecked')
  assert.match(markup, /<button[^>]*>Trim borders<\/button><button[^>]*disabled=""[^>]*>Dup &amp; Crop<\/button>/)
  assert.match(markup, /Back<kbd[^>]*>↓<\/kbd>/)
  assert.match(markup, /✕ Reject[\s\S]*⏭ Skip[\s\S]*✓ Keep/)
  assert.match(markup, /aria-label="Crop aspect ratio"/)
  assert.match(markup, />Auto-Crop<\/button>/)
  assert.match(markup, /<select[^>]*text-base/)
  assert.match(markup, /type="number"[^>]*text-base/)
  assert.deepEqual(ratioLabels(markup), ['Free', '1:1', '3:4', '2:3', '9:16', 'Flip'])
  assert.match(markup, /<button[^>]*disabled=""[^>]*>Flip<\/button>/)
  assert.doesNotMatch(markup, />Ratio</)
  assert.doesNotMatch(markup, /Crop \(C\)|>Cancel<\/button>|aria-label="Crop image"|Confidence is uncalibrated|Auto-Crop saves immediately/)
})

test('standalone crop shows the active landscape label and hides presets when locked', () => {
  const markup = render(CropModal, { defaultAspect: 4 / 3 })
  assert.deepEqual(ratioLabels(markup), ['Free', '1:1', '4:3', '2:3', '9:16', 'Flip'])
  assert.match(markup, /<button[^>]*aria-pressed="true"[^>]*>4:3<\/button>/)
  assert.doesNotMatch(markup, />Ratio</)
  assert.doesNotMatch(render(CropModal, { lockSquare: true }), /Crop aspect ratio|>Flip</)
})

test('drawing switches to four equal action buttons and Cancel restores review', () => {
  const reviewSource = readSource('src/components/bank/BankReviewLightbox.jsx')
  const editorSource = readSource('src/components/dataset/CropModal.jsx')
  const row = reviewSource.match(/\{hasSelection && <div ([\s\S]*?)<\/div>\}/)[1]
  assert.match(row, /\bgrid grid-cols-4 gap-2\b/)
  assert.deepEqual([...row.matchAll(/\$\{EDIT_BUTTON\}[^>]*>([^<]+)<\/button>/g)]
    .map((match) => match[1]), ['Reject', 'Cancel', 'Crop', 'Keep'])
  assert.match(reviewSource, /EDIT_BUTTON = '[^']*min-h-11[^']*whitespace-nowrap/)
  assert.match(reviewSource, /inert=\{hasSelection\}[^\n]*hasSelection \? 'invisible'/)
  assert.match(row, /onClick=\{cancel\}/)
  assert.match(editorSource, /if \(inline\) \{\s*clearDrag\(\);\s*setBox\(null\)/)
  assert.match(editorSource, /renderActions\?\.\(\{ hasSelection, busy, cancel, confirm \}\)/)
  assert.match(editorSource, /if \(firstMove\) setBox\(drag\.latest\)/)
  assert.match(editorSource, /touch-none select-none/)
  assert.match(editorSource, /setPointerCapture\(e\.pointerId\)/)
})

test('Dup & Crop copies first, crops the same image and then keeps it', async (t) => {
  const box = { x: 5, y: 10, w: 120, h: 80 }
  const calls = []
  let click
  function CaptureActions() {
    const popup = BankReviewLightbox({ bankId: 7, ids: [1], onDuplicated: () => calls.push('refresh') })
    const editor = Children.toArray(popup.props.children).find(child => child.props?.renderActions)
    const actions = editor.props.renderActions({ hasSelection: true, busy: false, confirm: action => action(box) })
    const block = Children.toArray(actions.props.children).at(-1)
    const [, row, grid] = Children.toArray(block.props.children)
    assert.equal(row.props.className, 'grid grid-cols-2 gap-2')
    assert.ok(!block.props.inert && !row.props.inert)
    const buttons = Children.toArray(row.props.children)
    assert.deepEqual(buttons.map(button => button.props.children), ['Trim borders', 'Dup & Crop'])
    assert.equal(buttons[1].props.className, buttons[0].props.className)
    assert.equal(buttons[1].props.disabled, false)
    const cropRow = Children.toArray(grid.props.children).at(-1)
    assert.deepEqual(Children.map(cropRow.props.children, button => button.props.children),
      ['Reject', 'Cancel', 'Crop', 'Keep'])
    click = buttons[1].props.onClick
    return null
  }
  render(CaptureActions)
  globalThis.document = { cookie: '', querySelector: () => null }
  t.after(() => { delete globalThis.document })
  let fail
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, JSON.parse(options.body)])
    if (fail && url.endsWith(fail)) return Response.json({ ok: false, error: 'Blocked' })
    return Response.json({ ok: true, id: 2 })
  })
  const duplicate = ['/api/bank/7/image/1/duplicate', {}]
  const crop = ['/api/bank/7/image/1/crop', box]
  await click()
  assert.deepEqual(calls, [duplicate, crop, ['/api/bank/7/images/status', { ids: [1], status: 'keep' }], 'refresh'])
  calls.length = 0
  fail = '/duplicate'
  await assert.rejects(click(), /Blocked/)
  assert.deepEqual(calls, [duplicate])
  calls.length = 0
  fail = '/crop'
  await assert.rejects(click(), /Blocked/)
  assert.deepEqual(calls, [duplicate, crop, 'refresh'])
})

test('unscanned and cleared images offer a visible mask action', () => {
  for (const state of ['unchecked', 'none']) {
    const markup = review(state)
    assert.match(markup, /Mark a watermark/)
    assert.match(markup, /title="Edit watermark mask \(M\)"/)
    assert.match(markup, /Mark a watermark<kbd[^>]*>M<\/kbd>/)
  }
})

test('a detected watermark offers editing, while a cleaned image has no mask action', () => {
  assert.match(review('detected'), /Edit mask/)
  assert.doesNotMatch(review('cleaned'), /Edit watermark mask|Edit mask|Mark a watermark/)
})
