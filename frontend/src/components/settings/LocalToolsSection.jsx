import { useEffect, useState } from 'react'
import { INPUT_CLASS, Card, TextField, TestResult, TestButton, SecretField } from './primitives'
import { SettingsGroup, SettingsGroupsToc, useSettingsGroupProps } from './SettingsGroupsView'
import { LOCAL_TOOLS_GROUPS } from './settingsGroups'
import { postJson, apiFetch } from '../../api/fetchClient'
import {
  COMFY_FOLDER_FIELDS, comfyFolderField, folderPlaceholder, folderEffective,
  folderEffectiveNote, folderWarning, detectedSuggestion, foldersQuery, hasAnyOverride,
} from './comfyFolders'
import ResetToDefault from './ResetToDefault'
import LmStudioDownload from './LmStudioDownload'
import { defaultValueAt } from './settingDefaults.js'
import TimeoutSettings from './TimeoutSettings'
import LocalLlmModelSelect from './LocalLlmModelSelect'

/* HF token is for gated TRAINING bases (Krea 2 / FLUX.1 / FLUX.2 Klein) and reading
   your private custom-base repos — it lives with the ComfyUI card because that's
   where local training/generation is set up. The Klein generation download itself
   (9B KV) is public and needs no token. */
/* LM Studio can be configured to require a bearer token. It is a SECRET, so it
   lives in the secret store like every other credential here — never in
   config.json, where it would come back out of /api/settings in clear. Most local
   setups never need it, which is why it sits at the bottom of the card. */
const LMSTUDIO_SECRET = {
  key: 'LMSTUDIO_API_KEY', label: 'LM Studio Key', testTarget: null,
  help: 'Required only for authentication.',
}

const HF_SECRET = {
  key: 'HF_TOKEN', label: 'Hugging Face Token', testTarget: null,
  help: (
    <>
      Gated models require license acceptance and a{' '}
      <strong className="font-semibold text-content">read</strong>
      {' token.'}
    </>
  ),
  guide: (
    <a
      href="https://huggingface.co/settings/tokens/new?tokenType=read"
      target="_blank"
      rel="noreferrer"
      className="mb-2 inline-block max-w-full text-xs font-medium text-sky-300 underline underline-offset-2 hover:text-sky-200"
    >
      Create Read Token ↗
    </a>
  ),
}

/* Ollama's three live states, from capabilities (installed + reachable):
     not installed   → install hint (the app can't start what isn't there)
     installed, down → "Installed but not running" + ▶ Start Ollama (starts the
                       detached server, polls readiness, then force-re-probes so
                       the card flips to green with no app restart)
     running         → confirmation, plus whether the vision model is pulled.
   Detecting the install independently of the server running is the whole point:
   an installed-but-stopped Ollama used to read as simply "unreachable". */
