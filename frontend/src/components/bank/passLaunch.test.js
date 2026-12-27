import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { attemptModalSubmit } from '../../utils/submitOutcome.js';
import { passLaunchDisabledReason, passScopeStatuses } from './bankPassScope.js';

// Exercise the real callbacks with a stalled dashboard and no running server.
function handler(file, name, bindings) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const start = source.indexOf(`  const ${name} = async`);
  assert.ok(start >= 0, name);
  const end = source.indexOf('\n  }', start) + 4;
  return new Function(...Object.keys(bindings),
    `${source.slice(start, end)}; return ${name};`)(...Object.values(bindings));
}

async function start(postJson, stayOpenOnLaunch = false) {
  const state = { closed: false, messages: [], refreshing: false };
  const adoptActivity = () => {
    state.refreshing = true;
    return new Promise(() => {});
  };
  const workspace = './BankWorkspace.jsx';
  const refreshAfterAction = handler(workspace, 'refreshAfterAction', { adoptActivity });
  const act = handler(workspace, 'act', {
    refreshAfterAction, setPayload() {}, toast: { success: msg => state.messages.push(msg) },
  });
  const spec = { endpoint: 'scan', label: 'Scan quality' };
  const runPass = handler(workspace, 'runPass', {
    act, postJson, bankId: 1, BANK_PASSES: { scan: spec }, passBody: () => ({}),
  });
  const launch = handler('./PassDialog.jsx', 'launch', {
    spec, attemptModalSubmit, passScopeStatuses, scope: '', effectiveSelection: 0,
    effectiveRedo: false, cropActive: false, busy: false, stayOpenOnLaunch,
    onLaunch: run => runPass('scan', run), onClose: () => { state.closed = true; },
    setBusy: value => { state.busy = value; }, setMissingFiles() {},
    setError: value => { state.error = value; }, setLaunched: value => { state.launched = value; },
  });
  await launch();
  return state;
}

test('queued scan clears Starting before refresh and stays available while live', async () => {
  const queued = async () => ({ queued: true, position: 2 });
  const state = await start(queued);
  assert.equal(state.refreshing, true);
  assert.equal(state.closed, true);
  assert.equal(state.busy, false);
  assert.equal(state.messages.length, 1);
  assert.equal(passLaunchDisabledReason({ passId: 'scan', live: true, scopeId: '' }), '');
  const retained = await start(queued, true);
  assert.equal(retained.closed, false);
  assert.equal(retained.launched, true);
  assert.equal(retained.busy, false);
});

test('a refused pass clears Starting and keeps the sheet open with the error', async () => {
  const state = await start(async () => {
    throw Object.assign(new Error('Already queued.'), { status: 409, body: { busy_kind: 'scan' } });
  });
  assert.equal(state.closed, false);
  assert.equal(state.busy, false);
  assert.equal(state.error, 'Already queued.');
});
