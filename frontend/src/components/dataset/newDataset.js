/* Creating a dataset — the rule, in one place, testable.
 *
 * This lived inline in NewDatasetForm's JSX as a single boolean expression with a
 * comment claiming it "Mirrors the server rule EXACTLY". It did. The problem is
 * that a rule mirroring a server rule from inside a render function is a rule
 * nothing tests and nothing stops from drifting — and the moment a SECOND
 * creation surface appeared (⬆ Promote → 🆕 A new dataset, which creates the
 * dataset and promotes into it in one click) there were two copies of it.
 *
 * So it moved here, with the reasoning it used to carry:
 *
 *   name is ALWAYS required;
 *   trigger_word is required for character/concept — it is the token that
 *     summons them — but NOT for style, where the server keeps an internal
 *     `zsty_<id>` purely for run/LoRA filenames and the user never types it;
 *   a concept must state what the captions omit, because the inverted-caption
 *     logic has nothing to bind the trigger to otherwise.
 *
 * Server side: POST /api/dataset/create (`not name or (not trigger and kind !=
 * 'style')`) plus create_dataset's own `concept_desc required for a concept
 * dataset`.
 */

import { normalizeKindLabel } from './datasetKindSwitch.js';

/** Target models a new dataset can start on, shared by the Datasets form and
 *  ⬆ Promote → New dataset so the two lists cannot drift. [value, label],
 *  alphabetical by label. DEFAULT_TRAIN_TYPE is what the Datasets page form starts on. */
export const TRAIN_TYPE_OPTIONS = [
  ['anima', 'Anima (prose or booru tags)'],
  ['flux', 'FLUX.1 (prose captions)'],
  ['flux2klein', 'FLUX.2 Klein (prose captions)'],
  ['krea', 'Krea 2 (1-2 sentences)'],
  ['qwenimage21', 'Qwen-Image 2.1 (prose captions)'],
  ['sdxl', 'SDXL (booru-tag captions)'],
  ['zimage', 'Z-Image (prose captions)'],
];
export const DEFAULT_TRAIN_TYPE = 'anima';

/** May a dataset be created from these fields? Strict boolean.
 *
 *  The inline version evaluated to `''` for a blank name (`name.trim() && …`).
 *  Both consumers coerce, so nothing changes on screen — but a rule worth
 *  testing is worth asserting `false` against. */
export function canCreateDataset({ name, trigger, kind, conceptDesc } = {}) {
  const k = normalizeKindLabel(kind);
  if (!String(name || '').trim()) return false;
  if (k === 'concept' && !String(conceptDesc || '').trim()) return false;
  // Style is the exemption, not an oversight: its token is internal.
  if (k !== 'style' && !String(trigger || '').trim()) return false;
  return true;
}
