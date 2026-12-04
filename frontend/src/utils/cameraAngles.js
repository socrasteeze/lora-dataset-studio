// Stable pose labels and QMA prompts for stored Camera views.
export const TRIGGER = '<qma>'

/** Where the camera stands. `degrees` is what the dial draws; 0° is the
 *  reference photo's own viewpoint, not a compass bearing. */
export const AZIMUTHS = [
  { id: 'front', degrees: 0, token: 'front view', label: 'Front' },
  { id: 'front_right', degrees: 45, token: 'front-right quarter view', label: 'Front-right' },
  { id: 'right', degrees: 90, token: 'right side view', label: 'Right side' },
  { id: 'back_right', degrees: 135, token: 'back-right quarter view', label: 'Back-right' },
  { id: 'back', degrees: 180, token: 'back view', label: 'Back' },
  { id: 'back_left', degrees: 225, token: 'back-left quarter view', label: 'Back-left' },
  { id: 'left', degrees: 270, token: 'left side view', label: 'Left side' },
  { id: 'front_left', degrees: 315, token: 'front-left quarter view', label: 'Front-left' },
]

/** How high the camera is. Ordered low → high, the way the ladder is drawn. */
export const ELEVATIONS = [
  { id: 'low', degrees: -30, token: 'low-angle shot', label: 'Low', hint: 'from below' },
  { id: 'eye', degrees: 0, token: 'eye-level shot', label: 'Eye level', hint: 'level with the subject' },
  { id: 'elevated', degrees: 30, token: 'elevated shot', label: 'Elevated', hint: 'slightly above' },
  { id: 'high', degrees: 60, token: 'high-angle shot', label: 'High', hint: 'looking down' },
]

/** How far the camera is. */
export const DISTANCES = [
  { id: 'close', factor: 0.6, token: 'close-up', label: 'Close-up' },
  { id: 'medium', factor: 1.0, token: 'medium shot', label: 'Medium' },
  { id: 'wide', factor: 1.8, token: 'wide shot', label: 'Wide' },
]

/** What the picture is assumed to already be. The dial lights this ring as
 *  "you are here"; picking it is allowed (it is the control that proves the
 *  lane works) and simply says what it is. */
export const REFERENCE_POSE = 'front/eye/medium'

/** Every pose that exists: 8 azimuths × 4 heights × 3 distances. */
export const POSE_COUNT = 96

export const MAX_VIEWS = POSE_COUNT
export { LONG_RUN_STEPS, costSentence, isLongRun } from '@lds/plugin-sdk/camera-data'

export const CAMERA_ANGLE = 'camera_angle'

/** True when this row IS a camera view produced by the lane. */
export const isCameraView = (img) => img?.derivation_kind === CAMERA_ANGLE

export const poseId = (azimuth, elevation, distance) => `${azimuth}/${elevation}/${distance}`

const byId = (list) => Object.fromEntries(list.map((e) => [e.id, e]))
const AZ = byId(AZIMUTHS)
const EL = byId(ELEVATIONS)
const DI = byId(DISTANCES)

/** `'right/low/medium'` → `{azimuth, elevation, distance}`, or null.
 *  Null rather than a throw for anything malformed: this parses values that
 *  arrive from the server and from old rows, and a tile with an unreadable
 *  pose should render without a label, not crash the grid. */
export function parsePose(value) {
  if (typeof value !== 'string') return null
  const parts = value.split('/')
  // Exactly three, like the Python side: destructuring alone would accept
  // 'right/low/wide/extra' and quietly label a row from a string the server
  // would have refused.
  if (parts.length !== 3) return null
  const [a, e, d] = parts
  if (!AZ[a] || !EL[e] || !DI[d]) return null
  return { azimuth: a, elevation: e, distance: d }
}

/** The label a tile shows under a camera view. Null when unreadable. */
export function poseLabel(value) {
  const p = parsePose(value)
  if (!p) return null
  return `${AZ[p.azimuth].label} · ${EL[p.elevation].label} · ${DI[p.distance].label}`
}

