import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { GraduationCap } from 'lucide-react'
import { apiFetch, postJson } from '../../api/fetchClient'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useUnsavedWork } from '../../hooks/useUnsavedWork'
import { Button, Input, Select } from '../common/Controls.jsx'
import { FolderBrowserModal } from '../common/FolderPicker'
import { useToast } from '../common/Toast'
import { LORA_FAMILIES, trainedPatch } from './datasetTraining.js'

export function TrainingActionDialog({ title, onClose, blocked, children, footer }) {
  const dialogRef = useRef(null)
  useFocusTrap(dialogRef, !blocked)

  useEffect(() => {
    if (blocked) return
    const escape = (event) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [blocked, onClose])

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-3" data-probe-layer>
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} inert={blocked || undefined}
        className="flex max-h-[90dvh] w-full min-w-0 max-w-lg flex-col gap-3 rounded-xl border border-border bg-surface-overlay p-4 shadow-xl">
        <h2 className="whitespace-nowrap text-base font-semibold text-content">{title}</h2>
        <div className="min-h-0 overflow-y-auto">{children}</div>
        <div className="grid shrink-0 grid-cols-2 gap-2">{footer}</div>
      </section>
    </div>, document.body)
}

export function DatasetTrainedAction({ dataset, updateTrained, className, quick = false }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const [output, setOutput] = useState('')
  const [linked, setLinked] = useState(null)
  const [error, setError] = useState('')
  useUnsavedWork(open && output !== (dataset.trained_output_dir || ''))

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    apiFetch(`/api/dataset/${dataset.id}/train/lineage`, { signal: controller.signal, background: true })
      .then((data) => { if (!controller.signal.aborted) setLinked(data.nodes.length > 0) })
      .catch(() => { if (!controller.signal.aborted) setError('Could not check linked runs.') })
    return () => controller.abort()
  }, [dataset.id, open])

  const dismiss = () => { if (!busy) setOpen(false) }
  const save = async (trained) => {
    setBusy(true)
    setError('')
    try {
      await updateTrained(trainedPatch(trained, linked, output))
      setOpen(false)
      toast.success(trained ? 'Dataset marked trained.' : 'Dataset unmarked.')
    } catch (err) {
      if (open) setError(err.message)
      else toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }

  const label = dataset.trained ? 'Unmark' : 'Mark Trained'
  return (
    <>
      <button type="button" className={`${className} whitespace-nowrap`} disabled={busy}
        title={label} aria-label={quick ? `${label} ${dataset.name}` : undefined}
        aria-pressed={quick ? dataset.trained : undefined}
        onClick={() => {
          if (quick || dataset.trained) { save(!dataset.trained); return }
          setOutput(dataset.trained_output_dir || '')
          setError('')
          setLinked(null)
          setOpen(true)
        }}>
        <GraduationCap aria-hidden="true" className="h-4 w-4" />
        {!quick && label}
      </button>
      {open && (
        <TrainingActionDialog title="Mark Trained" onClose={dismiss} blocked={browsing}
          footer={<>
            <Button disabled={busy} onClick={dismiss}>Cancel</Button>
            <Button variant="primary" disabled={busy || linked === null} onClick={() => save(true)}>
              {busy ? 'Saving' : 'Mark Trained'}
            </Button>
          </>}>
          {linked === false && (
            <div className="space-y-1">
              <label htmlFor="trained-output-folder" className="block whitespace-nowrap text-sm text-content">
                Output Folder
              </label>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <Input id="trained-output-folder" type="text" value={output} disabled={busy}
                  autoComplete="off" autoCapitalize="none" spellCheck={false}
                  className="w-full min-w-0 font-mono" onChange={(event) => setOutput(event.target.value)} />
                <Button disabled={busy} onClick={() => setBrowsing(true)}>Browse</Button>
              </div>
            </div>
          )}
          {linked === null && !error && <p role="status">Checking linked runs</p>}
          {linked && <p className="text-sm text-content-muted">Uses linked LDS output.</p>}
          {error && <p role="alert" className="mt-2 break-words text-sm text-red-300">{error}</p>}
        </TrainingActionDialog>
      )}
      {browsing && createPortal(
        <FolderBrowserModal initial={output || null}
          onPick={(path) => { setOutput(path); return { ok: true } }}
          onClose={() => setBrowsing(false)} />, document.body)}
    </>
  )
}

function LinkJob({ datasetId, onLinked }) {
  const [job, setJob] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useUnsavedWork(!!job)

  const dismiss = () => {
    if (busy) return
    setJob(null)
    setError('')
  }
  const link = async (event) => {
    event.preventDefault()
    if (busy || !job.trim()) return
    setBusy(true)
    setError('')
    try {
      await postJson(`/api/dataset/${datasetId}/train/link-job`, { job: job.trim() })
      setJob(null)
      onLinked()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button className="whitespace-nowrap" onClick={() => setJob('')}>Link job</Button>
      {job !== null && (
        <TrainingActionDialog title="Link job" onClose={dismiss}
          footer={<>
            <Button disabled={busy} onClick={dismiss}>Cancel</Button>
            <Button variant="primary" type="submit" form="link-job" disabled={busy || !job.trim()}>Link</Button>
          </>}>
          <form id="link-job" onSubmit={link} className="space-y-1">
            <label htmlFor="job-name" className="block whitespace-nowrap text-sm">Job name or output folder</label>
            <Input id="job-name" className="w-full !text-base" value={job} disabled={busy}
              autoComplete="off" autoCapitalize="none" spellCheck={false}
              onChange={(event) => setJob(event.target.value)} />
            {error && <p role="alert" className="break-words text-sm text-red-300">{error}</p>}
          </form>
        </TrainingActionDialog>
      )}
    </>
  )
}

export function DatasetLoraFamily({ dataset, updateTrained, onLinked }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const selection = dataset.lora_family_override || ''
  const family = LORA_FAMILIES[dataset.lora_family]

  const save = async (value) => {
    setBusy(true)
    try {
      await updateTrained({ lora_family_override: value || null })
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[auto_minmax(0,14rem)_auto] sm:justify-start">
      <label htmlFor="dataset-lora-family" className="col-span-2 whitespace-nowrap text-sm font-medium text-content sm:col-span-1">
        LoRA Family Override
      </label>
      <Select id="dataset-lora-family" value={selection} className="w-full min-w-0 sm:max-w-56"
        disabled={busy} onChange={(event) => save(event.target.value)}>
        <option value="">{family && !selection ? `Auto (${family})` : 'Auto'}</option>
        {Object.entries(LORA_FAMILIES).map(([key, label]) => (
          <option key={key} value={key}>{label}</option>
        ))}
      </Select>
      <LinkJob datasetId={dataset.id} onLinked={onLinked} />
    </div>
  )
}
