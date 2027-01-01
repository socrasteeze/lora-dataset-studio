import { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch, postJson } from '../../api/fetchClient.js'
import { openLibraryItem, profiles } from '../../api/profiles.js'
import { externalControl, externalGroups } from '../../utils/trainingRuns.js'
import { Button } from '../common/Controls.jsx'
import { ProfileChip } from '../common/InstanceProfile.jsx'
import { useToast } from '../common/Toast.jsx'
import { ExternalLink } from '../dataset/DatasetTrainedControls.jsx'
import { ExternalProgress } from '../dataset/TrainingProgress.jsx'

const endpoint = '/api/dataset/train/external/'

export function SourceChip({ children = 'Local' }) {
  return <span className="whitespace-nowrap rounded-full border border-border bg-surface-raised px-2 py-0.5 text-xs text-content-muted">
    {children}
  </span>
}

function useRunData(url, live) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const pending = useRef(null)
  const refresh = useCallback(async () => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    try {
      const result = await apiFetch(url, { background: true, signal: controller.signal })
      if (!controller.signal.aborted) {
        setData(result)
        setError('')
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message)
    }
  }, [url])
  useEffect(() => {
    refresh()
    const timer = live ? setInterval(refresh, 10000) : undefined
    return () => { clearInterval(timer); pending.current?.abort() }
  }, [refresh, live])
  return { data, error, refresh }
}

function RunDetails({ run, targets, refresh }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const url = endpoint + run.id
  const { data, error } = useRunData(url, ['running', 'stopping', 'queued'].includes(run.status))
  const control = externalControl(run)
  const submit = async (action, body = { attempt: run.attempt }) => {
    if (busy) return
    setBusy(true)
    try {
      const result = await postJson(url + '/' + action, body, { replay: false })
      if (result.message) toast.info(result.message)
      await refresh()
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }
  const other = run.profile_id && run.profile_id !== profiles().current
  return <div className="grid min-w-0 gap-2 py-2">
    <div className={control ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-1 gap-2'}>
      {other
        ? <Button className="!min-h-11" onClick={() => openLibraryItem(run, () => {})}>Open Profile</Button>
        : <ExternalLink run={run} targets={targets} busy={busy} submit={submit} />}
      {control && <Button className="!min-h-11" disabled={busy} onClick={() => submit(control)}>
        {control === 'stop' ? 'Stop' : 'Resume'}
      </Button>}
    </div>
    {!run.owner && run.suggestions.filter(t => t.profile_id !== profiles().current).map(t =>
      <Button key={t.instance_id} className="!min-h-11" onClick={() => openLibraryItem(t, () => {})}>
        <span className="truncate">Suggested · {t.profile_name} · {t.name}</span>
      </Button>)}
    <dl className="grid min-w-0 grid-cols-2 gap-1 text-xs">
      {Object.entries(run.settings).map(([key, value]) =>
        <div key={key} className="min-w-0"><dt className="text-content-muted">{key.replaceAll('_', ' ')}</dt>
          <dd className="truncate">{value}</dd></div>)}
    </dl>
    {error && <p role="alert">{error}</p>}
    {data && <ExternalProgress data={data} />}
  </div>
}

export function ExternalRuns({ data, refresh }) {
  const [open, setOpen] = useState(null)
  const [limit, setLimit] = useState(10)
  return externalGroups(data?.external).map(([label, runs]) =>
    <section key={label} className="grid min-w-0 gap-1 text-sm">
      <h2 className="text-xs font-semibold uppercase text-content-muted">{label} ({runs.length})</h2>
      {runs.slice(0, limit).map(run => <div key={run.id} className="min-w-0 rounded-lg border border-border bg-app/40 px-2">
        <button type="button" className="grid min-h-11 w-full min-w-0 gap-1 py-2 text-left"
          disabled={!run.available} aria-expanded={open === run.id} onClick={() => setOpen(open === run.id ? null : run.id)}>
          <span className="truncate font-semibold">{run.name}{run.owner && ' · ' + run.owner.name}</span>
          <span className="flex min-w-0 items-center gap-1 text-xs">
            <SourceChip>AI Toolkit</SourceChip>
            {run.owner ? <ProfileChip row={run} /> : <SourceChip>Unassigned</SourceChip>}
            <span className="ml-auto whitespace-nowrap capitalize">{run.available ? run.status : 'Unavailable'}</span>
          </span>
          {run.step != null && run.steps > 0 && <span className="text-xs text-content-muted">{run.step}/{run.steps}</span>}
        </button>
        {open === run.id && <RunDetails run={run} targets={data.link_targets} refresh={refresh} />}
      </div>)}
      {runs.length > limit && <Button className="!min-h-11" onClick={() => setLimit(n => n + 25)}>Show More</Button>}
    </section>)
}

export function LinkedRuns({ kind, id }) {
  const { data, refresh, error } = useRunData(endpoint + kind + '/' + id, true)
  if (error) return <p role="alert">{error}</p>
  if (!data?.external?.length) return null
  return <details className="min-w-0">
    <summary className="min-h-11 cursor-pointer text-sm leading-[44px]">Training Runs ({data.external.length})</summary>
    <ExternalRuns data={data} refresh={refresh} />
  </details>
}
