/* 📷 Camera angles — the LANE: the prompt grammar, the selection model,
 * the refusals, the cost arithmetic and the wording. The VOCABULARY (pose
 * tables, ids, labels, the derivation kind) is the SDK's camera-data module: rows carrying a pose exist in every
 * database whether this plugin is enabled or not.
 *
 * Pure module, no JSX — node --test runs it (bundled/camera_angles/tests).
 * ⚠️ TRIGGER and the tokens mirror lds_camera_angles/camera_angles.py
 * character for character; cameraCatalogContract.test.js reads both.
 */
import {
  AZIMUTHS, DISTANCES, ELEVATIONS, POSE_COUNT, isCameraView, poseId,
} from '@lds/plugin-sdk/camera-data'

// Re-exported so the panels import the whole vocabulary from one place.
export {
  AZIMUTHS, CAMERA_ANGLE, DISTANCES, ELEVATIONS, POSE_COUNT, REFERENCE_POSE, isCameraView,
  parsePose, poseId, poseLabel,
} from '@lds/plugin-sdk/camera-data'

const byId = (list) => Object.fromEntries(list.map((e) => [e.id, e]))
const AZ = byId(AZIMUTHS)
const EL = byId(ELEVATIONS)
const DI = byId(DISTANCES)

export const TRIGGER = '<qma>'
export const MAX_VIEWS = POSE_COUNT
export { LONG_RUN_STEPS, costSentence, isLongRun } from '@lds/plugin-sdk/camera-data'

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
