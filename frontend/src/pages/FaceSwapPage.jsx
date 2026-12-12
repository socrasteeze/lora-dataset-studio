import { useEffect, useState } from 'react'
import { apiFetch } from '../api/fetchClient'
import { btnClass } from '../components/common/controls'
import { galleryFeedUrl } from '../utils/appGallery'
import { swapPictures } from '../utils/faceSwap'

const button = `${btnClass({ size: 'sm' })} min-h-10 whitespace-nowrap`
const field = 'lds-input w-full min-w-0 text-base'
const sources = { gallery: 'Gallery', dataset: 'Dataset', bank: 'Bank', file: 'File' }

function PicturePicker({ label, value, onChange, compact, busy }) {
  const [kind, setKind] = useState('gallery')
  const [groups, setGroups] = useState([])
  const [group, setGroup] = useState('')
  const [items, setItems] = useState([])
  const [next, setNext] = useState(null)
  const [cursor, setCursor] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [preview, setPreview] = useState('')
  useEffect(() => {
    if (!value?.file) return
    const url = URL.createObjectURL(value.file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [value])
  useEffect(() => {
    let cancelled = false
    setError('')
    setLoading(true)
    async function load() {
      if (kind === 'file') return
      if (kind !== 'gallery' && !group) {
        const data = await apiFetch(kind === 'dataset' ? '/api/dataset/list' : '/api/banks?view=cards')
        if (!cancelled) setGroups(data.datasets || data.banks || [])
        return
      }
      const url = kind === 'gallery' ? galleryFeedUrl({}, { beforeId: cursor, limit: 24 })
        : kind === 'bank' ? `/api/bank/${group}/images?offset=${cursor || 0}&limit=24`
        : `/api/dataset/${group}`
      const data = await apiFetch(url)
      if (cancelled) return
      const rows = (data.images || []).filter(row => kind !== 'dataset' || row.filename)
      const page = rows.map(row => ({
        kind, id: row.id, url: kind === 'gallery' ? row.url : kind === 'bank'
          ? `/api/bank/${group}/thumb/${row.id}`
          : `/api/dataset/${group}/thumb/${encodeURIComponent(row.filename)}?s=256`,
      }))
      setItems(old => cursor ? [...old, ...page] : page)
      const offset = (cursor || 0) + page.length
      setNext(kind === 'gallery' ? (data.has_more ? data.next_before_id : null)
        : kind === 'bank' && page.length && offset < data.total ? offset : null)
    }
    load().catch(e => { if (!cancelled) setError(e.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [kind, group, cursor])

  function reset(nextGroup) {
    setGroup(nextGroup)
    setItems([])
    setCursor(null)
    setNext(null)
    onChange(null)
  }

  return <fieldset disabled={busy} className="grid min-w-0 content-start gap-2">
    <legend className="mb-2 text-sm font-semibold">{label}</legend>
    <select className={field} aria-label={label + ' source'} value={kind}
      onChange={e => { setKind(e.target.value); setGroups([]); reset('') }}>
      {Object.entries(sources).filter(([key]) => !compact || ['gallery', 'file'].includes(key))
        .map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select>
    {['bank', 'dataset'].includes(kind) && (
      <select className={field} aria-label={sources[kind]} value={group} onChange={e => reset(e.target.value)}>
        <option value="">Choose {sources[kind]}</option>
        {groups.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select>
    )}
    {kind === 'file' && <input type="file" className="min-w-0 w-full text-base" accept="image/*"
      onChange={e => onChange(e.target.files[0] ? { kind, file: e.target.files[0] } : null)} />}
    {value?.file && <img className="max-h-48 object-contain" src={preview} alt={label} />}
    {items.length > 0 && <div className="grid max-h-64 grid-cols-3 gap-2 overflow-auto p-1 sm:grid-cols-4">
      {items.map((item, i) => <button key={item.id} type="button"
        aria-pressed={value?.id === item.id} className="aspect-square overflow-hidden rounded-lg aria-pressed:ring-2 aria-pressed:ring-primary"
        onClick={() => onChange(item)}>
        <img src={item.url} loading="lazy" className="h-full w-full object-cover" alt={label + ' ' + (i + 1)} />
      </button>)}
    </div>}
    {loading && <span role="status">Loading</span>}
    {next && <button type="button" className={button} disabled={loading} onClick={() => setCursor(next)}>More</button>}
    {!loading && !error && !items.length && (kind === 'gallery' || group) && <span>No pictures</span>}
    {error && <span role="alert">{error}</span>}
  </fieldset>
}

export function FaceSwapForm({ render, onSaved }) {
  const [target, setTarget] = useState(null)
  const [face, setFace] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const picture = render ? { kind: 'gallery', id: render.id } : target
  async function submit() {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const data = await swapPictures(picture, face)
      if (onSaved) onSaved(data.image)
      else setResult(data.image?.url || 'data:image/png;base64,' + data.png)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return <div className="grid w-full min-w-0 gap-3">
    <div className={render ? 'grid gap-3' : 'grid gap-3 sm:grid-cols-2'}>
      {!render && <PicturePicker label="Picture" value={target} onChange={setTarget} busy={busy} />}
      <PicturePicker label="Face" value={face} onChange={setFace} compact={!!render} busy={busy} />
    </div>
    <button type="button" className={button} onClick={submit} disabled={busy || !face || !picture}>
      {busy ? 'Swapping' : 'Face swap'}
    </button>
    {error && <span role="alert">{error}</span>}
    {result && <>
      <img src={result} alt="Face swap result" className="max-h-[60vh] w-full object-contain" />
      <a className={button} href={result} download="result.png">Download</a>
    </>}
  </div>
}

export default function FaceSwapPage() {
  return <main className="mx-auto grid max-w-4xl gap-3 p-3">
    <h1 className="text-xl font-semibold">Face Swap</h1>
    <div className="lds-section"><FaceSwapForm /></div>
  </main>
}
