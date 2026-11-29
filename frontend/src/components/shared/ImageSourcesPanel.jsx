import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, Expand } from 'lucide-react'
import { apiFetch, postJson } from '../../api/fetchClient'
import { btnClass, Input, Select } from '../common/Controls.jsx'
import FolderPickerField from '../common/FolderPicker.jsx'
import InstallRunner from '../setup/InstallRunner'
import SourceImagePreview from './SourceImagePreview'
import { useUnsavedWork } from '../../hooks/useUnsavedWork.js'
import PasswordInput from '../common/PasswordInput.jsx'
import { SOURCE_NAMES, isCivitaiImageUrl, jobLabel, jobRuns, sourceLink, sourceName, sourceProvider, sourceTags } from './imageSources.js'

const CIVITAI_FIELDS = [
  ['nsfw', 'NSFW', ['None', 'Soft', 'Mature', 'X']],
  ['sort', 'Sort', ['Most Reactions', 'Most Comments', 'Newest']],
  ['period', 'Period', ['AllTime', 'Year', 'Month', 'Week', 'Day']],
]
const civitaiOptions = (saved) => Object.fromEntries(CIVITAI_FIELDS.map(([key, , values]) =>
  [key, values.includes(saved?.[key]) ? saved[key] : values[0]]))
const CREDENTIAL_FIELDS = [['username', 'Username'], ['password', 'Password'], ['api_key', 'API Key'],
  ['user_id', 'User ID'], ['cookies', 'Cookies'], ['access_token', 'Access Token'],
  ['access_token_secret', 'Token Secret'], ['client_id', 'Client ID'],
  ['client_secret', 'Client Secret'], ['refresh_token', 'Refresh Token']]
const emptyCredentials = () => Object.fromEntries(CREDENTIAL_FIELDS.map(([key]) => [key, '']))

