/**
 * The Bank's small shared primitives — the chip, the counter, the eyebrow, the
 * facet cluster and the pass button.
 *
 * They were defined inside BankWorkspace.jsx while there was one file to define
 * them in. The Encre redesign splits that screen into a top bar, a filter rail
 * and a passes panel, and all three draw chips and eyebrows; a primitive that
 * lives in one of them would have been copied into the other two.
 *
 * These render UI only. Anything with a decision in it belongs in bankLayout.js
 * or one of the other pure modules, where `node --test` can actually reach it.
 *
 * These carry NO palette of their own. A trialled "Encre" skin was dropped in
 * favour of the app's existing colours, so an atom that hard-coded a hex here
 * would be the one thing standing between the Bank and the rest of the app.
 */
export const FILTER_ACTIVE = 'border-indigo-400/60 bg-indigo-500/20 text-indigo-200'
export const FILTER_IDLE = 'border-border bg-surface text-content'
export const FILTER_HOVER = 'enabled:hover:border-indigo-400 enabled:hover:bg-indigo-500/25 enabled:hover:text-indigo-200 focus-visible:border-indigo-400 focus-visible:bg-indigo-500/25 focus-visible:text-indigo-200'
export const CONTROL_DISABLED = 'disabled:border-border disabled:bg-surface disabled:text-content-subtle disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:border-border disabled:hover:bg-surface disabled:hover:text-content-subtle'

/** A filter chip. `active` is the selected state, not a hover — the rail is
 *  read at a glance and "which facets am I on" has to survive that glance. */
export function Chip({ active, onClick, children, title, className = '', ...rest }) {
  return (
    <button type="button" onClick={onClick} title={title}
      /* A fixed height and no wrapping: a chip whose label wraps is twice the
         height of its neighbours and breaks the row. */
      className={`inline-flex min-h-10 lg:min-h-0 lg:h-7 items-center whitespace-nowrap rounded-full border px-2.5 text-xs font-medium transition-colors ${FILTER_HOVER} ${active
        ? FILTER_ACTIVE : FILTER_IDLE} ${className}`}
      {...rest}>
      {children}
    </button>
  )
}

/** One header stat — a bold tabular figure with a subtle label. Kept/rejected/
 *  promoted carry their status colour so the strip reads at a glance. */
export function Stat({ label, value, tone }) {
  const toneCls = { emerald: 'text-emerald-300', rose: 'text-rose-300', indigo: 'text-indigo-300' }[tone] || 'text-content'
  const n = typeof value === 'number' ? value.toLocaleString() : value
  return (
    // `whitespace-nowrap` is load-bearing, not cosmetic: a counter label allowed
    // to wrap splits one number across two lines in the header's counter row.
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span className={`font-semibold tabular-nums ${toneCls}`}>{n}</span>
      <span className="text-xs text-content-subtle">{label}</span>
    </span>
  )
}

/** A small uppercase eyebrow that names a group of controls (a filter facet, the
 *  passes toolbar) so dense rows read as grouped rather than as a flat wall. */
export function GroupLabel({ children }) {
  return (
    <span className="text-2xs font-semibold uppercase tracking-wide text-content-subtle">{children}</span>
  )
}

/** A labelled cluster of filter chips — the eyebrow names the facet (Status,
 *  Quality, Score, Groups); chips wrap together within it on narrow viewports. */
export function FilterGroup({ label, children }) {
  return (
    /* Chips share the row they land on. One that wraps by itself grows to the
       full width, instead of sitting at the left of an empty second column. */
    <div className="flex flex-wrap items-center gap-1.5 [&>button]:grow">
      <GroupLabel>{label}</GroupLabel>
      {children}
    </div>
  )
}

/** The individual analysis passes share one quiet, uniform button so they read
 *  as a secondary group next to the prominent Launch all / Promote actions. */
export function PassButton({ onClick, disabled, title, children }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title}
      className="min-h-10 min-w-0 rounded-md border border-border bg-surface-raised px-2 py-1 text-xs lg:min-h-8 text-content transition-colors hover:bg-surface disabled:opacity-50 disabled:hover:bg-surface-raised">
      {children}
    </button>
  )
}
