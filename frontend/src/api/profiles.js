import { postJson, setProfileHeaders } from './fetchClient.js'

let state = { current: '', boot: '', profiles: [], all: false, switching: false }
const listeners = new Set()
export const profiles = () => state
export function subscribeProfiles(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export function update(fields) {
  state = { ...state, ...fields }
  listeners.forEach(listener => listener())
}

export function profileKey(key, id = state.current) {
  return id ? `lds:${id}:${key}` : key
}

export function rowKey(row) {
  return row.profile_id ? `${row.profile_id}:${row.id}:${row.instance_id || ''}` : row.id
}

export function libraryUrl(url, all = state.all) {
  return all ? url + (url.includes('?') ? '&' : '?') + 'scope=all' : url
}

export function workspace(hash, row) {
  if (row?.entity_type === 'video-dataset') return '/video-dataset/' + row.id
  if (row?.entity_type === 'run') return '/cloud#run-' + (row.run_id ? 'cloud-' + row.run_id : 'local-' + row.id)
  const path = hash.replace(/^#/, '').split(/[?#]/)[0]
  if (path.startsWith('/dataset/studio/')) return '/studio'
  if (path.startsWith('/video-dataset/')) return '/datasets'
  return path || '/datasets'
}

export function identityHeaders(identity) {
  return { 'X-LDS-Profile': identity.current, 'X-LDS-Boot': identity.boot }
}

export function addProfile(profile) {
  update({ profiles: [...state.profiles, profile] })
}

let channel, timer, target, checking, started, refreshPlugins, switchingTo
const transport = globalThis.fetch?.bind(globalThis)
const read = (url, headers) => transport(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(4000) })

// Raw fetches (including plugin uploads) and the JSON client share this boundary.
export async function profileFetch(input, options = {}) {
  const url = new URL(input.url || input, location.href)
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return transport(input, options)
  const switching = url.pathname === '/api/profiles/switch'
  if (state.switching && !switching && url.pathname !== '/api/csrf-token') {
    throw new DOMException('Switching', 'AbortError')
  }
  const boot = state.boot
  const headers = new Headers(options.headers || input.headers)
  if (!headers.has('X-LDS-Boot')) {
    for (const [name, value] of Object.entries(identityHeaders(state))) headers.set(name, value)
  }
  const result = await transport(input, { ...options, headers })
  if (!switching && url.pathname !== '/api/csrf-token' && (boot !== state.boot || state.switching)) {
    throw new DOMException('Switching', 'AbortError')
  }
  if (result.status === 409 || result.status === 503) {
    const code = (await result.clone().json().catch(() => null))?.code
    if (code === 'stale_profile' || code === 'restarting') void checkReady()
  }
  return result
}

function schedule(delay) {
  clearTimeout(timer)
  timer = setTimeout(() => checkReady(), delay)
}

export async function checkReady(token) {
  if (checking) return
  checking = true
  try {
    const response = await read('/api/profiles/ready', token ? { 'X-LDS-Token': token } : undefined)
    if (response.status === 403) {
      update({ switching: true, locked: true, denied: !!token || state.denied })
      return
    }
    if (response.status === 503) {
      if (!state.switching) started = Date.now()
      update({ switching: true })
      return
    }
    if (!response.ok) return
    const ready = await response.json()
    if (!ready.boot) return
    if (ready.boot === state.boot) {
      if (state.switching && (state.locked || Date.now() - started > 8000)) {
        target = null
        switchingTo = null
        update({ switching: false, locked: false, denied: false })
      }
      return
    }
    const catalog = await (await read('/api/profiles')).json()
    if (catalog.boot !== ready.boot || catalog.current !== ready.id) return
    if (state.boot || state.switching) {
      if (!state.switching) update({ switching: true })
      if (!(await read('/api/csrf-token')).ok) return
      await refreshPlugins?.({ fetchImpl: transport })
      const row = target?.profile_id === ready.id ? target : null
      const key = { bank: 'bankCurrentId', dataset: 'datasetCurrentId', 'video-bank': 'videoBankCurrentId' }[row?.entity_type]
      if (key) {
        try { localStorage.setItem(profileKey(key, ready.id), String(row.id)) } catch { /* private mode */ }
      }
      history.replaceState(null, '', '#' + workspace(location.hash, row))
    }
    const all = switchingTo ? !!target : state.all
    switchingTo = null
    target = null
    update({ ...catalog, all, switching: false, locked: false, denied: false, error: '' })
  } catch {
    // The port is briefly unavailable during relaunch.
  } finally {
    checking = false
    schedule(!state.locked && (state.switching || !state.boot) ? 350 : 4000)
  }
}

export async function startProfiles(loadPlugins) {
  refreshPlugins = loadPlugins
  setProfileHeaders(() => identityHeaders(state))
  window.fetch = profileFetch
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('lds-profiles')
    channel.onmessage = () => schedule(0)
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(0) })
  await checkReady()
  if (!state.boot && !state.switching) update({ switching: true })
}

export async function selectProfile(id, row = null) {
  if (state.switching) return
  if (id === 'all' || id === state.current) {
    if (id === 'all' && location.hash.startsWith('#/cloud#run-')) location.hash = '#/cloud'
    update({ all: id === 'all' })
    return
  }
  started = Date.now()
  switchingTo = id
  target = row
  const previous = state
  update({ switching: true, error: '' })
  schedule(250)
  try {
    await postJson('/api/profiles/switch', { profile_id: id }, { signal: AbortSignal.timeout(5000) })
    channel?.postMessage('switch')
  } catch (error) {
    // A dropped response is normal when the supervisor beats the socket.
    if (state.boot === previous.boot && error.status && error.body?.code !== 'stale_profile') {
      target = null
      switchingTo = null
      update({ switching: false })
      throw error
    }
  }
}

export function openLibraryItem(row, open) {
  if (!row.profile_id || row.profile_id === state.current) return open(row.id)
  return selectProfile(row.profile_id, row).catch(error => update({ error: error.message }))
}
