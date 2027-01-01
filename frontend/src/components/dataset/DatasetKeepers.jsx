import { useEffect, useState } from 'react'
import { Star } from 'lucide-react'
import { apiFetch, postJson, putJson } from '../../api/fetchClient'
import { formatBytes } from '../../utils/fullBackup'
import { Button, IconButton, Select } from '../common/Controls.jsx'
import { useToast } from '../common/Toast'
import { TrainingActionDialog } from './DatasetTrainedControls'
import { canFinalizeCheckpoints } from './datasetTraining.js'

function FinalizePlan({ preview }) {
  return (
    <div className="space-y-3 text-sm text-content">
      <div>
        <h3 className="font-medium">Destination</h3>
        <p className="break-all text-content-muted">{preview.destination}</p>
      </div>
      <div>
        <h3 className="whitespace-nowrap font-medium">Copy to Destination</h3>
        <ul className="space-y-1 break-all">
          {preview.copies.map((file) => (
            <li key={file.id}>
              {file.path}
              <span className="block text-content-muted">
                {file.action === 'skip' ? `Skip: ${file.target}` : `→ ${file.target}`}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="whitespace-nowrap font-medium">Recycle Files</h3>
        {preview.recycle.length ? (
          <ul className="space-y-1 break-all text-content-muted">
            {preview.recycle.map((file) => <li key={file.id}>{file.path}</li>)}
          </ul>
        ) : <p className="text-content-muted">None</p>}
      </div>
      <p>Space Freed After Emptying: {formatBytes(preview.bytes_freed)}</p>
    </div>
  )
}

function ArchivePlan({ preview }) {
  const folders = [preview.dataset, ...preview.runs]
  return (
    <div className="space-y-3 text-sm text-content">
      <ul className="space-y-2 break-all">
        {folders.map((folder) => (
          <li key={folder.from}>
            {folder.from}
            <span className="block text-content-muted">→ {folder.to}</span>
          </li>
        ))}
      </ul>
      <p className="whitespace-nowrap">Total Size: {formatBytes(folders.reduce((total, folder) => total + folder.bytes, 0))}</p>
    </div>
  )
}

function CheckpointActionDialog({ baseUrl, action, onClose, onChanged }) {
  const toast = useToast()
  const [policy, setPolicy] = useState('skip')
  const [plan, setPlan] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const finalize = action === 'finalize'
  const title = finalize ? 'Finalize' : 'Move to Archive'
  const preview = plan?.policy === policy && plan.attempt === attempt ? plan.data : null
  const canConfirm = preview && (!finalize || preview.copies.length > 0)

  useEffect(() => {
    const controller = new AbortController()
    postJson(`${baseUrl}/${action}/preview`, finalize ? { on_collision: policy } : {},
      { signal: controller.signal, background: true })
      .then((data) => { if (!controller.signal.aborted) setPlan({ data, policy, attempt }) })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [baseUrl, action, finalize, policy, attempt])

  const dismiss = () => { if (!busy) onClose() }
  const submit = async () => {
    setBusy(true)
    try {
      const result = finalize
        ? await postJson(`${baseUrl}/finalize`, { on_collision: policy })
        : await postJson(`${baseUrl}/archive/move`, {})
      if (finalize) {
        const skipped = result.copies.filter((file) => file.action === 'skip').length
        toast.success(`Copied: ${result.copies.length - skipped}. Skipped: ${skipped}. Recycled: ${result.recycled.length}.`)
      } else if (result.source_retained) {
        toast.warning('Archived. Some source folders remain.')
      } else {
        toast.success('Dataset moved to archive.')
      }
      onClose()
    } catch (err) {
      const recycled = err.body?.recycled?.length
      setError(recycled ? `${err.message} Recycled: ${recycled}.` : err.message)
    } finally {
      onChanged()
      setBusy(false)
    }
  }

  return (
    <TrainingActionDialog title={title} onClose={dismiss}
      footer={<>
        <Button disabled={busy} onClick={dismiss}>Cancel</Button>
        <Button variant="primary" disabled={busy || !canConfirm || Boolean(error)} onClick={submit}>
          {busy ? (finalize ? 'Finalizing' : 'Moving') : (finalize ? 'Finalize' : 'Move')}
        </Button>
      </>}>
      {plan?.data.copies?.some((file) => file.collision) && (
        <div className="mb-3 grid gap-1 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-2">
          <label htmlFor="checkpoint-collision" className="whitespace-nowrap text-sm">Existing Files</label>
          <Select id="checkpoint-collision" className="w-full min-w-0 sm:max-w-40" disabled={busy}
            value={policy} onChange={(event) => {
              setError('')
              setPolicy(event.target.value)
              setAttempt((value) => value + 1)
            }}>
            <option value="skip">Skip</option>
            <option value="rename">Rename</option>
          </Select>
        </div>
      )}
      {error ? (
        <div className="space-y-2">
          <p role="alert" className="break-words text-sm text-red-300">{error}</p>
          <Button onClick={() => { setError(''); setAttempt((value) => value + 1) }}>Retry Preview</Button>
        </div>
      ) : !preview ? (
        <p role="status" className="text-sm text-content-muted">Loading Preview</p>
      ) : !canConfirm ? (
        <p role="status" className="text-sm text-content-muted">No starred checkpoints.</p>
      ) : finalize ? <FinalizePlan preview={preview} /> : <ArchivePlan preview={preview} />}
    </TrainingActionDialog>
  )
}

export default function DatasetKeepers({ dataset, visible, checkpointCount, onChanged }) {
  const toast = useToast()
  const baseUrl = `/api/datasets/${dataset.id}`
  const [checkpoints, setCheckpoints] = useState([])
  const [archiveReady, setArchiveReady] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [revision, setRevision] = useState(0)
  const [starring, setStarring] = useState(false)
  const [action, setAction] = useState(null)

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    const options = { signal: controller.signal, background: true }
    setLoading(true)
    setLoadError('')
    apiFetch(`${baseUrl}/checkpoints`, options)
      .then((data) => { if (!controller.signal.aborted) setCheckpoints(data.checkpoints) })
      .catch((err) => { if (!controller.signal.aborted) setLoadError(err.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [baseUrl, visible, dataset.trained, dataset.trained_output_dir, checkpointCount, revision])

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    apiFetch('/api/settings', { signal: controller.signal, background: true })
      .then((data) => {
        if (!controller.signal.aborted) setArchiveReady(Boolean(data.config?.paths?.archive_root?.trim()))
      })
      .catch(() => { if (!controller.signal.aborted) setArchiveReady(null) })
    return () => controller.abort()
  }, [visible, revision])

  const toggleStar = async (file) => {
    setStarring(true)
    try {
      const updated = await putJson(`${baseUrl}/checkpoints/star`, { path: file.path, starred: !file.starred })
      setCheckpoints((rows) => rows.map((row) => row.id === updated.id ? updated : row))
    } catch (err) {
      toast.error(err.message)
    } finally {
      setStarring(false)
    }
  }

  if (!visible || (!dataset.trained && !checkpoints.length && !loadError && !action)) return null
  const blocked = loading || Boolean(loadError) || starring
  return (
    <section id="ds-keepers" className="lds-section min-w-0 space-y-3 scroll-mt-20" aria-labelledby="ds-keepers-title">
      <h3 id="ds-keepers-title" className="whitespace-nowrap font-semibold text-content">Checkpoints</h3>
      {loadError && (
        <div className="space-y-2">
          <p role="alert" className="break-words text-sm text-red-300">{loadError}</p>
          <Button onClick={() => setRevision((value) => value + 1)}>Reload Checkpoints</Button>
        </div>
      )}
      {loading && <p role="status" className="text-sm text-content-muted">Loading Checkpoints</p>}
      {!loading && !loadError && !checkpoints.length && <p className="text-sm text-content-muted">No checkpoints.</p>}
      <ul className="divide-y divide-border empty:hidden">
        {checkpoints.map((file) => (
          <li key={file.id} className="flex min-w-0 items-center gap-2 py-2">
            {file.sample_urls?.[0] && (
              <img src={file.sample_urls[0]} alt="Checkpoint sample" loading="lazy"
                className="h-12 w-12 shrink-0 rounded object-cover" />
            )}
            <div className="min-w-0 flex-1">
              <p title={file.path} className="truncate text-sm font-medium text-content">{file.filename}</p>
              <p className="whitespace-nowrap text-xs text-content-muted">
                {formatBytes(file.size_bytes)} · {new Date(file.mtime).toLocaleDateString()}
              </p>
            </div>
            {file.source === 'external' ? <span className="whitespace-nowrap text-xs text-content-muted">Read Only</span> :
              <IconButton label={`Keeper: ${file.filename}`} title={file.starred ? 'Remove Star' : 'Star Checkpoint'}
                aria-pressed={file.starred} disabled={blocked} onClick={() => toggleStar(file)}>
                <Star aria-hidden="true" className={`h-4 w-4 ${file.starred ? 'fill-current text-teal-300' : ''}`} />
              </IconButton>}
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
        <Button variant="primary" disabled={blocked || !canFinalizeCheckpoints(checkpoints)}
          onClick={() => setAction('finalize')}>Finalize</Button>
        <Button disabled={blocked || !archiveReady}
          title={archiveReady === false ? 'Set archive root in Settings' : undefined}
          onClick={() => setAction('archive')}>Move to Archive</Button>
      </div>
      {action && <CheckpointActionDialog baseUrl={baseUrl} action={action} onClose={() => setAction(null)}
        onChanged={() => {
          setLoading(true)
          setRevision((value) => value + 1)
          onChanged()
        }} />}
    </section>
  )
}
