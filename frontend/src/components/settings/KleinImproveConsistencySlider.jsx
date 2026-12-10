/* Klein improve consistency strength, back on Settings > Image engines.
   The key klein.improve_consistency_strength belongs to the Klein Improve
   plug-in, so the core Settings page never loads or saves it (PUT /api/settings
   refuses keys outside its scope). This control reads and writes it through the
   plug-in's own settings scope, /api/settings?plugin=image_upscale, the same
   route the plug-in settings page uses, and saves on its own. */
import { useEffect, useRef, useState } from 'react'
import { apiFetch, putJson } from '../../api/fetchClient'
import { defaultValueAt } from './settingDefaults.js'
import ResetToDefault from './ResetToDefault'

const PLUGIN_URL = '/api/settings?plugin=image_upscale'
const KEY = 'improve_consistency_strength'
// Bounds mirror face_dataset_service._improve_float('improve_consistency_strength', 1.0, 1.5).
const MIN = 0
const MAX = 1.5
const STEP = 0.05
const SAVE_DELAY_MS = 400

const clamp = (v) => Math.min(MAX, Math.max(MIN, Math.round(Number(v) * 100) / 100))

export default function KleinImproveConsistencySlider() {
  // null = still loading, false = plug-in settings unavailable (hidden)
  const [available, setAvailable] = useState(null)
  const [value, setValue] = useState(undefined)
  const [defaults, setDefaults] = useState(undefined)
  const [error, setError] = useState('')
  const timer = useRef(null)
  const pendingValue = useRef(null)
  const dirty = useRef(false)
  const seq = useRef(0)

  useEffect(() => {
    let alive = true
    apiFetch(PLUGIN_URL, { background: true }).then((data) => {
      if (!alive) return
      setValue(data.config?.klein?.[KEY])
      setDefaults(data.config_defaults)
      setAvailable(true)
    }).catch(() => { if (alive) setAvailable(false) })
    return () => {
      alive = false
      // Leaving the page mid-drag still saves the last value.
      if (timer.current) { clearTimeout(timer.current); timer.current = null; send(pendingValue.current) }
    }
  }, [])

  const send = async (next) => {
    const mine = ++seq.current
    dirty.current = false
    try {
      const data = await putJson(PLUGIN_URL, { config: { klein: { [KEY]: next } } })
      setError('')
      const stored = data.config?.klein?.[KEY]
      if (mine === seq.current && !dirty.current && stored !== undefined) setValue(stored)
    } catch (e) {
      if (mine === seq.current) setError(e?.message || 'Not saved')
    }
  }

  const schedule = (next) => {
    setValue(next)
    dirty.current = true
    pendingValue.current = next
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      send(pendingValue.current)
    }, SAVE_DELAY_MS)
  }

  const flush = () => {
    if (timer.current === null) return
    clearTimeout(timer.current)
    timer.current = null
    send(pendingValue.current)
  }

  const setField = (section, key, next) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    setValue(next)
    send(next)
  }

  if (available !== true) return null

  const shipped = defaultValueAt(defaults, 'klein', KEY)
  const shown = value ?? shipped

  return (
    <div id="klein-improve-consistency" className="mt-4 sm:max-w-md">
      <label htmlFor="klein-improve-consistency-strength" className="block text-xs font-medium text-content">
        Consistency strength{shown !== undefined ? ` (${shown})` : ''}
      </label>
      <input
        id="klein-improve-consistency-strength"
        type="range"
        min={MIN}
        max={MAX}
        step={STEP}
        disabled={shown === undefined}
        value={shown ?? MIN}
        onChange={(e) => schedule(clamp(e.target.value))}
        onPointerUp={flush}
        onKeyUp={flush}
        onBlur={flush}
        className="mt-1 w-full accent-primary disabled:opacity-50"
      />
      {error && <p role="alert" className="mt-1 text-xs text-amber-400">{error}</p>}
      <ResetToDefault label="Consistency strength" section="klein" field={KEY}
        config={{ klein: { [KEY]: shown } }} configDefaults={defaults} setField={setField} />
    </div>
  )
}