import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { apiFetch, postJson } from '../../api/fetchClient'
import { Button, Input, Select } from '../common/Controls.jsx'
import { jobLabel, jobRuns } from './imageSources.js'

const fields = [
  ['nsfw', 'NSFW', ['None', 'Soft', 'Mature', 'X']],
  ['sort', 'Sort', ['Most Reactions', 'Most Comments', 'Newest']],
  ['period', 'Period', ['AllTime', 'Year', 'Month', 'Week', 'Day']],
]
const fieldClass = 'w-full min-w-0 !text-base lg:!text-sm'

export default function CivitaiPanel({ banks, onImported }) {
  const [open, setOpen] = useState(false)
  const [catalog, setCatalog] = useState(null)
  const [query, setQuery] = useState('')
  const [name, setName] = useState(null)
  const [target, setTarget] = useState('')
  const [limit, setLimit] = useState('50')
  const [options, setOptions] = useState({ nsfw: 'None', sort: 'Most Reactions', period: 'AllTime' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const imported = useRef(onImported)
  const counts = useRef(null)
  imported.current = onImported

  const refresh = useCallback(async () => {
    const next = await apiFetch('/api/image-sources', { background: true })
    const jobs = next.jobs.filter((job) => job.provider === 'civitai' && job.options?.auto_import)
    const previous = counts.current
    counts.current = new Map(jobs.map((job) => [job.id, job.imported_count]))
    setCatalog({ ...next, jobs })
    if (previous && jobs.some((job) => job.imported_count > (previous.get(job.id) || 0))) {
      imported.current?.()
    }
  }, [])

  const active = catalog?.jobs.some(jobRuns)
  useEffect(() => {
    if (!open && !active) return
    const poll = () => refresh().catch(() => setError('Could not load Civitai jobs.'))
    poll()
    const timer = setInterval(poll, 2500)
    return () => clearInterval(timer)
  }, [active, open, refresh])

  async function submit(path, body) {
    setBusy(true)
    setError('')
    try {
      await postJson(path, body)
      await refresh()
    } catch (err) {
      setError(err.message || 'Could not update Civitai jobs.')
    } finally {
      setBusy(false)
    }
  }

  const bankName = name ?? query.trim().slice(0, 100)
  return <details className="lds-section group min-w-0 py-2" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold">
      <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 group-open:rotate-180" />
      Civitai
    </summary>
    <form className="grid min-w-0 grid-cols-2 items-end gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6"
      onSubmit={(event) => {
        event.preventDefault()
        submit('/api/image-sources/jobs', {
          provider: 'civitai', query, limit: Number(limit), ...options,
          nsfw: catalog?.civitai_key ? options.nsfw : 'None',
          destination: 'bank', target_id: target ? Number(target) : null,
          name: target ? undefined : bankName,
        })
      }}>
      <label className="col-span-full min-w-0">Query
        <Input className={fieldClass} value={query} onChange={(event) => setQuery(event.target.value)}
          maxLength={500} required autoComplete="off" />
      </label>
      <label className="min-w-0">Limit
        <Input className={fieldClass} type="number" min={1} max={catalog?.max_items ?? 1000} step={1}
          value={limit} onChange={(event) => setLimit(event.target.value)} required />
      </label>
      {fields.map(([key, label, values]) => {
        const locked = key === 'nsfw' && !catalog?.civitai_key
        return <label key={key} className="min-w-0">{label}
          <Select className={fieldClass} value={locked ? 'None' : options[key]} disabled={locked}
            onChange={(event) => setOptions((old) => ({ ...old, [key]: event.target.value }))}>
            {values.map((value) => <option key={value} value={value}>{value === 'AllTime' ? 'All Time' : value}</option>)}
          </Select>
        </label>
      })}
      <label className="min-w-0">Bank
        <Select className={fieldClass} value={target} onChange={(event) => setTarget(event.target.value)}>
          <option value="">New</option>
          {banks.map((bank) => <option value={bank.id} key={bank.id}>{bank.name}</option>)}
        </Select>
      </label>
      {!target && <label className="min-w-0">Bank Name
        <Input className={fieldClass} value={bankName} maxLength={100} required
          onChange={(event) => setName(event.target.value)} />
      </label>}
      <Button className="col-span-full w-full" type="submit" variant="primary"
        disabled={busy || !catalog || !query.trim()}>Queue</Button>
    </form>
    {error && <p role="alert" className="mt-2 break-words text-sm text-rose-300">{error}</p>}
    {!!catalog?.jobs.length && <ul aria-label="Civitai Jobs" className="mt-2 space-y-1 text-sm">
      {catalog.jobs.slice(0, 5).map((job) => {
        const running = jobRuns(job)
        const resumable = ['cancelled', 'failed', 'interrupted'].includes(job.state)
        const action = running ? 'stop' : 'resume'
        return <li key={job.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_6rem] items-center gap-2">
          <div className="min-w-0 break-words">
            <strong>{job.name}</strong> <span className="text-content-muted">{jobLabel(job)}</span>
            {job.error && <div className="text-content-muted">{job.error}</div>}
          </div>
          {(running || resumable) && <Button className="w-full" size="sm" disabled={busy}
            onClick={() => submit(`/api/image-sources/jobs/${job.id}/${action}`)}>
            {running ? 'Stop' : 'Resume'}
          </Button>}
        </li>
      })}
    </ul>}
  </details>
}
