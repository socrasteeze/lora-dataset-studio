import { SCORE_REJECT_FLAGS } from './bankFacets.js'

const MULTI_FACETS = {
  status: 'status', reason: 'reason', flag: 'flag', framing: 'framing',
  medium: 'medium', angle: 'angle', resBucket: 'res_bucket', origin: 'origin',
}
const GROUP_FLAGS = ['dups', 'semantic_dups', 'no_face']
const QUALITY_MODES = ['clean', 'flagged']

export const EMPTY_MULTI_FILTERS = Object.fromEntries(
  Object.keys(MULTI_FACETS).map((key) => [key, []]),
)

export function facetValues(value) {
  const chunks = Array.isArray(value) ? value : [value]
  return [...new Set(chunks.filter((part) => typeof part === 'string')
    .flatMap((part) => part.split(',').map((token) => token.trim()).filter(Boolean)))]
}

export function flagGroups(value) {
  const flags = facetValues(value)
  const group = flags.length === 1 && GROUP_FLAGS.includes(flags[0]) ? flags[0] : null
  const score = flags.filter((flag) => SCORE_REJECT_FLAGS.includes(flag))
  const mode = QUALITY_MODES.find((flag) => flags.includes(flag))
  const quality = mode ? [mode] : flags.filter(
    (flag) => !GROUP_FLAGS.includes(flag) && !SCORE_REJECT_FLAGS.includes(flag),
  )
  return { quality, score, group }
}

export function normalizeBankFacets(filter) {
  const { quality, score, group } = flagGroups(filter.flag)
  return {
    ...filter,
    ...Object.fromEntries(Object.keys(MULTI_FACETS).map((key) => [key, facetValues(filter[key])])),
    flag: group ? [group] : [...quality, ...score],
  }
}

export function multiFacetParams(filter) {
  const values = normalizeBankFacets(filter)
  return Object.fromEntries(Object.entries(MULTI_FACETS)
    .filter(([key]) => values[key].length)
    .map(([key, param]) => [param, values[key].join(',')]))
}

function toggle(values, id) {
  return values.includes(id) ? values.filter((value) => value !== id) : [...values, id]
}

export function toggleBankFacet(filter, key, id) {
  if (key === 'status' && id == null) return { status: [], flag: [], cluster: null, style: null }
  if (key !== 'flag') return { [key]: toggle(facetValues(filter[key]), id) }

  const { quality, score, group } = flagGroups(filter.flag)
  if (GROUP_FLAGS.includes(id)) return { flag: group === id ? [] : [id] }
  if (SCORE_REJECT_FLAGS.includes(id)) return { flag: [...quality, ...toggle(score, id)] }
  if (QUALITY_MODES.includes(id)) return { flag: quality.includes(id) ? score : [id, ...score] }
  return { flag: [...toggle(quality.filter((flag) => !QUALITY_MODES.includes(flag)), id), ...score] }
}