function LmStudioStatus({ caps, active, refreshCaps, toast }) {
  const l = (caps && caps.lmstudio) || {}
  const [starting, setStarting] = useState(false)

  /* This card used to carry a written reason for having NO Start button: "LM
     Studio has no reliable way to be launched from here". That was wrong -- its
     CLI sits at a fixed per-user path and `lms server start` is a one-shot
     command that returns in well under a second, with the loaded model surviving
     the cycle. The button exists now, and only when the CLI was actually found. */
  const loadModel = async () => {
    setStarting(true)
    try {
      const r = await postJson('/api/local-llm/load', {})
      if (r.ok) {
        toast?.success(`Model ready · ${r.model || 'loaded'}.`)
        await refreshCaps?.(true)
      } else {
        toast?.error(r.error || 'The model could not be loaded.')
      }
    } catch (e) {
      toast?.error(e.message || 'The model could not be loaded.')
    } finally {
      setStarting(false)
    }
  }

  const start = async () => {
    setStarting(true)
    try {
      const r = await postJson('/api/local-llm/start', {})
      if (r.reachable) {
        toast?.success(r.already_running ? 'LM Studio is already running.' : 'LM Studio is running.')
        await refreshCaps?.(true)   // force re-probe → the card flips, no app restart
      } else {
        toast?.error(r.error || 'LM Studio did not start · start its server from the app.')
      }
    } catch (e) {
      toast?.error(e.message || 'Could not start LM Studio.')
    } finally {
      setStarting(false)
    }
  }
  if (!active) {
    return (
      <p className="text-xs text-content-muted">
        <span aria-hidden="true">○</span> Inactive
      </p>
    )
  }
  if (l.reachable && l.model_ready) {
    return (
      <p className="text-xs text-emerald-400">
        <span aria-hidden="true">✓</span> Running · {l.detail}
      </p>
    )
  }
  if (l.reachable) {
    return (
      <div className="space-y-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
        <p className="text-sm text-content"><span aria-hidden="true">●</span> Running, but not ready.</p>
        <p className="text-xs text-content-muted">{l.detail}</p>
        <button type="button" onClick={loadModel} disabled={starting}
          className="inline-flex items-center gap-1.5 rounded-md bg-gradient-primary px-3 py-1.5 text-xs font-semibold text-gray-950 disabled:opacity-50">
          {starting ? 'Loading' : '⏬ Load Vision Model'}
        </button>
      </div>
    )
  }
  if (!l.probed) {
    // Selected here but not yet saved, so the status snapshot still describes the
    // OTHER provider. Announcing "not answering" for a server nobody has asked yet
    // is a scary sentence about nothing — say what is actually true instead.
    return (
      <p className="text-xs text-content-muted">
        <span aria-hidden="true">○</span> Save or select Test to check the connection.
      </p>
    )
  }
  if (l.installed) {
    return (
      <div className="space-y-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
        <p className="text-sm text-content">
          <span aria-hidden="true">●</span> Installed but its server is not running.
        </p>
        <button
          type="button"
          onClick={start}
          disabled={starting}
          className="inline-flex items-center gap-1.5 rounded-md bg-gradient-primary px-3 py-1.5 text-xs font-semibold text-gray-950 disabled:opacity-50"
        >
          {starting ? 'Starting' : '▶ Start LM Studio'}
        </button>
      </div>
    )
  }
  return (
    <p className="text-xs text-content-muted">
      <span aria-hidden="true">✗</span> Not answering at {l.url || 'the configured URL'}. Open
      <span className="font-medium text-content">Developer</span> in LM Studio and select Start Server.
    </p>
  )
}

