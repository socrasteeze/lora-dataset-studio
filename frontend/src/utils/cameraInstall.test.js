/* 📷 Camera angles — the one-click install, front-end side.

   The gap this pins shut is the one the Krea rows already document: an engine
   whose weights install through the 409 but appear NOWHERE on the screen where
   the user decides they are done. Every surface below existed for Klein, Krea
   and SeedVR2 and not for this lane until now — the plan, the catalog rows,
   the labels, and the counted capability. */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  INSTALL_ALL_ACTION_LABELS,
  deriveCapabilitySummary, installAllPlan, installCatalog,
} from '../hooks/useSetupSteps.js';
import { CAMERA_INSTALL_ORDER, CAMERA_ACTION_LABELS, cameraInstallPlan } from '../../../bundled/camera_angles/frontend/lib/cameraInstall.js';
import cameraDescriptor from '../../../bundled/camera_angles/frontend/index.js';
import { setEnabled } from '../plugins/registry.js';
import { installRuntimeHost } from '../../tests/support/runtimeHost.mjs';
import { registerBundledDescriptor } from '../../tests/support/bundledDescriptors.mjs';

test.beforeEach(t => {
  installRuntimeHost(t);
  assert.equal(registerBundledDescriptor(cameraDescriptor), true);
  setEnabled(['camera_angles']);
});

const caps = (comfyui) => ({ comfyui });

test('the camera button queues only the missing weights, in the backend order', () => {
  assert.deepEqual(
    cameraInstallPlan(caps({ dir_valid: true,
      camera_missing: ['camera_lora', 'studio_qwenimage21_vae'] })),
    ['camera_lora', 'studio_qwenimage21_vae'],
  );
  // Someone who placed everything by hand sees an empty plan, not a second
  // re-download.
  assert.deepEqual(
    cameraInstallPlan(caps({ dir_valid: true, camera_missing: [] })), []);
  // No validated ComfyUI folder → no plan, never a guessed path.
  assert.deepEqual(
    cameraInstallPlan(caps({ dir_valid: false, camera_missing: ['camera_model'] })), []);
});

test('Camera uses the Test Studio encoder and VAE actions', () => {
  assert.deepEqual(CAMERA_INSTALL_ORDER, [
    'camera_model', 'camera_lora', 'studio_qwenimage21_text_encoder', 'studio_qwenimage21_vae',
  ]);
});

test('every queued action has a human label', () => {
  for (const a of CAMERA_INSTALL_ORDER) {
    assert.ok(CAMERA_ACTION_LABELS[a] || INSTALL_ALL_ACTION_LABELS[a], `no label for ${a}`);
  }
});

test('"Install everything" never silently pulls the camera engine', () => {
  const plan = installAllPlan({ comfyui: {
    dir_valid: true,
    klein_missing: [], camera_missing: ['camera_model', 'camera_lora'],
  } });
  assert.ok(!plan.some((a) => a.startsWith('camera_')), plan.join(','));
});

test('the install menu lists every camera weight with its live state', () => {
  const rows = installCatalog(caps({
    dir_valid: true, camera_missing: ['camera_lora'], klein_missing: [], krea_missing: [],
  }));
  const byAction = Object.fromEntries(rows.map((r) => [r.action, r]));
  for (const a of CAMERA_INSTALL_ORDER) {
    assert.ok(byAction[a], `no install row for ${a}`);
    assert.ok(byAction[a].available, `${a} not installable with a valid dir`);
  }
  assert.equal(byAction.camera_lora.present, false, 'a missing weight must read ✗');
  assert.equal(byAction.camera_model.present, true);
  assert.equal(rows.filter((r) => r.action === 'studio_qwenimage21_vae').length, 1);
});

test('camera angles is a counted capability, never dropped from the total', () => {
  // The certification bug, third verse: "N of N ready" on a machine missing a
  // whole lane is worse than a red row.
  const summary = deriveCapabilitySummary({
    comfyui: { dir_valid: true, camera_ready: false, camera_missing: ['camera_model'] },
  });
  const row = summary.find((r) => r.label.includes('Camera angles'));
  assert.ok(row, 'camera angles missing from the readiness list');
  assert.equal(row.ok, false);
  const ready = deriveCapabilitySummary({
    comfyui: { dir_valid: true, camera_ready: true, camera_missing: [] },
  }).find((r) => r.label.includes('Camera angles'));
  assert.equal(ready.ok, true);
});

test('the Camera owner can be absent without removing the shared VAE', () => {
  setEnabled([]);
  const state = caps({ dir_valid: true, camera_missing: [], krea_missing: [] });
  const rows = installCatalog(state);
  assert.equal(rows.some(row => row.action.startsWith('camera_')), false);
  assert.equal(rows.filter(row => row.action === 'krea_vae').length, 1);
  assert.equal(deriveCapabilitySummary(state).some(row => row.label.includes('Camera angles')), false);
});
