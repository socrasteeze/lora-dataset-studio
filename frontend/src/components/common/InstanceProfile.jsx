import { useSyncExternalStore } from 'react'
import { checkReady, profiles, selectProfile, subscribeProfiles, update } from '../../api/profiles.js'

export function ProfileBar() {
  const { current, profiles: rows, all, switching } = useSyncExternalStore(subscribeProfiles, profiles, profiles)
  if (rows.length < 2) return null
  return <div role="group" aria-label="Library" className="flex w-full min-w-0 gap-1 rounded-full border border-border bg-surface p-1">
    {[...rows, { id: 'all', name: 'All' }].map(({ id, name }) =>
      <button key={id} type="button" title={name} disabled={switching}
        aria-pressed={id === (all ? 'all' : current)}
        className="min-h-11 min-w-0 flex-1 truncate rounded-full px-2 text-sm font-semibold text-content-muted hover:bg-surface-raised aria-pressed:bg-primary aria-pressed:text-gray-950"
        onClick={() => selectProfile(id).catch(error => update({ error: error.message }))}>{name}</button>)}
  </div>
}

export function ProfileChip({ row }) {
  return row.profile_id && <span title={row.profile_name}
    className="block w-fit max-w-full truncate rounded-full border border-border bg-surface-raised px-2 py-0.5 text-xs text-content-muted">{row.profile_name}</span>
}

export function ProfileStatus({ state }) {
  if (state.error) return <button type="button" role="alert" className="w-full min-h-11 bg-surface-overlay text-content"
    onClick={() => update({ error: '' })}>{state.error} · Dismiss</button>
  if (!state.switching) return null
  return <div className="fixed inset-0 z-[200] grid place-items-center bg-black/40">
    {state.locked ? <form className="grid w-72 gap-2 rounded-xl border border-border bg-surface-overlay p-4"
      onSubmit={event => { event.preventDefault(); checkReady(event.currentTarget.elements.access.value) }}>
      <input type="password" name="access" aria-label="Access Token" placeholder="Access Token" required
        className="min-h-11 rounded-md border border-border bg-surface px-3 text-base text-content" />
      {state.denied && <span role="alert" className="text-sm text-rose-300">Check the access token.</span>}
      <button className="min-h-11 rounded-md bg-primary font-semibold text-gray-950">Connect</button>
    </form> : <span role="status" className="rounded-full border border-border bg-surface-overlay px-5 py-3 text-content">Switching</span>}
  </div>
}

export default function InstanceProfile() {
  const state = useSyncExternalStore(subscribeProfiles, profiles, profiles)
  const name = state.switching ? 'Switching' : state.profiles.find(row => row.id === state.current)?.name || ''
  return <span aria-label="Active Profile" title={name}
    className="block min-h-4 max-w-full truncate text-xs font-normal text-content-muted">{name}</span>
}
