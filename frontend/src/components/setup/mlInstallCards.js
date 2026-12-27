import { contributions } from '../../plugins/registry.js'

/** The optional ML helpers Setup offers as one-click installs — as DATA.
 *
 * Extracted from SetupPage.jsx for one reason: the capability strips around the
 * app end their "✗ missing" lines with "→ Install … from Setup", and nothing
 * used to guarantee Setup actually OFFERED that install. The video lane shipped
 * whole with both of its extras reachable only through the API — the strip
 * pointed users at a page with no button (found by the first real user, the
 * day the wave landed). JSX does not execute under the bare `node --test`
 * suite, so the promise is only testable if the list lives in a plain module;
 * Core and plugin tests pin each strip hint to its enabled install card.
 *
 * `action` is the backend install action (setup_installer.INSTALL_ACTIONS),
 * `cap` the /api/capabilities key that turns the card's badge green — or an
 * ARRAY of keys when one action installs several pieces that fail apart (the
 * video card ships PyAV *and* a bundled ffmpeg; see cardInstalled below).
 */
export const ML_INSTALL_CARDS = [
  { action: 'face_scoring', cap: 'face_scoring', icon: '🎭', title: 'Face Similarity',
    body: 'Ranks matches without deleting images.' },
  { action: 'masks', cap: 'masks', icon: '🧍', title: 'Person Masks',
    body: 'Reduces background weight during training.' },
  { action: 'watermark_inpaint', cap: 'watermark_inpaint', icon: '🧽', title: 'Watermark Inpainting',
    body: 'Without LaMa, cleanup skips off-center marks.' },
  { action: 'bank_scoring', cap: 'bank_scoring', icon: '✨', title: 'Bank Scoring',
    body: 'Required for aesthetic, NSFW and style scores.' },
  { action: 'bank_siglip2', cap: 'bank_siglip2', icon: '🧠',
    title: 'SigLIP 2 (Optional)',
    body: 'Downloads about 1.5 GB. Keeps the current scoring environment.' },
  // The only card whose install has TWO halves (pip + a ~400 MB model
  // download), which is why its ✓/✗ can disagree with "pip succeeded" and
  // why detailKey points at the server's own explanation rather than a fixed
  // string here.
  { action: 'wd14', cap: 'wd14', icon: '🔖', title: 'Image Tagging (WD14)',
    detailKey: 'wd14_detail',
    body: 'Downloads about 400 MB. Tags stay separate from captions.' },
  { action: 'watermark_detect', cap: 'watermark_detect', icon: '🚩',
    title: 'Watermark Detector',
    body: 'Downloads about 0.9 GB. Detection runs without Ollama.' },


  { action: 'video_text', cap: 'video_text', icon: '🔳',
    title: 'Burned-In Text',
    body: 'CPU only. Without OCR, Safe Zone checks letterbox bands only.' },

]

/** The capability keys a card's install is responsible for, always as a list. */
export function cardCaps(card) {
  return Array.isArray(card.cap) ? card.cap : [card.cap]
}

/** True only when EVERY piece the card installs is present.
 *
 *  One action, one badge — but not one probe. `video` installs PyAV and a
 *  bundled ffmpeg, and capabilities.probe_video() reports them apart because
 *  they fail apart: imageio-ffmpeg hands back a path whether or not its binary
 *  download finished, so decoding can be green on a machine with no encoder.
 *  Reading only the first key badged that machine "✓ Installed" while the Video
 *  bank could not cut a clip — and hid the ↻ Reinstall that fixes it behind a
 *  green tick.
 */
export function cardInstalled(card, caps) {
  const c = caps || {}
  return cardCaps(card).every((k) => !!c[k])
}

/** Plugin preparation can read all active offers; the LDS wizard requests core only. */
export function mlInstallCards({ includePlugins = true } = {}) {
  const cards = ML_INSTALL_CARDS.slice()
  if (!includePlugins) return cards
  for (const item of contributions('setup.step').flatMap((step) => step.mlCards || [])) {
    const before = cards.findIndex((card) => card.action === item.before)
    cards.splice(before < 0 ? cards.length : before, 0, item)
  }
  return cards
}