export default function ImageSourcesPanel({ datasetId, datasetName, banks = [], disabled = false, onImported }) {
  const [open, setOpen] = useState(false)
  const [catalog, setCatalog] = useState(null)
  const [jobId, setJobId] = useState('')
  const [job, setJob] = useState(null)
  const [provider, setProvider] = useState('')
  const [url, setUrl] = useState('')
  const [tags, setTags] = useState('')
  const [query, setQuery] = useState('')
  const [civitai, setCivitai] = useState(civitaiOptions)
  const [name, setName] = useState('Source Import')
  const [target, setTarget] = useState('')
  const [saveFolder, setSaveFolder] = useState('')
  const [limit, setLimit] = useState(200)
  const [engine, setEngine] = useState('auto')
  const [media, setMedia] = useState('images')
  const [extractor, setExtractor] = useState('')
  const [extractorsDir, setExtractorsDir] = useState('')
  const [folderDirty, setFolderDirty] = useState(false)
  const folderTouched = useRef(false)
  const [filter, setFilter] = useState('')
  const [offset, setOffset] = useState(0)
  const [credentials, setCredentials] = useState(emptyCredentials)
  const [credentialOwner, setCredentialOwner] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [newScanOpen, setNewScanOpen] = useState(false)
  const [previewId, setPreviewId] = useState(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [hidden, setHidden] = useState(null)
  const generation = useRef(0)
  const fetching = useRef(false)
  const changing = useRef(false)
  const importedCallback = useRef(onImported)
  importedCallback.current = onImported
  const seen = useRef('')
  const scope = datasetId ? `dataset-${datasetId}` : 'bank'
  const skipDraft = useRef(true)
  const credentialDirty = Object.values(credentials).some(Boolean)
  useUnsavedWork(folderDirty || credentialDirty)
  const jobs = (catalog?.jobs || []).filter((entry) => datasetId
    ? entry.destination === 'dataset' && entry.target_id === datasetId : entry.destination === 'bank')
  const showScan = newScanOpen || jobs.length === 0 || folderDirty
  const scanUrl = url.trim()
  const civitaiPreset = provider === 'civitai' && !scanUrl
  const civitaiScan = civitaiPreset || isCivitaiImageUrl(scanUrl)
  const hasScanSource = Boolean(scanUrl || (civitaiPreset ? query.trim() : provider && provider !== 'pawchive' && tags.trim()))
  const credentialSource = credentialDirty ? credentialOwner
    : showScan ? sourceProvider(scanUrl, provider) : job?.provider || ''
  const active = jobRuns(job)
  const controlsDisabled = busy || active || disabled
  const button = `${btnClass({ size: 'md' })} min-w-0 font-semibold`
  const primaryButton = `${btnClass({ variant: 'primary' })} min-w-0 w-full`
  const canSetSaveFolder = catalog?.bank_save_folder === true
  const bankName = job?.target_name || (!canSetSaveFolder && banks.find((bank) => bank.id === job?.target_id)?.name)
  const destination = job?.destination === 'dataset' ? (datasetName || 'Current Dataset')
    : job?.target_id ? (bankName || `Bank #${job.target_id}`)
      : `${job?.name || 'Source Import'} (New Bank)`
  const previewItems = (job?.items || []).filter((item) => item.kind === 'image' && (item.preview || item.downloaded))
  const previewCandidates = (job?.items || []).filter((item) => item.kind === 'image')
  const readyImport = job?.ready_import_count || 0
  const recoverable = ['failed', 'cancelled', 'interrupted'].includes(job?.state)
  const autoImport = job?.options?.auto_import === true
  const newBank = !datasetId && !target
  const fieldGrid = 'grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,140px),1fr))] gap-2 sm:grid-cols-2 lg:grid-cols-4'
  const fieldLabel = 'block min-w-0 space-y-1 whitespace-nowrap text-sm'
  const fieldId = (field) => `image-source-${scope}-${field}`

  const refresh = useCallback(async () => {
    if (fetching.current || changing.current) return
    fetching.current = true
    const version = generation.current
    try {
      const next = await apiFetch('/api/image-sources', { background: true })
      if (version !== generation.current) return
      setCatalog(next)
      if (!folderTouched.current) setExtractorsDir(next.settings?.extractors_dir || '')
      const jobs = next.jobs.filter((entry) => datasetId
        ? entry.destination === 'dataset' && entry.target_id === datasetId : entry.destination === 'bank')
      const selected = jobId || jobs[0]?.id
      if (!jobId && selected) { setJobId(selected); return }
      if (selected) {
        const query = new URLSearchParams({ offset: String(offset), q: filter })
        const detail = await apiFetch(`/api/image-sources/jobs/${selected}?${query}`, { background: true })
        if (version !== generation.current) return
        setJob(detail)
        const receipt = `${detail.id}:${detail.imported_count}`
        if (detail.imported_count && seen.current !== receipt) {
          seen.current = receipt
          importedCallback.current?.()
        }
      }
    } catch (failure) {
      if (version === generation.current) setError(failure.message)
    } finally { fetching.current = false }
  }, [datasetId, jobId, offset, filter])

  useEffect(() => {
    generation.current += 1
    if (!open) return undefined
    refresh()
    const timer = setInterval(refresh, 1500)
    return () => { generation.current += 1; clearInterval(timer) }
  }, [open, refresh])

  useEffect(() => {
    setJobId(''); setJob(null); setOffset(0); setFilter('')
    setNewScanOpen(false); setPreviewId(null)
    skipDraft.current = true
    try {
      const draft = JSON.parse(sessionStorage.getItem(`image-source-draft:${scope}`) || '{}')
      setProvider(SOURCE_NAMES[draft.provider] ? draft.provider : '')
      setUrl(typeof draft.url === 'string' ? draft.url : '')
      setTags(typeof draft.tags === 'string' ? draft.tags : '')
      setQuery(typeof draft.query === 'string' ? draft.query : '')
      setCivitai(civitaiOptions(draft.civitai))
      setName(typeof draft.name === 'string' ? draft.name : 'Source Import')
      setSaveFolder(typeof draft.saveFolder === 'string' ? draft.saveFolder : '')
      setLimit(Number.isInteger(draft.limit) ? draft.limit : 200)
      setTarget(typeof draft.target === 'string' ? draft.target : '')
      setEngine(['gallery-dl', 'yt-dlp'].includes(draft.engine) ? draft.engine : 'auto')
      setMedia(['videos', 'all'].includes(draft.media) ? draft.media : 'images')
      setExtractor(typeof draft.extractor === 'string' ? draft.extractor : '')
    } catch { /* Storage can be unavailable in private sessions. */ }
    setCredentials(emptyCredentials()); setCredentialOwner('')
  }, [scope])

  useEffect(() => {
    if (skipDraft.current) { skipDraft.current = false; return }
    try { sessionStorage.setItem(`image-source-draft:${scope}`, JSON.stringify({ provider, url, tags, query, civitai, name, saveFolder, limit: Number(limit), target, engine, media, extractor })) }
    catch { /* The form remains available when storage is unavailable. */ }
  }, [scope, provider, url, tags, query, civitai, name, saveFolder, limit, target, engine, media, extractor])

  // Settings > Shared Service Access can hide this panel. A failed read shows it.
  useEffect(() => {
    let live = true
    apiFetch('/api/settings', { background: true })
      .then((data) => { if (live) setHidden(data.config?.image_sources?.hidden === true) })
      .catch(() => { if (live) setHidden(false) })
    return () => { live = false }
  }, [])

  useEffect(() => { setCredentials(emptyCredentials()); setConfirmClear(false) }, [credentialSource])
  useEffect(() => { setPreviewId(null) }, [jobId, offset, filter])

  async function perform(action) {
    generation.current += 1
    changing.current = true
    setBusy(true); setError(''); setNotice('')
    try {
      await action()
      changing.current = false
      await refresh()
    } catch (failure) { setError(failure.message) }
    finally { changing.current = false; setBusy(false) }
  }

  const select = (ids, selected, all = false) => {
    const previous = job
    const affected = new Set(ids)
    setJob((current) => {
      if (!current) return current
      const delta = current.items.filter((item) => affected.has(item.id) && item.selected !== selected).length
      return { ...current,
        selected_count: all ? (selected ? current.count : 0) : current.selected_count + (selected ? delta : -delta),
        items: current.items.map((item) => all || affected.has(item.id) ? { ...item, selected } : item),
      }
    })
    return perform(async () => {
      try { await postJson(`/api/image-sources/jobs/${jobId}/selection`, { ids, selected, all }) }
      catch (failure) { setJob(previous); throw failure }
    })
  }
  const run = (action, body = {}) => perform(async () => {
    await postJson(`/api/image-sources/jobs/${jobId}/${action}`, body)
  })

  if (hidden !== false) return null

  return (
    <>
      <details id={`image-sources-${scope}`} className="lds-section min-w-0 py-2"
        onToggle={(event) => setOpen(event.currentTarget.open)} data-probe-panel="image-sources">
        <summary className="flex min-h-10 cursor-pointer items-center gap-2 text-base font-semibold lg:min-h-8">
          <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />Image Sources
        </summary>
        {open && <div className="grid min-w-0 gap-3 pt-3 [&_input]:!text-base [&_select]:!text-base">
          <div className="min-w-0 space-y-3 empty:hidden">
            {error && <p role="alert" className="break-words text-sm text-red-300">{error}</p>}
            {notice && <p role="status" className="text-sm text-content-muted">{notice}</p>}
            {!catalog && !error && <p role="status" className="text-sm text-content-muted">Loading Sources...</p>}
            {!catalog && error && <button type="button" className={button} onClick={() => { setError(''); refresh() }}>Retry</button>}
            {catalog && !catalog.capability?.ok && <div className="space-y-2 rounded border border-border p-3 [&_button]:text-sm">
              <InstallRunner action="image_source_extras" buttonLabel="Install Sources" onDone={refresh} />
            </div>}
          </div>
          {catalog && <>
            <div className="grid min-w-0 gap-3">
              <div className="flex min-h-10 items-center lg:min-h-8">
                {jobs.length > 0 ? <button type="button" className={button} aria-expanded={showScan}
                aria-controls={`${fieldId('new-scan')} ${fieldId('scan-actions')} ${fieldId('advanced')}`}
                disabled={busy || credentialDirty || folderDirty} onClick={() => { setNewScanOpen((value) => !value); setError(''); setNotice('') }}>
                  <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${showScan ? 'rotate-180' : ''}`} />New Scan
                </button> : <h3 className="text-sm font-semibold">New Scan</h3>}
              </div>
              {showScan ? <section id={fieldId('new-scan')} aria-label="New Scan"
                onFocusCapture={() => setNewScanOpen(true)} className="min-w-0 space-y-3">
                <div className={fieldGrid}>
                  <label htmlFor={fieldId('provider')} className={fieldLabel}>Search Preset
                    <Select id={fieldId('provider')} aria-label="Search Preset" value={provider} disabled={busy || credentialDirty}
                      onChange={(event) => setProvider(event.target.value)} className="w-full">
                      <option value="">Any Source URL</option>
                      {Object.entries(SOURCE_NAMES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </Select>
                  </label>
                  <label htmlFor={fieldId('url')} className={fieldLabel}>URL
                    <Input id={fieldId('url')} value={url} disabled={busy || credentialDirty} autoComplete="off"
                      onChange={(event) => setUrl(event.target.value)} placeholder="https://" className="w-full" />
                  </label>
                  {civitaiPreset && <>
                    <label htmlFor={fieldId('query')} className={fieldLabel}>Query
                      <Input id={fieldId('query')} value={query} disabled={busy} maxLength={500} autoComplete="off"
                        onChange={(event) => setQuery(event.target.value)} className="w-full" />
                    </label>
                    {CIVITAI_FIELDS.map(([key, label, values]) => {
                      const locked = key === 'nsfw' && !catalog.civitai_key
                      return <label key={key} htmlFor={fieldId(key)} className={fieldLabel}>{label}
                        <Select id={fieldId(key)} value={locked ? 'None' : civitai[key]} disabled={busy || locked}
                          onChange={(event) => setCivitai((old) => ({ ...old, [key]: event.target.value }))} className="w-full">
                          {values.map((value) => <option key={value} value={value}>{value === 'AllTime' ? 'All Time' : value}</option>)}
                        </Select>
                      </label>
                    })}
                  </>}
                  {provider && provider !== 'pawchive' && !scanUrl && !civitaiPreset && <label htmlFor={fieldId('tags')} className={fieldLabel}>Tag Query
                    <Input id={fieldId('tags')} value={tags} disabled={busy}
                      onChange={(event) => setTags(event.target.value)} className="w-full" />
                  </label>}
                  {!datasetId && <>
                    <label htmlFor={fieldId('bank')} className={fieldLabel}>Destination
                      <Select id={fieldId('bank')} aria-label="Destination" value={target} disabled={busy}
                        onChange={(event) => setTarget(event.target.value)} className="w-full">
                        <option value="">New Bank</option>
                        {banks.map((bank) => <option key={bank.id} value={bank.id}>{bank.name}</option>)}
                      </Select>
                    </label>
                    {newBank && <>
                      <label htmlFor={fieldId('name')} className={fieldLabel}>Bank Name
                        <Input id={fieldId('name')} value={name} maxLength="100" disabled={busy}
                          onChange={(event) => setName(event.target.value)} className="w-full" />
                      </label>
                      {canSetSaveFolder && <fieldset disabled={busy} className="col-span-full min-w-0 lg:col-span-2">
                        <FolderPickerField id={fieldId('save-folder')} label="Save Folder" value={saveFolder}
                          onChange={setSaveFolder} inputProps={{ autoComplete: 'off' }} />
                      </fieldset>}
                    </>}
                  </>}
                </div>
              </section> : null}
              {showScan ? <div id={fieldId('scan-actions')} className="min-w-0 space-y-2">
                <button type="button" className={primaryButton} disabled={busy || disabled || credentialDirty || folderDirty || !hasScanSource || !catalog.capability?.ok}
                  onClick={() => perform(async () => {
                    const created = await postJson('/api/image-sources/jobs', {
                      provider, url: scanUrl, tags, limit: Number(limit), destination: datasetId ? 'dataset' : 'bank',
                      target_id: datasetId || (target ? Number(target) : null), name: name.trim(), engine, media, extractor,
                      ...(newBank && canSetSaveFolder && { save_folder: saveFolder }),
                      ...(civitaiPreset && { ...civitai, query, nsfw: catalog.civitai_key ? civitai.nsfw : 'None' }),
                    })
                    setJobId(created.id); setJob(null); setOffset(0); setFilter(''); setNewScanOpen(false)
                    if (newBank && canSetSaveFolder) {
                      setSaveFolder('')
                      importedCallback.current?.()
                    }
                  })}>Scan</button>
              </div> : null}
              {showScan ? <div id={fieldId('advanced')} className="min-w-0">
                <details className="group min-w-0 border-t border-border pt-2">
                  <summary className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium lg:min-h-8">
                    <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180" />Advanced
                  </summary>
                  <div className="min-w-0 space-y-3 pt-2">
                    <div className={fieldGrid}>
                      <label htmlFor={fieldId('limit')} className={fieldLabel}>Scan Limit
                        <Input id={fieldId('limit')} type="number" min="1" max={catalog.max_items ?? 1000} value={limit} disabled={busy}
                          onChange={(event) => setLimit(event.target.value)} className="w-full" />
                      </label>
                      {!civitaiScan && <>
                        <label htmlFor={fieldId('engine')} className={fieldLabel}>Downloader
                          <Select id={fieldId('engine')} aria-label="Downloader" value={engine} disabled={busy}
                            onChange={(event) => setEngine(event.target.value)} className="w-full">
                            <option value="auto">Auto</option><option value="gallery-dl">gallery-dl</option><option value="yt-dlp">yt-dlp</option>
                          </Select>
                        </label>
                        <label htmlFor={fieldId('media')} className={fieldLabel}>Select Media
                          <Select id={fieldId('media')} aria-label="Select Media" value={media} disabled={busy}
                            onChange={(event) => setMedia(event.target.value)} className="w-full">
                            <option value="images">Images And ZIPs</option><option value="videos">Videos</option><option value="all">All Media</option>
                          </Select>
                        </label>
                      </>}
                    </div>
                    <h4 className="text-sm font-semibold">Extractor Settings</h4>
                    {!civitaiScan && <>
                      <label htmlFor={fieldId('extractor')} className={fieldLabel}>Extractor Name
                        <Input id={fieldId('extractor')} value={extractor} disabled={busy} maxLength="80"
                          onChange={(event) => setExtractor(event.target.value)} className="w-full" />
                      </label>
                    </>}
                    <fieldset disabled={busy || active} className="min-w-0 space-y-2">
                      <FolderPickerField id={fieldId('extractors-dir')} label="Extractor Folder" value={extractorsDir}
                        onChange={(value) => { folderTouched.current = true; setFolderDirty(true); setExtractorsDir(value) }}
                        fieldClassName="min-w-0 w-full" />
                      <div className={folderDirty ? 'grid grid-cols-2 gap-2' : 'grid'}>
                        <button type="button" className={button} onClick={() => perform(async () => {
                          const saved = await postJson('/api/image-sources/settings', { extractors_dir: extractorsDir })
                          setExtractorsDir(saved.extractors_dir); setFolderDirty(false); folderTouched.current = false
                          setNotice('Extractor folder saved.')
                        })}>Save Folder</button>
                        {folderDirty && <button type="button" className={button} onClick={() => {
                          setExtractorsDir(catalog.settings?.extractors_dir || ''); setFolderDirty(false); folderTouched.current = false
                        }}>Reset Folder</button>}
                      </div>
                    </fieldset>
                  </div>
                </details>
              </div> : null}
              {credentialSource !== 'civitai' && <details className="group border-t border-border pt-2">
                <summary className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium lg:min-h-8">
                  <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180" />Credentials
                </summary>
                {credentialSource && <p className="mb-2 text-sm text-content-muted">{sourceName(credentialSource)}</p>}
                <div className={fieldGrid}>
                  {CREDENTIAL_FIELDS.map(([key, label]) =>
                    <label key={key} htmlFor={fieldId(key)} className={fieldLabel}>{label}
                      <PasswordInput key={`${credentialSource}:${key}`} label={label} id={fieldId(key)} autoComplete="new-password" value={credentials[key]} disabled={busy || !credentialSource}
                        onChange={(event) => { setCredentialOwner(credentialSource); setCredentials((old) => ({ ...old, [key]: event.target.value })) }} className="w-full" />
                    </label>)}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button type="button" className={button} disabled={busy || !credentialSource || !credentialDirty} onClick={() => perform(async () => {
                    await postJson(`/api/image-sources/credentials/${encodeURIComponent(credentialSource)}`, credentials)
                    setCredentials(emptyCredentials()); setNotice('Source credentials saved.')
                  })}>Save Credentials</button>
                  {credentialDirty && <button type="button" className={button} disabled={busy} onClick={() => setCredentials(emptyCredentials())}>Discard Draft</button>}
                  {!confirmClear && <button type="button" className={`${button} ${credentialDirty ? 'col-span-2' : ''}`}
                    disabled={busy || !credentialSource} onClick={() => setConfirmClear(true)}>Clear Credentials</button>}
                </div>
                {confirmClear && <div role="alert" className="mt-2 space-y-2">
                  <p className="text-sm text-content-muted">This removes all saved credentials for {sourceName(credentialSource)}.</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" className={`${btnClass({ variant: 'danger' })} min-w-0`} disabled={busy} onClick={() => perform(async () => {
                      await postJson(`/api/image-sources/credentials/${encodeURIComponent(credentialSource)}`, { clear: true })
                      setCredentials(emptyCredentials()); setConfirmClear(false); setNotice('Source credentials cleared.')
                    })}>Confirm Clear</button>
                    <button type="button" className={button} disabled={busy} onClick={() => setConfirmClear(false)}>Cancel</button>
                  </div>
                </div>}
              </details>}
            </div>
            <section className="grid min-w-0 gap-3 border-t border-border pt-3" aria-labelledby={fieldId('current-job')}>
              <h3 id={fieldId('current-job')} className="text-sm font-semibold">Current Job</h3>
              <div className={fieldGrid}>
                {jobs.length > 0 && <label htmlFor={fieldId('jobs')} className={fieldLabel}>Jobs
                  <Select id={fieldId('jobs')} aria-label="Jobs" className="w-full" value={jobId}
                    disabled={busy || credentialDirty}
                    onChange={(event) => { setJobId(event.target.value); setJob(null); setOffset(0); setError(''); setNotice(''); if (!folderDirty) setNewScanOpen(false) }}>
                    {jobs.map((entry) => <option key={entry.id} value={entry.id}>{sourceName(entry.provider)} · {entry.name} · {jobLabel(entry)}</option>)}
                  </Select>
                </label>}
                {jobId && !job && <p role="status" className="text-sm text-content-muted">Loading Job...</p>}
                {job && <>
                  <label htmlFor={fieldId('job-source')} className={fieldLabel}>Source URL
                    <Input id={fieldId('job-source')} value={job.url} readOnly className="w-full" />
                  </label>
                  <label htmlFor={fieldId('job-destination')} className={fieldLabel}>Import Destination
                    <Input id={fieldId('job-destination')} value={destination} readOnly className="w-full" />
                  </label>
                  <div className={fieldLabel}>
                    <p>Status</p>
                    <div role="status" className="grid min-w-0 gap-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                        <span>{jobLabel(job)}</span><span>{job.done}/{job.total || job.done}</span>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                        {!autoImport && <span>{job.selected_count} Selected</span>}
                        <span>{job.downloaded_count} Downloaded</span><span>{job.imported_count} Imported</span>
                      </div>
                    </div>
                  </div>
                </>}
                {!jobId && <p className="text-sm text-content-muted">No jobs yet.</p>}
              </div>
              {job && <>
                {job.error && <p className="break-words text-sm text-amber-200">{job.error}</p>}
                <div data-source-actions className={`grid grid-cols-2 gap-2 ${autoImport ? '' : 'sm:grid-cols-3 lg:grid-cols-6'}`}>
                  {!autoImport && <button type="button" className={button} disabled={controlsDisabled} onClick={() => run('scan')}>Scan More</button>}
                  <button type="button" className={button} disabled={controlsDisabled} onClick={() => run('rescan')}>Rescan</button>
                  {!autoImport && <>
                    <button type="button" className={button} disabled={controlsDisabled || !previewCandidates.length}
                      onClick={() => run('previews', { ids: previewCandidates.map((item) => item.id) })}>Load Previews</button>
                    <button type="button" className={button} disabled={controlsDisabled || !job.selected_count} onClick={() => run('download')}>Download</button>
                    <button type="button" className={button} disabled={controlsDisabled || !readyImport} onClick={() => run('import')}>Import Images</button>
                  </>}
                  {recoverable
                    ? <button type="button" className={button} disabled={controlsDisabled} onClick={() => run('resume')}>Resume</button>
                    : <button type="button" className={button} disabled={busy || !active} onClick={() => run('stop')}>Stop</button>}
                </div>
                <div className={autoImport ? 'min-w-0' : 'grid min-w-0 gap-2 sm:grid-cols-2'}>
                  <label htmlFor={fieldId('filter')} className="flex min-h-10 min-w-0 items-center gap-3 text-sm lg:min-h-8">
                    <span className="shrink-0 whitespace-nowrap">Filter Results</span>
                    <Input id={fieldId('filter')} value={filter} className="min-w-0 flex-1" maxLength="200"
                      onChange={(event) => { setFilter(event.target.value); setOffset(0) }} />
                  </label>
                  {!autoImport && <div className="grid grid-cols-2 items-center gap-2">
                    <button type="button" className={button} disabled={controlsDisabled}
                      onClick={() => select(job.items.filter((item) => item.kind !== 'unsupported').map((item) => item.id), true)}>Select Page</button>
                    <button type="button" className={button} disabled={controlsDisabled} onClick={() => select([], false, true)}>Clear All</button>
                  </div>}
                </div>
              </>}
            </section>
          </>}
          <section aria-labelledby={fieldId('results')} className="min-w-0 space-y-3 border-t border-border pt-3">
            <h3 id={fieldId('results')} className="text-sm font-semibold">Results</h3>
            {job ? <>
              {job.items.length === 0 && <p className="text-sm text-content-muted">
                {filter ? 'No results match this filter.' : 'This job has no results yet.'}
              </p>}
              <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,150px),1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(min(100%,180px),1fr))]">
                {job.items.map((item) => <article key={item.id} className="row-span-5 grid min-w-0 grid-rows-subgrid overflow-hidden rounded-lg border border-border bg-surface pb-2">
                  <label className="flex min-h-10 min-w-0 cursor-pointer items-center gap-2 px-2 text-sm lg:min-h-8">
                    {!autoImport && <input type="checkbox" checked={item.selected} disabled={controlsDisabled || item.kind === 'unsupported'}
                      aria-label={`Select Item ${item.id}`} className="h-5 w-5 shrink-0 accent-primary"
                      onChange={(event) => select([item.id], event.target.checked)} />}
                    <span className="truncate">{({ archive: 'ZIP Archive', unsupported: 'Other Archive', video: 'Video', file: 'File' })[item.kind] || `Post ${item.metadata.post_id || item.id}`}</span>
                  </label>
                  <button type="button" onClick={() => setPreviewId(item.id)} aria-label={`Preview Image ${item.id}`}
                    disabled={item.kind !== 'image' || (!item.preview && !item.downloaded)}
                    className="group relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden bg-surface-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 disabled:cursor-default">
                    {item.kind === 'image' && (item.preview || item.downloaded) ? <img
                      src={`/api/image-sources/jobs/${job.id}/${item.preview ? `preview/${item.id}` : `file/${item.id}?inline=1`}`} alt="Source preview"
                      loading="lazy" decoding="async" className="h-full w-full object-cover" /> : <span className="px-2 text-center text-sm text-content-muted">No Preview</span>}
                    {(item.preview || item.downloaded) && item.kind === 'image' && <Expand aria-hidden="true"
                      className="absolute right-2 top-2 h-5 w-5 rounded bg-surface-overlay/90 p-0.5 text-content" />}
                  </button>
                  <div className="min-h-5 px-2 text-xs text-content-muted">{item.imported ? 'Imported' : item.downloaded ? 'Downloaded' : 'Found'}
                    {item.metadata.width && item.metadata.height ? ` · ${item.metadata.width}×${item.metadata.height}` : ''}</div>
                  <p className="line-clamp-2 break-words px-2 text-xs text-content-muted" title={sourceTags(item.metadata).join(', ')}>{sourceTags(item.metadata).join(', ')}</p>
                  <div className="space-y-2">
                    {sourceLink(item.metadata) && <a href={sourceLink(item.metadata)} target="_blank" rel="noreferrer noopener"
                      className="flex min-h-10 items-center px-2 text-sm underline lg:min-h-8">Source</a>}
                    {item.downloaded && <a href={`/api/image-sources/jobs/${job.id}/file/${item.id}`} download
                      className="flex min-h-10 items-center px-2 text-sm underline lg:min-h-8">Save Original</a>}
                    {item.error && <p className="break-words px-2 text-sm text-amber-200">{item.error}</p>}
                  </div>
                </article>)}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={button} disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 24))}>Previous</button>
                <button type="button" className={button} disabled={offset + 24 >= job.filtered_count} onClick={() => setOffset(offset + 24)}>Next</button>
              </div>
            </> : <p className="text-sm text-content-muted">
              {jobId ? 'Loading Job...' : 'Scan a source to see its results.'}
            </p>}
          </section>
        </div>}
      </details>
      <SourceImagePreview jobId={jobId} items={previewItems} itemId={previewId}
        onItemChange={setPreviewId} onClose={() => setPreviewId(null)} />
    </>
  )
}