function OllamaStatus({ caps, refreshCaps, toast }) {
  const o = (caps && caps.ollama) || {}
  const [starting, setStarting] = useState(false)

  const start = async () => {
    setStarting(true)
    try {
      const r = await postJson('/api/ollama/start', {})
      if (r.reachable) {
        toast?.success('Ollama is running.')
        await refreshCaps?.(true)   // force re-probe → state flips to green, no restart
      } else {
        toast?.error(r.error || 'Ollama did not start · check the log or start it manually.')
      }
    } catch (e) {
      toast?.error(e.message || 'Could not start Ollama.')
    } finally {
      setStarting(false)
    }
  }

  if (o.reachable) {
    return (
      <p className="text-xs text-emerald-400">
        <span aria-hidden="true">✓</span> Running{o.vision_model_ready ? ' · vision model ready' : ''}
      </p>
    )
  }
  if (o.installed) {
    return (
      <div className="space-y-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
        <p className="text-sm text-content">
          <span aria-hidden="true">●</span> Installed but not running.
        </p>
        <button
          type="button"
          onClick={start}
          disabled={starting}
          className="inline-flex items-center gap-1.5 rounded-md bg-gradient-primary px-3 py-1.5 text-xs font-semibold text-gray-950 disabled:opacity-50"
        >
          {starting && (
            <span aria-hidden="true"
              className="h-3 w-3 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          )}
          {starting ? 'Starting' : '▶ Start Ollama'}
        </button>
      </div>
    )
  }
  return (
    <p className="text-xs text-content-muted">
      <span aria-hidden="true">✗</span> Not detected on this machine.{' '}
      <a href="https://ollama.com/download" target="_blank" rel="noreferrer"
        className="text-sky-300 underline hover:text-sky-200">Download Ollama →</a>
    </p>
  )
}

/* The four ComfyUI folder overrides. They have always been honoured by the backend but
   had no field anywhere, so a ComfyUI started with --input-directory/--output-directory
   looked like it was being ignored (reported on Discord by vykas22).

   Two things make them safe to use rather than a leap of faith: an empty field shows
   the DERIVED path it actually falls back to, and a path that isn't on disk says so —
   both resolved by the backend with the same function the app itself uses, so the
   preview cannot drift from the real behaviour. Debounced so typing a path doesn't
   fire a request per keystroke. */
function ComfyFolderOverrides({ config, setField }) {
  const comfy = config.comfyui
  const [state, setState] = useState({ folders: {}, detected: {} })
  const query = foldersQuery(comfy)

  useEffect(() => {
    let alive = true
    const t = setTimeout(async () => {
      try {
        const r = await apiFetch(`/api/setup/comfyui-folders?${query}`)
        if (alive) setState((prev) => ({ folders: r.folders || {}, detected: prev.detected }))
      } catch { /* preview only — never block the form on it */ }
    }, 350)
    return () => { alive = false; clearTimeout(t) }
  }, [query])

  // Ask the running ComfyUI what it was launched with, once per mount. It answers from
  // its own command line (/system_stats), so a hit is a fact, not a layout guess; no
  // answer simply means nothing is offered and the manual fields stand alone.
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const r = await apiFetch(`/api/setup/comfyui-folders?${foldersQuery(comfy, { detect: true })}`)
        if (alive) setState((prev) => ({ ...prev, detected: r.detected || {} }))
      } catch { /* ComfyUI down: no suggestions, nothing broken */ }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const anyDetected = COMFY_FOLDER_FIELDS.some((f) => detectedSuggestion(f, state.detected, comfy[f.key]))
  // The four ids below are written out literally, not mapped: the help-registry
  // contract test discovers Settings ids by scanning this file for id="…", and a
  // computed id would silently escape the "every setting has a help topic" check.
  const rowProps = { comfy, setField, state }

  return (
    <details className="rounded-lg border border-border p-3" open={hasAnyOverride(comfy) || anyDetected}>
      <summary className="cursor-pointer text-sm font-medium text-content-muted">
        Folder Overrides
      </summary>
      <div className="settings-fields mt-3 space-y-4">
        <ComfyFolderRow {...rowProps} fieldKey="output_dir" id="comfyui-output-dir" />
        <ComfyFolderRow {...rowProps} fieldKey="input_dir" id="comfyui-input-dir" />
        <ComfyFolderRow {...rowProps} fieldKey="models_dir" id="comfyui-models-dir" />
        <ComfyFolderRow {...rowProps} fieldKey="loras_dir" id="comfyui-loras-dir" />
      </div>
    </details>
  )
}

function ComfyFolderRow({ comfy, setField, state, fieldKey, id }) {
  const field = comfyFolderField(fieldKey)
  const info = state.folders[fieldKey]
  const suggestion = detectedSuggestion(field, state.detected, comfy[fieldKey])
  return (
    <TextField
      id={id}
      label={field.label}
      value={comfy[fieldKey]}
      onChange={(v) => setField('comfyui', fieldKey, v)}
      placeholder={folderPlaceholder(field)}
      help={field.help}
      warn={folderWarning(info)}
    >
      {folderEffective(info) && (
        <p className="mt-1 break-all text-xs text-content-muted">
          Currently using <code className="text-content">{folderEffective(info)}</code>
          {folderEffectiveNote(info) && <> ({folderEffectiveNote(info)})</>}
        </p>
      )}
      {suggestion && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <span className="min-w-0 break-all text-xs text-content-muted">
            ComfyUI is running with <code className="text-sky-300">{suggestion}</code>
          </span>
          <button
            type="button"
            onClick={() => setField('comfyui', fieldKey, suggestion)}
            className="shrink-0 rounded-md border border-sky-400/40 px-2 py-1 text-xs font-medium text-sky-300 hover:bg-sky-400/10"
          >
            Use Folder
          </button>
        </div>
      )}
    </TextField>
  )
}

