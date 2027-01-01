import test from 'node:test'
import assert from 'node:assert/strict'
import { groupRows } from '../components/bank/bankGroups.js'
import { bankSelectionKey } from '../components/bank/bankBulk.js'
import { libraryUrl, profileKey, workspace } from './profiles.js'

test('combined cards keep repeated ids and exact names separate', () => {
  const a = { name: 'Sample', profile_id: 'first', id: 1, instance_id: 'one' }
  const b = { ...a, profile_id: 'second' }
  const rows = groupRows([a, b, { ...b, id: 2 }])
  assert.deepEqual(rows.map(row => row.kind), ['bank', 'bank', 'bank'])
  assert.equal(new Set(rows.map(row => row.key)).size, 3)
  assert.notEqual(bankSelectionKey(a), bankSelectionKey(b))
  assert.notEqual(profileKey('draft', 'first'), profileKey('draft', 'second'))
  assert.equal(libraryUrl('/api/banks?view=cards', true), '/api/banks?view=cards&scope=all')
  assert.equal(libraryUrl('/api/banks', false), '/api/banks')
})

test('switch strips old record ids and preserves explicit destinations', () => {
  assert.equal(workspace('#/dataset/studio/9'), '/studio')
  assert.equal(workspace('#/cloud#run-local-9'), '/cloud')
  assert.equal(workspace('#/datasets', { entity_type: 'video-dataset', id: 7 }), '/video-dataset/7')
  assert.equal(workspace('#/cloud', { entity_type: 'run', id: 4 }), '/cloud#run-local-4')
})

test('All is local. Opening a foreign item waits for a new boot and restores All', async t => {
  const calls = [], storage = new Map()
  let current = 'first', boot = 'one'
  const client = {
    location: { href: 'http://example.invalid/', origin: 'http://example.invalid', hash: '#/bank' },
    history: { replaceState: (_, __, hash) => { client.location.hash = hash } },
    document: { cookie: '', querySelector: () => null, addEventListener() {} },
    localStorage: { setItem: (key, value) => storage.set(key, value) },
    BroadcastChannel: undefined,
    window: globalThis,
    fetch: async (path, init) => {
      calls.push({ path, init })
      if (path === '/api/profiles/ready') return Response.json({ id: current, boot })
      if (path === '/api/profiles') return Response.json({ current, boot, profiles: [] })
      return Response.json({ ok: true })
    },
  }
  for (const [key, value] of Object.entries(client)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
    t.after(() => before ? Object.defineProperty(globalThis, key, before) : Reflect.deleteProperty(globalThis, key))
  }
  t.mock.method(globalThis, 'setTimeout', () => 1)
  const { profiles, startProfiles, selectProfile, openLibraryItem, checkReady } = await import('./profiles.js?switch')
  await startProfiles()
  calls.length = 0
  await selectProfile('all')
  assert.equal(calls.length, 0)
  let opened
  openLibraryItem({ profile_id: 'first', id: 8 }, id => { opened = id })
  assert.equal(opened, 8)
  await openLibraryItem({ profile_id: 'second', entity_type: 'bank', id: 3 }, assert.fail)
  assert.equal(calls[0].path, '/api/profiles/switch')
  assert.equal(calls[0].init.headers.get('X-LDS-Profile'), 'first')
  assert.equal(calls[0].init.headers.get('X-LDS-Boot'), 'one')
  await assert.rejects(fetch('/api/banks'), { name: 'AbortError' })
  await checkReady()
  assert.equal(profiles().switching, true)
  current = 'second'
  boot = 'two'
  await checkReady()
  assert.equal(profiles().switching, false)
  assert.equal(profiles().all, true)
  assert.equal(storage.get('lds:second:bankCurrentId'), '3')
  await fetch('/api/bank/create', { method: 'POST' })
  assert.equal(calls.at(-1).init.headers.get('X-LDS-Profile'), 'second')
  assert.equal(calls.at(-1).init.headers.get('X-LDS-Boot'), 'two')
})
