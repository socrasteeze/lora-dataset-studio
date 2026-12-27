import { useState } from 'react'

const CHOICE = 'w-full min-w-0 rounded-xl border border-border bg-surface p-4 text-left hover:border-primary disabled:cursor-not-allowed disabled:opacity-60'
const STATES = { ready: 'Ready', setup: 'Needs Setup', pending: 'Waiting', unknown: 'Check Unavailable' }

export default function SetupJourneyChoices({ plan, journey, products, catalog, engines, rows, onChoose, onBrowse }) {
  const [search, setSearch] = useState('')
  if (plan.chooseEngine) return <section className="space-y-4" aria-label="Choose an image engine">
    <h2 className="text-xl font-semibold text-content">Image Engine</h2>
    <p className="text-sm text-content-muted">Online engines may require payment or an API key.</p>
    <div className="grid gap-3 sm:grid-cols-2">{engines.map(engine => <button type="button" key={engine.id} className={CHOICE}
      onClick={() => onChoose({ ...journey, engine: engine.id })}>
      <span className="block text-sm font-semibold text-content">{engine.label}</span>
      <span className="mt-1 block text-xs text-content-muted">{engine.kind === 'local' ? 'Local GPU' : 'Online'}</span>
    </button>)}</div>
    <button type="button" onClick={() => onChoose({ goal: 'plugins' })} className="min-h-10 text-sm text-primary underline">Find Engines</button>
  </section>
  if (plan.chooseCapability) return <section className="space-y-4" aria-label="Choose a plugin function">
    <h2 className="text-xl font-semibold text-content">Plugin Function</h2>
    <div className="space-y-3">{rows.map((item, index) => <button type="button" key={item.label + index} className={CHOICE}
      onClick={() => onChoose({ ...journey, capability: item.label })}>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-content">{item.label}</span>
        <span className={'text-xs ' + (item.state === 'ready' ? 'text-emerald-400' : 'text-content-muted')}>{STATES[item.state]}</span>
      </span>
      {(item.what || item.note) && <span className="mt-1 block text-xs text-content-muted">{item.what || item.note}</span>}
    </button>)}</div>
  </section>
  const matches = products.filter(product => (product.name + ' ' + product.description).toLowerCase().includes(search.toLowerCase()))
  return <section className="space-y-4" aria-label="Choose a plugin">
    <h2 className="text-xl font-semibold text-content">Choose Plugin</h2>
    <label className="block text-sm text-content">Find Plugin
      <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by name or use"
        className="text-base/[inherit] mt-1 min-h-11 w-full rounded-lg border border-border-strong bg-surface-raised px-3 py-2 text-content" />
    </label>
    {catalog?.status !== 'ready' && <p role="status" className="text-sm text-content-muted">{catalog?.message || 'Store unavailable. Showing installed plugins.'}</p>}
    <div className="grid gap-3 sm:grid-cols-2">{matches.map(product => <button type="button" key={product.id} className={CHOICE}
      disabled={!product.installed && product.issues?.length > 0}
      onClick={() => onChoose({ goal: 'plugins', plugin: product.id })}>
      <span className="block text-sm font-semibold text-content">{product.name}</span>
      <span className="mt-1 block text-xs text-primary">{product.installed ? 'Installed' : product.price?.kind === 'paid' ? 'Paid Plugin' : 'Review in Store'}</span>
      {!product.installed && product.issues?.length > 0 && <span className="mt-2 block text-xs text-amber-300">{product.issues[0].message}</span>}
    </button>)}</div>
    {!matches.length && <p className="text-sm text-content-muted">{search ? 'No plugin matches this search.' : 'No plugins available. Check the Store.'}</p>}
    <button type="button" onClick={onBrowse} className="min-h-10 text-sm text-primary underline">Open Store</button>
  </section>
}
