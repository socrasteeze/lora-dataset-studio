export const TRAINED_FILTER_KEY = 'lds.datasetTrainedFilter'
const TRAINED_FILTERS = ['Active', 'Trained', 'All']

export function normalizeTrainedFilter(value) {
  return TRAINED_FILTERS.includes(value) ? value : 'Active'
}

export function nextTrainedFilter(value) {
  const index = TRAINED_FILTERS.indexOf(normalizeTrainedFilter(value))
  return TRAINED_FILTERS[(index + 1) % TRAINED_FILTERS.length]
}

export function filterDatasetsByTrained(datasets, filter) {
  if (filter === 'All') return datasets
  return datasets.filter((dataset) => (dataset?.trained === true) === (filter === 'Trained'))
}

export function trainedPatch(trained, linked, output) {
  if (trained && linked === false) return { trained, output_dir: output.trim() || null }
  return { trained }
}

export function canFinalizeCheckpoints(checkpoints) {
  return checkpoints.some((checkpoint) => checkpoint.source !== 'external' && checkpoint.starred)
}

export const LORA_FAMILIES = {
  krea: 'Krea',
  qwenimage21: 'Qwen',
  flux2klein: 'Klein 9B',
  minimax: 'MiniMax',
  illustrious: 'Illustrious',
  anima: 'Anima',
  sdxl: 'SDXL',
  zimage: 'Z-Image',
  flux: 'FLUX',
}

