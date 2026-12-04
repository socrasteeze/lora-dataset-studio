import { useEffect, useRef, useState } from 'react'
import { apiFetch, postJson } from '@lds/plugin-sdk'
import { useToast } from '@lds/plugin-sdk'
import { installActionLabel } from '@lds/plugin-sdk'
import { CAMERA_ACTION_LABELS, cameraInstallPlan } from '../lib/cameraInstall.js'
import { HelpBadge } from '@lds/plugin-sdk'
import { fmtSize } from '@lds/plugin-sdk/setup'
import { controlHeight } from '@lds/plugin-sdk/ui'

const POLL_MS = 1200

const ROW_META = {
  idle: { glyph: '○', cls: 'text-content-subtle', word: 'Waiting' },
  queued: { glyph: '○', cls: 'text-content-subtle', word: 'Queued' },
  running: { glyph: '⟳', cls: 'text-primary', word: 'Downloading' },
  success: { glyph: '✓', cls: 'text-emerald-400', word: 'Done' },
  error: { glyph: '✗', cls: 'text-rose-400', word: 'Failed' },
}

const MODEL_URL = 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1'
const LORA_URL = 'https://huggingface.co/gribbliest/qwen-image-2.1-qma-camera-angles'

export default function CameraInstallCard({ caps, onDone }) {
  const toast = useToast()
  const [phase, setPhase] = useState('idle')
  const [tracked, setTracked] = useState([])
  const [statuses, setStatuses] = useState({})
  const timer = useRef(null)
  const mounted = useRef(true)

  const plan = cameraInstallPlan(caps)
  const cu = caps?.comfyui || {}
  const dirValid = !!cu.dir_valid
  const ready = cu.camera_ready === true
  const rows = (phase === 'idle' ? plan : tracked) || []
  const doneCount = rows.filter((a) => (statuses[a] || {}).state === 'success').length
  const isTerminal = (s) => s && (s.state === 'success' || s.state === 'error')

  const poll = (actions) => {
    apiFetch(`/api/setup/install-all/status?actions=${actions.join(',')}`).then((r) => {
      if (!mounted.current) return
      const st = r.statuses || {}
      setStatuses(st)
      if (actions.length && actions.every((a) => isTerminal(st[a]))) {
        setPhase('done')
        onDone?.()
        const failed = actions.filter((a) => (st[a] || {}).state === 'error')
        if (failed.length) {
          toast.warning(`${failed.length} Camera model downloads failed.`)
        } else {
          toast.success('Camera models installed.')
        }
      } else {
        timer.current = setTimeout(() => poll(actions), POLL_MS)
      }
    }).catch(() => {
      if (mounted.current) timer.current = setTimeout(() => poll(actions), POLL_MS)
    })
  }

  // Re-attach to a download still in flight (pressing 📷 in the Gallery starts
  // these too — the user may arrive here mid-download to watch it).
  useEffect(() => {
    mounted.current = true
    if (plan.length) {
      apiFetch(`/api/setup/install-all/status?actions=${plan.join(',')}`).then((r) => {
        if (!mounted.current) return
        const st = r.statuses || {}
        if (plan.some((a) => ['running', 'queued'].includes((st[a] || {}).state))) {
          setTracked(plan); setStatuses(st); setPhase('running'); poll(plan)
        }
      }).catch(() => { /* not attached — stay idle */ })
    }
    return () => { mounted.current = false; clearTimeout(timer.current) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const start = async () => {
    setPhase('running'); setStatuses({})
    try {
      const r = await postJson('/api/setup/install-group/camera', {})
      const actions = r.plan || []
      setTracked(actions); setStatuses(r.statuses || {})
      if (!actions.length) { setPhase('done'); onDone?.(); return }
      poll(actions)
    } catch (e) {
      setPhase('idle')
      toast.error(e.message || 'Could not start the camera-angles download.')
    }
  }

  const nothingToDownload = plan.length === 0 && phase !== 'running'

  return (
    <section className="lds-section py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <h3 className="text-base font-semibold text-content">
          📷 Camera Angles
          <HelpBadge topic="setup-camera-install" className="ml-2" />
        </h3>
        {phase === 'running' && (
          <span className="shrink-0 text-xs font-medium tabular-nums text-content-muted">
            {doneCount} / {rows.length}
          </span>
        )}
      </div>
      <p className="mt-1 text-sm text-content-muted">Up to 17.6 GB. Setup skips installed files.</p>
      <p className="mt-1 flex flex-wrap gap-3 text-xs">
        <a href={MODEL_URL} target="_blank" rel="noreferrer" className="whitespace-nowrap text-primary underline">Model Weights</a>
        <a href={LORA_URL} target="_blank" rel="noreferrer" className="whitespace-nowrap text-primary underline">QMA LoRA</a>
      </p>

      {!dirValid ? (
        <p className="mt-3 text-xs text-content-subtle">
          Set the ComfyUI folder in Setup.
        </p>
      ) : nothingToDownload ? (
        ready ? (
          <p className="mt-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-content">
            ✓ Camera Models Ready
          </p>
        ) : (
          // Weights all present but the verdict is dark: with no node pack in
          // this lane that means ComfyUI itself is not answering — say that,
          // not "install something".
          <p className="mt-3 break-words rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-content">
            ⚠ Start ComfyUI to shoot views.
          </p>
        )
      ) : (
        <>
          {phase === 'running' && rows.length > 0 && (
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
              <div className="h-full rounded-full bg-gradient-primary transition-[width] duration-300"
                style={{ width: `${Math.round((doneCount / rows.length) * 100)}%` }} />
            </div>
          )}
          <ul className="mt-3 space-y-1.5">
            {rows.map((a) => {
              const s = statuses[a] || {}
              const state = phase === 'idle' ? 'idle' : (s.state || 'idle')
              const m = ROW_META[state] || ROW_META.idle
              const pr = s.progress
              return (
                <li key={a} className="flex items-center justify-between gap-2 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden="true" className={m.cls}>{m.glyph}</span>
                    <span className="truncate text-content-muted">
                      {CAMERA_ACTION_LABELS[a] || installActionLabel(a)}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-content-subtle">
                    {state === 'running' && pr && pr.total
                      ? `${pr.pct != null ? `${pr.pct}% · ` : ''}${fmtSize(pr.done)} / ${fmtSize(pr.total)}`
                      : (phase === 'idle' ? '' : m.word)}
                  </span>
                </li>
              )
            })}
          </ul>
          <button type="button" onClick={start} disabled={phase === 'running'}
            className={`${controlHeight('md')} mt-3 w-full whitespace-nowrap rounded-md bg-gradient-primary px-3 text-sm font-semibold text-gray-950 disabled:opacity-40 sm:w-auto`}>
            {phase === 'running' ? 'Downloading' : `Download ${plan.length}`}
          </button>
        </>
      )}
    </section>
  )
}
