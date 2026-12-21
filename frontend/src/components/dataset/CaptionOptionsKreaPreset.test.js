import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const popover = readFileSync(new URL('./CaptionOptionsPopover.jsx', import.meta.url), 'utf8');
const workspace = readFileSync(new URL('./DatasetWorkspace.jsx', import.meta.url), 'utf8');

test('the Krea 2 preset is gated by the dataset train type', () => {
  assert.match(
    workspace,
    /<CaptionOptionsPopover datasetId=\{d\.id\} trainType=\{d\.train_type\} kind=\{d\.kind\}/,
  );
  assert.match(
    popover,
    /CaptionOptionsPopover\(\{ datasetId, trainType, kind, onClose, onSaved \}\)/,
  );
  assert.match(popover, /\{trainType === 'krea' && \(/);
  assert.doesNotMatch(popover, /\{trainType !== 'sdxl' && \(/);
});

test('the Krea preset forces local Qwen3-VL and saves Hair as Describe', () => {
  const preset = popover.match(/const chooseKreaPreset = \(\) => \{([^}]+)\}/)[1];
  assert.match(preset, /setBackend\('qwen3vl'\);/);
  assert.match(preset, /setOllamaModel\(''\);/);
  assert.match(preset, /flipAppearance\('hair', 'describe'\);/);
  assert.doesNotMatch(preset, /pull|setBackend\('ollama'\)/i);
  assert.match(popover, /setAppearance\(\{ \.\.\.shownAppearance, \[id\]: value \}\);\s*setAppearanceDirty\(true\);/);
  assert.match(popover, /if \(appearanceDirty\) \{\s*payload.appearance = shownAppearance;/);
  assert.match(popover, /const kreaSelected = backend === 'qwen3vl' && shownAppearance.hair === 'describe';/);
  const section = popover.match(/<section aria-labelledby="krea-caption-model-title"[\s\S]*?<\/section>/)[0];
  assert.match(section, /Qwen3-VL \(local\)/);
  assert.match(section, /onClick=\{chooseKreaPreset\} aria-pressed=\{kreaSelected\}/);
  assert.match(section, /kreaSelected \? 'Selected' : 'Use'/);
  assert.doesNotMatch(section, /pull|ollama|modelsReachable/i);
  assert.doesNotMatch(popover, /qwen3-vl:4b-instruct|KREA_2_OLLAMA_MODEL/i);
});

test('a generic pull selects the downloaded model without changing engines', () => {
  assert.match(popover, /postJson\('\/api\/ollama\/pull', \{ model: name \}\)/);
  assert.match(popover, /apiFetch\('\/api\/ollama\/pull', \{ background: true \}\)/);

  const success = popover.slice(
    popover.indexOf("if (s.state === 'success')"),
    popover.indexOf("} else if (s.state === 'error')"),
  );
  assert.match(success, /setOllamaModel\(s\.model\);/);
  assert.doesNotMatch(success, /setBackend/);
});

test('pull polling is sequential and ignores stale or unmounted responses', () => {
  const polling = popover.slice(
    popover.indexOf('const poll = () =>'),
    popover.indexOf('const startPullByName ='),
  );
  const success = polling.slice(
    polling.indexOf("if (s.state === 'success')"),
    polling.indexOf("} else if (s.state === 'error')"),
  );

  assert.doesNotMatch(polling, /setInterval/);
  assert.match(polling, /const generation = \+\+pollGenerationRef\.current;/);
  assert.match(
    polling,
    /mountedRef\.current && pollGenerationRef\.current === generation/,
  );
  assert.match(polling, /s = await apiFetch\('\/api\/ollama\/pull'/);
  assert.match(
    polling,
    /if \(s\.state === 'running'\) \{[\s\S]*setTimeout\(checkPull, 1200\);[\s\S]*return;/,
  );

  assert.match(
    popover,
    /mountedRef\.current = false;[\s\S]*pollGenerationRef\.current \+= 1;[\s\S]*clearTimeout\(pollRef\.current\);/,
  );
  assert.match(
    success,
    /await refreshModels\(isCurrent\);\s*if \(!isCurrent\(\)\) return;/,
  );
});

test('a pull status GET failure becomes retryable instead of staying running', () => {
  const polling = popover.slice(
    popover.indexOf('const poll = () =>'),
    popover.indexOf('const startPullByName ='),
  );
  const failure = polling.slice(
    polling.indexOf('catch (error)'),
    polling.indexOf('if (!isCurrent()) return;', polling.indexOf('catch (error)')) + 32,
  );

  assert.match(polling, /catch \(error\) \{[\s\S]*state: 'error'/);
  assert.match(polling, /toast\.error\(message\);/);
  assert.doesNotMatch(failure, /state: 'running'/);
});

test('the arbitrary model picker and generic pull field remain available', () => {
  assert.match(
    popover,
    /const modelChoices = ollamaModel && !models\.includes\(ollamaModel\)\s*\? \[ollamaModel, \.\.\.models\] : models;/,
  );
  assert.match(popover, /\{modelChoices\.map\(\(m\) => <option key=\{m\} value=\{m\}>\{m\}<\/option>\)\}/);
  assert.match(popover, /<input value=\{pullName\} onChange=\{\(e\) => setPullName\(e\.target\.value\)\}/);
  assert.match(popover, /const startPull = \(\) => startPullByName\(pullName\);/);
  assert.match(popover, /huihui_ai\/qwen3-vl-abliterated:8b-instruct/);
});
