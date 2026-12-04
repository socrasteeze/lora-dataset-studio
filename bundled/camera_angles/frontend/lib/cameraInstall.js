// 📷 Camera angles — what the plugin contributes to the Setup screen: the
// one-click plan, the labels, the counted capability row and the install-menu
// rows. Pure module: the core's `setup.step` slot calls `rows(caps)` and
// `catalog(caps)` (src/hooks/useSetupSteps.js), the card calls the plan.
import {
  COMFYUI_OFF_NOTE, COMFYUI_WAITING_TOPIC, brokenOrMissing,
} from '@lds/plugin-sdk/setup'

// The encoder and official VAE use Test Studio’s Setup actions.
export const CAMERA_INSTALL_ORDER = [
  'camera_model', 'camera_lora', 'studio_qwenimage21_text_encoder', 'studio_qwenimage21_vae',
]

export const CAMERA_ACTION_LABELS = {
  camera_model: 'Qwen-Image-2.1 Model',
  camera_lora: 'QMA Camera LoRA',
  studio_qwenimage21_text_encoder: 'Qwen3-VL Encoder',
  studio_qwenimage21_vae: 'Qwen-Image-2.1 VAE',
}

const DIR_HINT = 'Set the ComfyUI folder in Setup.'

export function cameraInstallPlan(caps) {
  const cu = (caps || {}).comfyui || {}
  if (!cu.dir_valid) return []
  const missing = brokenOrMissing(cu.camera_missing, cu.camera_invalid)
  return CAMERA_INSTALL_ORDER.filter((a) => missing.includes(a))
}

/** The counted capability row. Same counting rule as Krea, for the same
 *  reason: the verb ships to every install that has this plugin, so a machine
 *  without the weights must read "not ready, here is the install" — never a
 *  shorter list that certifies completeness by omission. `camera_ready` is
 *  asset-only (no node pack, no per-run process), so unlike the two engines
 *  there is no restart state — just installed or not, plus the shared
 *  "ComfyUI is off" note. */
export function cameraSetupRows(caps) {
  const c = caps || {}
  const cu = c.comfyui || {}
  const comfyOff = !!cu.dir_valid && !cu.reachable
  const missing = Array.isArray(cu.camera_missing) && cu.camera_missing.length
  return [{
    label: '📷 Camera angles (local)',
    what: 'Re-shoots a picture from another viewpoint, in your ComfyUI',
    ok: !!cu.camera_ready,
    topic: 'setup-camera-install', waitingTopic: COMFYUI_WAITING_TOPIC,
    ...(!cu.camera_ready && !missing && comfyOff ? { pending: true, note: COMFYUI_OFF_NOTE } : {}),
  }]
}

export function cameraCatalogItems(caps) {
  const cu = ((caps || {}).comfyui) || {}
  const dirValid = !!cu.dir_valid
  const missing = Array.isArray(cu.camera_missing) ? cu.camera_missing : []
  return CAMERA_INSTALL_ORDER.map((action) => ({
    action, label: CAMERA_ACTION_LABELS[action],
    present: dirValid && !missing.includes(action),
    available: dirValid, hint: dirValid ? '' : DIR_HINT,
  }))
}
