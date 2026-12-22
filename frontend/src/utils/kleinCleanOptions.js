/* The 🧽 Klein clean's three dials — values, clamps and the sentences that describe
 * them — in ONE pure module, because they are offered on BOTH surfaces (the bank's
 * Level 3 panel and the dataset's Clean bar) and hand-copied wording is how two
 * surfaces of one product drift apart (CLAUDE.md).
 *
 * WHY THEY EXIST (2026-08-31). The clean sent "remove watermark" at 2 MP and wrote the
 * result back at the file's own size — three constants in the backend source, which is
 * not a place a user can look. The maintainer asked the obvious question ("we can't see
 * what is sent? we can't choose the output MP?"), and it is the right one: a user whose
 * mark survived had no dial to turn, and 2 MP was a decision nobody could revisit on a
 * card with room to spare.
 *
 * Every clamp here MIRRORS the backend (watermark_klein.clean_prompt / clean_max_mp /
 * clean_output_mode). The backend is the authority — it re-resolves whatever it is
 * given — so these exist to keep the screen from ever showing a value the pass would
 * silently change under the user. The published `caps.watermark_clean_*` are already
 * resolved by that same backend code, which is why reading them is the honest source.
 */

export const CLEAN_PROMPT_DEFAULT = 'remove watermark'
export const CLEAN_MAX_MP_DEFAULT = 2
export const CLEAN_MAX_MP_MIN = 0.5
export const CLEAN_MAX_MP_MAX = 4
export const CLEAN_OUTPUT_DEFAULT = 'original'

/* The offered sizes. Not a free number field: the useful range is narrow, the cost is
 * superlinear, and a slider would invite 3.7 MP — a value with no meaning that still
 * snaps to the 16-px latent stride on the way in. 2 is the shipped default and stays in
 * the middle so the list reads as "less / as before / more". */
export const CLEAN_MP_CHOICES = [1, 1.5, 2, 3, 4]
const CUSTOM_MP_CHOICES = [1, 1.25, 1.5, 2]

export const CLEAN_OUTPUT_MODES = [
  { id: 'original', label: 'Original Dimensions' },
  { id: 'render', label: 'Render Size' },
]

/** The prompt this install will really send. Blank means "the default" everywhere —
 *  in config.json, in the text box, and here — never "send nothing". */
export const cleanPromptText = (value) => {
  const text = typeof value === 'string' ? value.trim() : ''
  return text || CLEAN_PROMPT_DEFAULT
}

/** Clamp to the supported range.
 *
 *  Only a number or a numeric string is a value here; everything else is "the default",
 *  never a coercion. `Number()` is far too willing for this job — it turns `null`, `''`
 *  and `[]` into 0, which would clamp to the 0.5 MP FLOOR and hand somebody a mush
 *  render out of a missing setting, and it turns `true` into 1. Every one of those
 *  inputs is reachable: caps before the probe lands, a cleared config key, a
 *  hand-edited config.json. (Caught by kleinCleanOptions.test.js, not by review.) */
export const clampMaxMp = (value, custom = false) => {
  if (custom && value === 'native') return value
  if (typeof value !== 'number' && typeof value !== 'string') return CLEAN_MAX_MP_DEFAULT
  if (typeof value === 'string' && !value.trim()) return CLEAN_MAX_MP_DEFAULT
  const n = typeof value === 'string' ? Number(value.trim()) : value
  if (!Number.isFinite(n)) return CLEAN_MAX_MP_DEFAULT
  return Math.min(CLEAN_MAX_MP_MAX, Math.max(CLEAN_MAX_MP_MIN, n))
}

/** The choice to show as selected. A stored value the list does not offer (hand-edited
 *  config, or a future build) is kept rather than snapped, so the select never lies
 *  about what will run. */
export const maxMpChoices = (stored, custom = false) => {
  const value = clampMaxMp(stored, custom)
  const sizes = custom ? CUSTOM_MP_CHOICES : CLEAN_MP_CHOICES
  const choices = value === 'native' || sizes.includes(value)
    ? sizes
    : [...sizes, value].sort((a, b) => a - b)
  return custom ? ['native', ...choices] : choices
}

export const normalizeOutput = (value) => {
  const mode = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return CLEAN_OUTPUT_MODES.some((m) => m.id === mode) ? mode : CLEAN_OUTPUT_DEFAULT
}

export const formatMp = (value) => String(clampMaxMp(value, true))

export const customCleanNote = (caps) => {
  const cap = clampMaxMp(caps.watermark_clean_max_mp, true)
  const size = cap === 'native' ? 'native size' : `up to ${cap} MP`
  const output = normalizeOutput(caps.watermark_clean_output)
  return `. The custom workflow gets each image at ${size}. LDS replaces it at ${output} size and keeps the original for undo.`
}

export const outputNote = (value) => (normalizeOutput(value) === 'render'
  ? 'Render size can change file dimensions.'
  : '')

/** The prompt, quoted, for the engine tooltip and the panel. Short on purpose — it is
 *  appended to sentences that are already long. */
export const sentPromptLine = (value) => `Sent to Klein: “${cleanPromptText(value)}”`