/** The prompt one pose sends, in the LoRA's published grammar. Shown in the
 *  picker so what leaves the app is never a mystery. */
export function posePrompt(azimuth, elevation, distance) {
  if (!AZ[azimuth] || !EL[elevation] || !DI[distance]) return null
  return `${TRIGGER} ${AZ[azimuth].token} ${EL[elevation].token} ${DI[distance].token}`
}

/**
 * The selection model: the user picks AXES, and the views are their product.
 *
 * Ninety-six checkboxes would be a worse screen and a worse mental model —
 * someone covering a subject wants "all eight sides at eye level", which is one
 * gesture on an axis and eight on a grid. The product is also what makes the
 * cost legible: the count moves as an axis is toggled, before anything is spent.
 *
 * Order is deliberate: elevation outer, azimuth inner. A run therefore walks
 * all the way around the subject at one height before changing height, so an
 * interrupted run leaves a COMPLETE ring rather than a scattered handful — and
 * a complete ring is the thing that is actually useful as training data.
 */
export function posesFor({ azimuths = [], elevations = [], distances = [] }) {
  const out = []
  for (const d of DISTANCES) {
    if (!distances.includes(d.id)) continue
    for (const e of ELEVATIONS) {
      if (!elevations.includes(e.id)) continue
      for (const a of AZIMUTHS) {
        if (!azimuths.includes(a.id)) continue
        out.push(poseId(a.id, e.id, d.id))
      }
    }
  }
  return out
}

/**
 * Why this selection cannot be sent, or null when it can.
 *
 * Worded as the backend refuses (camera_angles.NO_VIEWS_PICKED /
 * TOO_MANY_VIEWS), so the screen explains itself BEFORE the click instead of
 * surfacing a 400 after it. A REASON rather than a boolean is what lets the
 * button be shown disabled with the reason attached.
 */
export function selectionRefusal(selection) {
  const poses = posesFor(selection)
  if (!poses.length) return 'pick at least one camera position'
  // Nothing else is refused. Length is a COST, not an error, and the footer
  // states it before the click.
  return null
}

/** Why 📷 cannot be offered for this picture, or null when it can. Mirrors the
 *  server guards (camera_angles.ALREADY_DERIVED / SOURCE_NOT_DONE). */
export function cameraRefusal(img) {
  if (!img || !Number.isInteger(Number(img.id))) {
    return 'This picture has no library entry to re-shoot.'
  }
  if (isCameraView(img)) {
    // A view of a view re-invents what the first pass already invented, and
    // sells the result as a photograph of the original scene.
    return 'A camera view cannot itself be re-shot from another angle.'
  }
  // ✨ An improve result IS allowed, deliberately. It is the same scene from the
  // same viewpoint, only cleaner — the best source this lane can be handed, not
  // a compounded guess. This used to refuse every derived row, and one look at a
  // real library settled it: the newest six tiles were all improve results, so
  // the verb was greyed out on exactly the pictures people keep.
  if (img.status && img.status !== 'done') return 'This image is still rendering.'
  return null
}

/** Why 📷 cannot be offered for THIS dataset image, or null when it can.
 *
 *  The dataset's own statuses, not the gallery's: a row here is keep / pending
 *  / reject / failed, and what qualifies it as a source is having its FILE —
 *  a pending row still rendering has none, a failed one never got one. An
 *  import qualifies (a real photo is the best source there is) and so does an
 *  ✨ improve result; only a camera view is refused, for the compounding
 *  reason the backend states. */
export function datasetCameraRefusal(img) {
  if (!img || !Number.isInteger(Number(img.id))) {
    return 'This picture has no dataset entry to re-shoot.'
  }
  if (isCameraView(img)) {
    return 'A camera view cannot itself be re-shot from another angle.'
  }
  if (!img.filename) return 'This image has no file yet.'
  return null
}

export function datasetCameraLaunchMessage(queued) {
  return cameraLaunchMessage(queued) + '. Results go to pending candidates.'
}

export function cameraLaunchMessage(queued) {
  return `${queued} camera view${queued === 1 ? '' : 's'} queued`
}
