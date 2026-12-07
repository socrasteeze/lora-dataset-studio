// Model summaries remain on the existing generation and inpaint surfaces.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('Settings offers the enhancement LoRA picker and its focus target', () => {
  const engines = read('../settings/EnginesSection.jsx');
  const row = engines.match(/\{ key: 'klein-model-enhancement_lora'[^}]+\}/)?.[0] || '';
  assert.match(row, /cfg: 'enhancement_lora', slot: 'enhancement_lora', pick: 'klein_enhancement_lora'/);
  assert.doesNotMatch(row, /hint:/);
  assert.match(engines, /const scan = useModelFiles\(pick\)/);
  assert.match(read('../../help/helpRegistry.js'),
    /setting\('klein\.enhancement_lora', 'engines', 'klein-model-enhancement_lora'/);
});

// file → whether that surface also lets the model be CHOSEN (it has a dataset).
const SURFACES = {
  '../dataset/VariationCatalog.jsx': true,      // Klein generation
  '../dataset/ReferenceEditModal.jsx': true,    // local reference edit
  '../dataset/DatasetWorkspace.jsx': true,      // 🧽 Clean, bulk
  '../dataset/WatermarkReviewLightbox.jsx': true,  // 🧽 Clean, one image
  '../bank/BankWatermarkPanel.jsx': false,      // bank inpaint — naming only
};

for (const [file, scoped] of Object.entries(SURFACES)) {
  test(`${file} names the Klein model it will run on`, () => {
    const src = read(file);
    assert.match(src, /import (?:\{ KleinModelSetting \}|KleinModelSetting) from/,
      'the surface no longer imports the shared model line');
    assert.match(src, /<KleinModelSetting\b/);
    if (scoped) {
      // Dataset-scoped: the line names the DATASET's model and can change it.
      assert.match(src, /<KleinModelSetting datasetId=/);
    } else {
      // Bank: there is no dataset to inherit from, and adding a picker here
      // would be a second place to choose a model for the same UNETLoader.
      assert.doesNotMatch(src, /<KleinModelSetting[^>]*datasetId=/);
    }
  });
}

test('dataset improve still offers its model picker without the summary', () => {
  const note = read('../../../../bundled/image_upscale/frontend/panels/KleinImproveNote.jsx');
  assert.match(note, /datasetId != null && <KleinModelSetting datasetId=\{datasetId\} hideSummary/);
  const model = read('./KleinModelSetting.jsx');
  assert.match(model, /hideSummary \? null : modelLine\(state\)/);
  assert.match(model, /canChoose &&/);
});

test('the dead per-browser picker is gone, not merely unused', () => {
  // Last writer of editPage_flux2KleinModel_v1. Nothing imported it once the
  // choice moved onto the dataset; a component that still WRITES a key the app
  // now only reads as a legacy suggestion is a trap for the next reader.
  assert.equal(fs.existsSync(new URL('./Flux2KleinModelPicker.jsx', import.meta.url)),
    false);
});
