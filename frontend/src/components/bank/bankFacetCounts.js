// 🗃️ Bank chip counters — WHICH number a chip prints, and WHEN to go get it.
//
// The chips used to print the workspace payload's bank-wide totals whatever else
// was filtered. Measured on a 50 397-image bank with ✕ Rejected picked: the row
// offered "📺 Noisy 1 136" and "🔞 NSFW 20 540" over grids of 527 and 3 364
// rows. True about the bank, and describing nothing the user could see.
//
// So there are TWO maps per facet from here on, and they are not
// interchangeable:
//   * the FILTERED count (`/api/bank/:id/facets`, measured with every other
//     filter in force and the facet's own value lifted) — what the chip PRINTS;
//   * the bank-wide count (the payload) — coverage for whole-bank actions.

import { EMPTY_MULTI_FILTERS, facetValues } from './bankFilterValues.js'

// `cluster`, `style` and
// `subfolder` are meaningful at 0 / '' (cluster 0 is a cluster, '' is the bank
// root), so they are tested against null, not for truthiness.
const NULLABLE = ['cluster', 'style', 'subfolder', 'collectionId']
const TRUTHY = ['search', 'exclude', 'tags', 'identityId']
const MULTI = Object.keys(EMPTY_MULTI_FILTERS)

/** Is anything narrowing the grid right now? `sort` is NOT a filter — it
 *  reorders the same rows, so it never changes a count. */
export function isFacetFiltered(filter) {
  if (!filter) return false
  return TRUTHY.some((k) => !!filter[k])
    || NULLABLE.some((k) => filter[k] != null)
    || MULTI.some((k) => facetValues(filter[k]).length > 0)
    || (filter.wd14Tags?.length || 0) > 0
}

/** A short string that changes exactly when the DATA behind the chips moved —
 *  a decision, an import, or a pass landing. The facet fetch keys off this
 *  instead of the payload object, whose identity changes on every 2 s job poll:
 *  re-measuring seven facets twice a second to print the same numbers is the
 *  kind of cost that only shows up on someone else's 100 000-image bank. */
export function facetDataKey(counts, thresholds) {
  const moved = counts ? ['total', 'pending', 'keep', 'reject', 'scanned',
    'scored', 'watermark_scanned', 'framing_classified', 'medium_classified',
    'angle_measured'].map((k) => counts[k] || 0).join('.') : ''
  // The 🎚 thresholds belong in here even though they move no counter: the flag
  // verdicts are recomputed from stored scores at read time, so lowering
  // "sharpness min" re-slices 🌫 Blurry with every count in the payload
  // unchanged. Leave them out and the chips keep the numbers of the thresholds
  // you just stopped using.
  if (!thresholds) return moved
  return `${moved}|${Object.keys(thresholds).sort()
    .map((k) => `${k}=${thresholds[k]}`).join(',')}`
}

const EMPTY = {}

/** `.print` is what the chips display. `.wide` keeps whole-bank totals.
 *  `facets` is the filtered answer, or null while none
 *  has been fetched (no filter, or the request has not landed yet) — in which
 *  case both are the same bank-wide truth and nothing on screen moves. */
export function chipCounts(payload, facets) {
  const wide = {
    flags: payload?.flags || EMPTY,
    resBuckets: payload?.res_buckets || EMPTY,
    framing: payload?.framing || EMPTY,
    origins: payload?.origins || EMPTY,
    mediums: payload?.mediums || EMPTY,
    angles: payload?.angles || EMPTY,
    reasons: payload?.reject_reasons || EMPTY,
    // The Status row's four numbers. The payload's counts block carries many
    // more keys; the chips read exactly these, and /facets answers with the
    // same four measured under the other filters (its own value lifted).
    status: payload?.counts || EMPTY,
  }
  const print = facets ? {
    flags: facets.flags || EMPTY,
    resBuckets: facets.res_buckets || EMPTY,
    framing: facets.framing || EMPTY,
    origins: facets.origins || EMPTY,
    mediums: facets.mediums || EMPTY,
    angles: facets.angles || EMPTY,
    reasons: facets.reject_reasons || EMPTY,
    status: facets.counts || EMPTY,
  } : wide
  return { print, wide, filtered: !!facets }
}
