/**
 * ✨ Upscale & improve offers the SAME dials on both surfaces.
 *
 * The repo's standing rule is full parity between Bank and Dataset — the dials,
 * the launch window and the counts, not just the pass underneath. Improve had
 * drifted the other way for months and this wave widened it by one notch: the
 * dataset/gallery window gained the preset's LoRA strengths while the bank's
 * pass still answered "the improve instruction (Settings ▸ Engines)" — a list of
 * things it obeys and a pointer somewhere else to change them.
 *
 * It is the SAME pass, which is what makes the divergence indefensible rather
 * than merely untidy: image_bank_service._improve_job enqueues through the
 * dataset's own _enqueue_improve / _improve_enqueue_profile, so a bank improve
 * reads the very same instruction, preset, strengths and output size.
 *
 * Ported with the maintainer's explicit sign-off (2026-09-01), which his own
 * rule requires for any difference between the two surfaces.
 */
import assert from 'node:assert/strict'
import test from 'node:test'

import { readSource } from './support/readSource.mjs'

/** Every surface that lets someone START an improve, and how it mounts the
 *  shared panel. A new one must be added here — that is the point of the list. */
const SURFACES = [
  { file: 'src/components/shared/ImproveModal.jsx',
    what: 'the ✨ window opened from any lightbox (gallery, canvas, studio, dataset)' },
  { file: 'src/components/dataset/DatasetGrid.jsx',
    what: "the dataset's bulk toolbar, which improves a whole selection" },
  { file: 'src/components/bank/BankEditPanel.jsx',
    what: "the bank's ✨ launch window (PassDialog), a batch over a whole bank" },
]

for (const { file, what } of SURFACES) {
  test(`${file} carries the improve dials — ${what}`, () => {
    const src = readSource(file)
    assert.match(src, /import KleinImproveNote/,
      'the panel is shared, never restated: one instruction, one preset, one truth')
    assert.match(src, /<KleinImproveNote\b/)
  })
}

test('the bank mounts them Klein-only, and inside the launch window', () => {
  const src = readSource('src/components/bank/BankEditPanel.jsx')
  // SeedVR2 is a restoration: no instruction, no LoRA chain. Offering the dials
  // beside it would name settings that run cannot use.
  assert.match(src, /\{kleinPicked && <KleinImproveNote/)
  // In the dialog's per-run block, not loose under the panel — that block is
  // where every other pass puts what belongs to THIS run.
  const dialog = src.split('<PassDialog passId="improve"')[1]
  assert.ok(dialog, 'the improve PassDialog is gone')
  assert.match(dialog.split('</PassDialog>')[0], /<KleinImproveNote/)
})

test('the bank settles shared Klein settings before submitting', () => {
  const bank = readSource('src/components/bank/BankEditPanel.jsx')
  const launch = bank.split('const launchImprove =')[1].split('const undo =')[0]
  assert.match(launch, /if \(kleinPicked\)[\s\S]*flushImproveSettings\(\)[\s\S]*await whenImproveSettingsSettled\(\)[\s\S]*await postJson/)
})

test('Klein finishing resets use the visible field names', () => {
  const card = readSource('../bundled/image_upscale/frontend/panels/ImproveFinishCard.jsx')
  for (const [id, field] of [['colour-match', 'colour_match'], ['sharpen', 'sharpen'],
    ['grain', 'grain'], ['grain-sat', 'grain_saturation']]) {
    const label = card.match(new RegExp(`<label htmlFor="improve-${id}"[^>]*>\\s*([^<]+?) \\(\\{`))
    const reset = card.match(new RegExp(`<ResetToDefault label="([^"]+)" section="improve"\\s+field="${field}"`))
    assert.ok(label, `${id}: no visible label text`)
    assert.equal(reset?.[1], label[1].trim(), `${id}: reset label differs from the field label`)
  }
})
