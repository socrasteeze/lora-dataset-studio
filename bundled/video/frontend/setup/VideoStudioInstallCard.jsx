import { useEffect, useRef, useState } from 'react'
import { InstallRunner } from '@lds/plugin-sdk/ui';
import { apiFetch, postJson } from '@lds/plugin-sdk';
import { useToast } from '@lds/plugin-sdk';
import { VIDEO_INSTALL_LABELS } from '../lib/videoInstallLabels.js'
import { videoStudioInstallPlan } from '../lib/videoSetup.js'
import { HelpBadge } from '@lds/plugin-sdk';
import H3AttentionInstallRow from './H3AttentionInstallRow.jsx';
import VideoReferenceInstallCard from './VideoReferenceInstallCard'

const POLL_MS = 1200
const MAX_POLL_FAILURES = 5

const ROW_META = {
  idle: { glyph: '○', cls: 'text-content-subtle', word: 'waiting' },
  queued: { glyph: '○', cls: 'text-content-subtle', word: 'queued' },
  running: { glyph: '⟳', cls: 'text-primary', word: 'installing' },
  success: { glyph: '✓', cls: 'text-emerald-400', word: 'done' },
  error: { glyph: '✗', cls: 'text-rose-400', word: 'needs attention' },
}

/* Linked rather than merely named: the weights are Comfy-Org's own conversion of
   MiniMax H3, and the turbo LoRA is somebody else's Apache-2.0 work. */
const MODEL_URL = 'https://huggingface.co/Comfy-Org/MiniMax-H3'
const TURBO_URL = 'https://huggingface.co/larryvrh/MiniMax-H3-Turbo-Lora'

/* 🎬 Video Test Studio — the video lane's playback engine, installable here.
 *
 * Deliberately NOT part of "Install everything", the same rule as Krea, SeedVR2
 * and Camera angles: the required weights are 39.5 GB, and pulling a video model
 * onto the machine of someone who never opened the Video tab would be hostile on
 * a metered link.
 *
 * WHAT THIS CARD IS CAREFUL ABOUT, AND WHY
 * The lane has three kinds of gap and they are not interchangeable:
 *   * four REQUIRED weights — without them nothing renders, so they are what
 *     "ready" counts;
 *   * one optional LoRA (turbo) and three optional ComfyUI node packs. The
 *     LoRA is a download like the others; the PACKS are links, because this app
 *     downloads model files and does not add code to somebody's ComfyUI
 *     (maintainer's call, 2026-08-31: "we do not take responsibility for
 *     breaking a ComfyUI install"). Each one unlocks a single checkbox;
 *   * two files this app will NOT fetch (the latent upscaler has no verifiable
 *     source; the third-party base is opt-in). A button that cannot exist must
 *     not be drawn, so those get a sentence saying where to put the file.
 * Collapsing the three into one list is how a user ends up believing a 20 GB
 * optional download is mandatory — or worse, that the lane is broken because an
 * option they never wanted is missing.
 */
