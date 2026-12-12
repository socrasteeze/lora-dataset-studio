import { useEffect, useState } from 'react'
import { postJson } from '../../api/fetchClient'
import { btnClass } from '../common/controls'

export default function ReferenceBackground({ ready, datasetId, busy, onApplied }) {
  const [open, setOpen] = useState(false)
  const [phrase, setPhrase] = useState('')
  const [background, setBackground] = useState('grey')
  const [job, setJob] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const url = `/api/dataset/${datasetId}/ref/background`
  const locked = sending || busy || !!(job && !result)
  const button = `${btnClass({ size: 'sm' })} min-h-10 whitespace-nowrap`

  useEffect(() => {
    if (!job || result) return
    let timer, stopped = false
    async function poll() {
      try {
        const data = await postJson(url, { ...job, action: 'preview', background })
        if (stopped) return
        if (!data.ok) throw new Error(data.error)
        if (data.pending) timer = setTimeout(poll, 1500)
        else setResult(data)
      } catch (e) {
        if (!stopped) { setError(e.message); setJob(null) }
      }
    }
    poll()
    return () => { stopped = true; clearTimeout(timer) }
  }, [job, result, background, url])

  async function submit() {
    setSending(true)
    setError('')
    try {
      const data = await postJson(url, result
        ? { ...job, action: 'apply', background, digest: result.digest }
        : { action: 'start', phrase, background })
      if (!data.ok) throw new Error(data.error)
      if (result) await onApplied()
      else setJob({ id: data.id, run: data.run })
    } catch (e) {
      setError(e.message)
    } finally {
      setSending(false)
    }
  }

  return <>
    <button type="button" disabled={!ready || locked} aria-expanded={open}
      className={`${button} col-span-full`} onClick={() => setOpen(!open)}>
      {ready ? 'Remove background' : 'Needs Remove Background'}
    </button>
    {open && <div className="col-span-full grid gap-2">
      <input className="lds-input w-full text-base" aria-label="What to keep" placeholder="Main subject"
        disabled={locked} value={phrase} maxLength={120}
        onChange={e => { setPhrase(e.target.value); setJob(null); setResult(null) }} />
      <select aria-label="Background" className="lds-input text-base" value={background}
        disabled={locked} onChange={e => { setBackground(e.target.value); setResult(null) }}>
        <option value="grey">Grey</option><option value="white">White</option><option value="black">Black</option>
      </select>
      {result && <img alt="Reference preview" className="max-h-72 w-full object-contain"
        src={`data:image/png;base64,${result.preview}`} />}
      {error && <span role="alert">{error}</span>}
      <div className="grid grid-cols-2 gap-2">
        <button className={button} type="button" disabled={locked}
          onClick={() => { setOpen(false); setJob(null); setResult(null); setError('') }}>Cancel</button>
        <button className={button} type="button" disabled={locked} onClick={submit}>
          {locked ? 'Working' : result ? 'Apply' : 'Preview'}
        </button>
      </div>
    </div>}
  </>
}