export default function LocalToolsSection(props) {
  const { config, setField, testResults, recordTestResult, saveConfigSection, caps, refreshCaps, toast,
          configDefaults, saveSecretIfPending, runtime } = props
  // Shipped values come from the server payload, never retyped here.
  const ollamaDefault = (key) => defaultValueAt(configDefaults, 'ollama', key)
  const lmstudioDefault = (key) => defaultValueAt(configDefaults, 'lmstudio', key)
  // Total: a config.json written before this setting existed has no local_llm
  // section at all, and every such install means Ollama.
  const provider = ((config.local_llm || {}).provider) || 'ollama'
  const comfyDefault = (key) => defaultValueAt(configDefaults, 'comfyui', key)
  // Summary + collapsible groups, one per tool — same shells as Image engines
  // (SettingsGroupsView), and the ?focus= reveal opens a collapsed group on
  // its own, so every deep-link and search result keeps landing.
  const [comfyGroup, ollamaGroup, aitkGroup, timeoutGroup] = LOCAL_TOOLS_GROUPS
  const groupProps = useSettingsGroupProps('local-tools')
  return (
    <div className="space-y-4">
      <SettingsGroupsToc sectionId="local-tools" groups={LOCAL_TOOLS_GROUPS} />

      <SettingsGroup {...groupProps(comfyGroup)}>
      <Card
        title="ComfyUI"
      >
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <TextField
              id="comfyui-api-url"
              label="ComfyUI API URL"
              value={config.comfyui.api_url}
              onChange={(v) => setField('comfyui', 'api_url', v)}
              placeholder="http://127.0.0.1:8188"
            />
            <TestResult result={testResults.comfyui} />
          </div>
          <TestButton target="comfyui" beforeTest={() => saveConfigSection('comfyui')}
            onResult={(r) => recordTestResult('comfyui', r)} />
        </div>
        {/* comfyui.ignored: the backend sends ComfyUI no request while this is on
            and reports it as "ignored", not as an error. The URL stays saved. */}
        <label htmlFor="comfyui-ignored" className="flex min-h-10 items-start gap-2 text-sm text-content lg:min-h-0">
          <input id="comfyui-ignored" type="checkbox"
            checked={config.comfyui.ignored === true}
            onChange={(e) => setField('comfyui', 'ignored', e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-border-strong" />
          <span>
            <span className="font-medium">Ignore ComfyUI</span>
            <span className="block text-xs text-content-muted">
              Disables local generation. Keeps the saved URL.
            </span>
          </span>
        </label>
        <TextField
          id="comfyui-base-dir"
          label="ComfyUI Folder"
          value={config.comfyui.base_dir}
          onChange={(v) => setField('comfyui', 'base_dir', v)}
          placeholder="C:\ComfyUI"
        />
        <ComfyFolderOverrides config={config} setField={setField} />
        <div>
          <label htmlFor="comfyui-object-info-timeout" className="block text-sm font-medium text-content">
            ComfyUI Response Timeout
          </label>
          <select
            id="comfyui-object-info-timeout"
            value={String(config.comfyui.object_info_timeout_s ?? comfyDefault('object_info_timeout_s'))}
            onChange={(e) => setField('comfyui', 'object_info_timeout_s', Number(e.target.value))}
            className={INPUT_CLASS}
          >
            <option value="15">15 seconds</option>
            <option value="30">30 seconds</option>
            <option value="45">45 seconds · recommended</option>
            <option value="90">90 seconds</option>
            <option value="180">3 Minutes</option>
          </select>
          <ResetToDefault label="ComfyUI Response Timeout" section="comfyui" field="object_info_timeout_s"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
        <div>
          <label htmlFor="comfyui-local-queue-limit" className="block text-sm font-medium text-content">Queue Limit</label>
          <input id="comfyui-local-queue-limit" type="number" min="1" max="10000" step="1"
            value={config.comfyui.local_queue_limit ?? comfyDefault('local_queue_limit')}
            onChange={(e) => setField('comfyui', 'local_queue_limit', Number(e.target.value))}
            className={INPUT_CLASS} />
          <p className="mt-1 text-xs text-content-muted">Limits unfinished images per dataset.</p>
          <ResetToDefault label="Queue Limit" section="comfyui" field="local_queue_limit"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
        <div>
          <label htmlFor="comfyui-generation-timeout" className="block text-sm font-medium text-content">Time Limit (min)</label>
          <input id="comfyui-generation-timeout" type="number" min="0" max="1440" step="1"
            value={config.comfyui.generation_timeout_minutes ?? comfyDefault('generation_timeout_minutes')}
            onChange={(e) => setField('comfyui', 'generation_timeout_minutes', Number(e.target.value))}
            className={INPUT_CLASS} />
          <p className="mt-1 text-xs text-content-muted">Zero disables the limit for new jobs.</p>
          <ResetToDefault label="Time Limit" section="comfyui" field="generation_timeout_minutes"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
        <SecretField field={HF_SECRET} {...props} />
      </Card>

      </SettingsGroup>

      <SettingsGroup {...groupProps(ollamaGroup)}>
      <Card
        title="Local LLM"
      >
        <div>
          <label htmlFor="local-llm-provider" className="block text-sm font-medium text-content">
            Provider
          </label>
          <select
            id="local-llm-provider"
            value={provider}
            onChange={(e) => setField('local_llm', 'provider', e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="ollama">Ollama (Default)</option>
            <option value="lmstudio">LM Studio</option>
          </select>
        </div>
      </Card>
      <Card
        // Reddit report, day one: "both config sections are visible regardless of
        // the dropdown" — read as a bug because nothing SAID it was a choice. Both
        // cards staying editable is deliberate (configure and Test the other
        // provider before switching), so both titles now say which one is live,
        // instead of only LM Studio's.
        title={provider === 'ollama' ? 'Ollama · Active'
          : 'Ollama · Inactive'}
      >
        <OllamaStatus caps={caps} refreshCaps={refreshCaps} toast={toast} />
        <div className="flex items-end gap-3">
          <div className="min-w-0 flex-1 space-y-4">
            <TextField
              id="ollama-url"
              label="Ollama URL"
              value={config.ollama.url}
              onChange={(v) => setField('ollama', 'url', v)}
              placeholder="http://127.0.0.1:11434"
            />
            <LocalLlmModelSelect
              id="ollama-vision-model"
              label="Ollama Vision Model"
              provider="ollama"
              url={config.ollama.url || ollamaDefault('url')}
              refreshKey={caps?.ollama?.reachable}
              value={config.ollama.vision_model}
              onChange={(v) => setField('ollama', 'vision_model', v)}
            />
            <TestResult result={testResults.ollama} />
          </div>
          <TestButton target="ollama" beforeTest={() => saveConfigSection('ollama')}
            onResult={(r) => recordTestResult('ollama', r)} />
        </div>
        <div>
          <label htmlFor="ollama-vision-concurrency" className="block text-sm font-medium text-content">
            Concurrent Images
          </label>
          <select
            id="ollama-vision-concurrency"
            value={String(config.ollama.vision_concurrency ?? ollamaDefault('vision_concurrency'))}
            onChange={(e) => setField('ollama', 'vision_concurrency', Number(e.target.value))}
            className={INPUT_CLASS}
          >
            <option value="1">1 (Sequential)</option>
            <option value="2">2</option>
            <option value="4">4 (Default)</option>
            <option value="6">6</option>
            <option value="8">8</option>
          </select>
          <p className="mt-1 text-xs text-content-muted">
            More requests can delay stopping.
          </p>
          <ResetToDefault label="Concurrent Images" section="ollama" field="vision_concurrency"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
        <div>
          <label htmlFor="ollama-vision-keep-warm" className="block text-sm font-medium text-content">
            Model Idle Time
          </label>
          <select
            id="ollama-vision-keep-warm"
            value={String(config.ollama.vision_keep_warm_seconds ?? ollamaDefault('vision_keep_warm_seconds'))}
            onChange={(e) => setField('ollama', 'vision_keep_warm_seconds', Number(e.target.value))}
            className={INPUT_CLASS}
          >
            <option value="0">Off</option>
            <option value="60">1 minute</option>
            <option value="120">2 minutes · recommended</option>
            <option value="300">5 minutes</option>
            <option value="600">10 minutes</option>
          </select>
          <p className="mt-1 text-xs text-content-muted">
            Generation and training release the GPU memory immediately.
          </p>
          <ResetToDefault label="Model Idle Time" section="ollama" field="vision_keep_warm_seconds"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
      </Card>

      <Card
        title={provider === 'lmstudio' ? 'LM Studio · Active'
          : 'LM Studio · Inactive'}
      >
        <LmStudioStatus caps={caps} active={provider === 'lmstudio'}
          refreshCaps={refreshCaps} toast={toast} />
        <div className="flex items-end gap-3">
          <div className="min-w-0 flex-1 space-y-4">
            <TextField
              id="lmstudio-url"
              label="LM Studio URL"
              value={(config.lmstudio || {}).url || ''}
              onChange={(v) => setField('lmstudio', 'url', v)}
              placeholder="http://127.0.0.1:1234"
              help="The URL can include /v1."
            />
            <LocalLlmModelSelect
              id="lmstudio-vision-model"
              label="LM Studio Model"
              provider="lmstudio"
              url={(config.lmstudio || {}).url || lmstudioDefault('url')}
              refreshKey={caps?.lmstudio?.reachable}
              value={(config.lmstudio || {}).vision_model || ''}
              onChange={(v) => setField('lmstudio', 'vision_model', v)}
            />
            {/* ⏬ The missing half of the Ollama pull, asked for in those words.
                The job runs inside LM Studio itself, so it survives navigation
                and an LDS restart — the component re-attaches on mount. */}
            <LmStudioDownload refreshCaps={refreshCaps} toast={toast} />
            <TestResult result={testResults.lmstudio} />
          </div>
          <TestButton target="lmstudio"
            beforeTest={async () => {
              // Reddit report, day one: "the test button doesn't use the API key
              // I've set until I save the API key." The probe reads config AND
              // secrets from disk, so a freshly-typed key has to land before the
              // Test fires — same contract as saveConfigSection for the URL, and
              // the same saveSecretThenTest shape Setup already uses.
              await saveSecretIfPending?.(LMSTUDIO_SECRET.key)
              await saveConfigSection('lmstudio')
            }}
            onResult={(r) => recordTestResult('lmstudio', r)} />
        </div>
        <div>
          <label htmlFor="lmstudio-vision-concurrency" className="block text-sm font-medium text-content">
            Concurrent Images
          </label>
          <select
            id="lmstudio-vision-concurrency"
            value={String((config.lmstudio || {}).vision_concurrency ?? lmstudioDefault('vision_concurrency'))}
            onChange={(e) => setField('lmstudio', 'vision_concurrency', Number(e.target.value))}
            className={INPUT_CLASS}
          >
            <option value="1">1 (Sequential)</option>
            <option value="2">2</option>
            <option value="4">4 (Default)</option>
            <option value="6">6</option>
            <option value="8">8</option>
          </select>
          <p className="mt-1 text-xs text-content-muted">
            More requests can delay stopping.
          </p>
          <ResetToDefault label="Concurrent Images" section="lmstudio" field="vision_concurrency"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
        <div>
          <label htmlFor="lmstudio-vision-keep-warm" className="block text-sm font-medium text-content">
            Model Idle Time
          </label>
          <select
            id="lmstudio-vision-keep-warm"
            value={String((config.lmstudio || {}).vision_keep_warm_seconds
              ?? lmstudioDefault('vision_keep_warm_seconds'))}
            onChange={(e) => setField('lmstudio', 'vision_keep_warm_seconds', Number(e.target.value))}
            className={INPUT_CLASS}
          >
            <option value="0">Off</option>
            <option value="60">1 minute</option>
            <option value="120">2 minutes · recommended</option>
            <option value="300">5 minutes</option>
            <option value="600">10 minutes</option>
          </select>
          <p className="mt-1 text-xs text-content-muted">
            Models you load manually stay in memory.
          </p>
          <ResetToDefault label="Model Idle Time" section="lmstudio" field="vision_keep_warm_seconds"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
        <SecretField field={LMSTUDIO_SECRET} {...props} />
      </Card>
      </SettingsGroup>

      <SettingsGroup {...groupProps(aitkGroup)}>
      <Card
        title="ai-toolkit"
        help="Select the folder that contains run.py."
      >
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <TextField
              id="aitoolkit-dir"
              label="ai-toolkit Folder"
              value={config.aitoolkit.dir}
              onChange={(v) => setField('aitoolkit', 'dir', v)}
              placeholder="C:\ai-toolkit"
            />
            <TestResult result={testResults.aitoolkit} />
          </div>
          <TestButton target="aitoolkit" beforeTest={() => saveConfigSection('aitoolkit')}
            onResult={(r) => recordTestResult('aitoolkit', r)} />
        </div>
        <TextField
          id="aitoolkit-python"
          label="Python Interpreter (Optional)"
          value={config.aitoolkit.python}
          onChange={(v) => setField('aitoolkit', 'python', v)}
          placeholder="Auto (venv or .venv)"
          help="Without a virtual environment, enter the full path to Python."
        />

        <details className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium text-content-muted">
            ai-toolkit Overrides
          </summary>
          <div className="mt-3 space-y-4">
            {runtime?.profile?.training?.datasets && (
              <p className="text-xs text-content-muted">
                This profile keeps training exports, outputs and job files separate.
              </p>
            )}
            <TextField
              id="aitoolkit-datasets-dir"
              label="Datasets Folder"
              value={runtime?.profile?.training?.datasets || config.aitoolkit.datasets_dir}
              onChange={(v) => setField('aitoolkit', 'datasets_dir', v)}
              readOnly={!!runtime?.profile?.training?.datasets}
              placeholder="Defaults to <ai-toolkit>/datasets"
            />
            <TextField
              id="aitoolkit-output-dir"
              label="Output Folder"
              value={runtime?.profile?.training?.output || config.aitoolkit.output_dir}
              onChange={(v) => setField('aitoolkit', 'output_dir', v)}
              readOnly={!!runtime?.profile?.training?.output}
              placeholder="Defaults to <ai-toolkit>/output"
            />
            <TextField
              id="aitoolkit-hf-home"
              label="Hugging Face Cache"
              value={config.aitoolkit.hf_home}
              onChange={(v) => setField('aitoolkit', 'hf_home', v)}
              placeholder="Defaults to <ai-toolkit>/hf-cache/huggingface"
            />
          </div>
        </details>
      </Card>
      </SettingsGroup>
      <SettingsGroup {...groupProps(timeoutGroup)}>
        <TimeoutSettings config={config} configDefaults={configDefaults} setField={setField} />
      </SettingsGroup>
    </div>
  )
}