export default function VideoStudioInstallCard({ caps, onDone }) {
  const toast = useToast()
  const [phase, setPhase] = useState('idle')
  const [tracked, setTracked] = useState([])
  const [statuses, setStatuses] = useState({})
  const [error, setError] = useState('')
  const timer = useRef(null)
  const mounted = useRef(true)
  const failures = useRef(0)

  const plan = videoStudioInstallPlan(caps)
  const cu = caps?.comfyui || {}
  const dirValid = !!cu.dir_valid
  const ready = cu.video_studio_ready === true
  const missing = Array.isArray(cu.video_studio_missing) ? cu.video_studio_missing : []
  /* The rows the app cannot install: shown as instructions, never as buttons. */
  const byHand = missing.filter((m) => !m.action)
  /* The node packs, as rows to LINK. `present` is tri-state on purpose:
     false = the probe answered and they are absent, true = they are there,
     null/undefined = ComfyUI could not be asked, which must not be drawn as
     a red cross on somebody's working install. */
  const optionPacks = cu.video_studio_options || {}
  const UNLOCKS = {
    turbo: '⚡ Turbo (4-step clips)',
    sparse: 'sparse attention',
    latent_upscale: '🔬 latent upscale ×2',
    vdn: '⚡ VDN-H3 hybrid attention (8-step clips; its stage is a row in the install menu)',
  }
  const packRows = [
    ...Object.entries(optionPacks)
      .filter(([, o]) => o && o.pack)
      .map(([key, o]) => ({ pack: o.pack, url: o.url, search: o.search,
        present: o.available, unlocks: UNLOCKS[key] || key })),
    ...(cu.video_studio_sage?.pack
      ? [{ pack: cu.video_studio_sage.pack, url: cu.video_studio_sage.url,
        search: cu.video_studio_sage.search,
        present: cu.video_studio_sage.present,
        unlocks: 'SageAttention · a speed patch, used when present' }]
      : []),
  ]
  const rows = (phase === 'idle' ? plan : tracked) || []
  const doneCount = rows.filter((a) => (statuses[a] || {}).state === 'success').length
  const isTerminal = (s) => s && (s.state === 'success' || s.state === 'error')

  const settle = (actions, states) => {
    setStatuses(states)
    if (actions.every(action => isTerminal(states[action]))) {
      setPhase('done')
      if (actions.some(action => states[action].state === 'error')) {
        setError('Some components need attention. Review the failed rows and retry.')
      }
      onDone?.()
      return true
    }
    return false
  }

  const poll = async (actions, prepared = {}) => {
    try {
      const r = await apiFetch(`/api/setup/install-all/status?actions=${actions.join(',')}`)
      if (!mounted.current) return
      const st = { ...(r.statuses || {}), ...prepared }
      if (actions.some(action => !['running', 'queued', 'success', 'error'].includes(st[action]?.state))) {
        setPhase('done')
        setError('Progress unavailable. Check the connection and retry.')
        return
      }
      failures.current = 0
      if (settle(actions, st)) return
    } catch {
      if (!mounted.current) return
      if (++failures.current >= MAX_POLL_FAILURES) {
        setPhase('done')
        setError('Lost contact with the installer. Check the connection and retry.')
        return
      }
    }
    timer.current = setTimeout(() => poll(actions, prepared), POLL_MS)
  }

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; clearTimeout(timer.current) }
  }, [])

  const start = async () => {
    if (!plan.length || phase === 'running') return
    clearTimeout(timer.current)
    failures.current = 0
    setError('')
    setTracked(plan)
    setPhase('running')
    try {
      const result = await postJson('/api/plugins/video/preparation', { actions: plan })
      if (!mounted.current) return
      if (!Array.isArray(result?.plan) || !result.statuses) throw new Error('The installer returned no preparation plan. Retry.')
      setTracked(result.plan)
      const prepared = Object.fromEntries(Object.entries(result.statuses).filter(([, state]) => isTerminal(state)))
      if (!settle(result.plan, result.statuses)) poll(result.plan, prepared)
    } catch (e) {
      if (!mounted.current) return
      setPhase('idle')
      setError(e?.message || 'Could not start the install.')
      toast.error(e?.message || 'Could not start the install.')
    }
  }

  return (
    <section className="lds-section py-5">
      <h3 className="flex items-center gap-2 text-base font-semibold text-content">
        🎬 Video Test Studio
        <span className="rounded-md border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-2xs font-semibold text-amber-200">
          beta
        </span>
        <HelpBadge topic="setup-video-studio" />
      </h3>
      <p className="mt-1 text-sm text-content-muted">
        Four files, about <strong>39.5 GB</strong>, from{' '}
        <a href={MODEL_URL} target="_blank" rel="noreferrer" className="underline">
          Comfy-Org/MiniMax-H3
        </a>. The optional 4-step{' '}
        <a href={TURBO_URL} target="_blank" rel="noreferrer" className="underline">
          turbo LoRA
        </a>{' '}
        speeds up rendering.
      </p>

      {!dirValid && (
        <p className="mt-3 text-sm text-amber-300">
          Set the ComfyUI folder first.
        </p>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-amber-300">{error}</p>}

      {dirValid && ready && !plan.length && (
        <p className="mt-3 text-sm text-emerald-400">
          ✓ All weights installed
        </p>
      )}

      {dirValid && !!plan.length && (
        <>
          <ul className="mt-3 space-y-1 text-sm">
            {rows.map((a) => {
              const meta = ROW_META[(statuses[a] || {}).state || 'idle'] || ROW_META.idle
              return (
                <li key={a} className="flex items-center gap-2">
                  <span className={meta.cls}>{meta.glyph}</span>
                  <span className="min-w-0 flex-1 truncate text-content">
                    {VIDEO_INSTALL_LABELS[a] || a}
                  </span>
                  <span className="shrink-0 text-content-subtle">{meta.word}</span>
                </li>
              )
            })}
          </ul>
          <button type="button" onClick={start} disabled={phase === 'running'}
            className="mt-4 rounded-lg border border-border-strong px-4 py-2 text-sm font-medium text-content hover:bg-surface-raised disabled:opacity-60">
            {phase === 'running'
              ? `Installing (${doneCount}/${rows.length})`
              : `Install (${plan.length})`}
          </button>
          {phase === 'done' && !error && (
            <p className="mt-2 text-sm text-content-muted">
              Restart ComfyUI only after installing node packs.
            </p>
          )}
        </>
      )}

      {/* Third-party ComfyUI packs are installed manually. */}
      <div className="lds-section mt-4 py-3 text-sm">
        <p className="font-medium text-content">Optional Nodes</p>
        <p className="mt-1 text-content-subtle">
          Install through ComfyUI-Manager or clone the packs, then restart ComfyUI.
        </p>
        <ul className="mt-2 space-y-1 text-content-muted">
          {packRows.map((r) => (
            <li key={r.pack} className="flex flex-wrap items-center gap-x-2">
              <span className={r.present === false ? 'text-content-subtle' : 'text-emerald-400'}>
                {r.present === false ? '○' : r.present ? '✓' : '·'}
              </span>
              <a href={r.url} target="_blank" rel="noreferrer" className="underline">{r.pack}</a>
              <span className="text-content-subtle">- {r.unlocks}</span>
              <span className="text-content-subtle">· search “{r.search}”</span>
            </li>
          ))}
        </ul>
      </div>

      {!!byHand.length && (
        <div className="lds-section mt-3 py-3 text-sm">
          <p className="font-medium text-content">Manual Downloads</p>
          <ul className="mt-1 space-y-1 text-content-muted">
            {byHand.map((m) => (
              <li key={m.filename}>
                <code className="break-all">{m.filename}</code> → put it in{' '}
                <code>{m.place_in}</code>
                <span className="text-content-subtle">
                  {' '}· only needed for the {m.what === 'eros' ? '10Eros base' : 'latent upscale'} option.
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 🔴 The block-attention switch: shipped with the app, copied into the
          user's ComfyUI at a click. Below the engine's own state on purpose —
          a speed lever for the live channel, never a piece of the lane. */}
      {dirValid && <H3AttentionInstallRow caps={caps} onDone={onDone} />}
      {dirValid && <div className="space-y-2 rounded-lg border border-border p-3">
        <h4 className="font-medium">Chimera RefMods</h4>
        <p className="text-xs text-content-muted">Restart ComfyUI when idle, then refresh.</p>
        <InstallRunner action="h3_refmods_nodes" buttonLabel="Prepare identity RefMod nodes" onDone={onDone} />
        <InstallRunner action="h3_taomate_lora" buttonLabel="Download TaoMate H3 (3 steps)" onDone={onDone} />
        <InstallRunner action="h3_fasth3_lora" buttonLabel="Download FastH3 v0.2" onDone={onDone} />
      </div>}
      <VideoReferenceInstallCard caps={caps} onDone={onDone} />
    </section>
  )
}
