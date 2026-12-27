const PROSE_STOP_WORDS = new Set([
  'the', 'and', 'with', 'that', 'this', 'from', 'into', 'onto', 'over', 'under',
  'their', 'there', 'while', 'where', 'which', 'who', 'whose', 'are', 'was',
  'were', 'has', 'have', 'had', 'for', 'but', 'not', 'its', 'his', 'her',
  'him', 'she', 'they', 'them', 'you', 'your', 'our', 'out', 'off', 'near',
  'through', 'between', 'beside', 'behind', 'front', 'image', 'scene', 'shows',
  'showing', 'captures', 'featuring', 'wearing', 'against', 'within', 'being',
  'person', 'woman', 'women', 'man', 'men', 'someone', 'something', 'each',
  'some', 'very', 'more', 'most', 'also', 'about', 'above', 'below',
])

function proseTerms(caption) {
  const words = String(caption || '').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]{2,}/gu) || []
  return words.filter((word) => !PROSE_STOP_WORDS.has(word))
}

export function captionFrequencyEntries(captions, mode = 'prose', limit = 30) {
  const counts = new Map()
  for (const caption of captions || []) {
    const rawTerms = mode === 'booru'
      ? String(caption || '').split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean)
      : proseTerms(caption)
    // The count means “in N captions”, not raw repetitions inside one caption.
    for (const term of new Set(rawTerms)) counts.set(term, (counts.get(term) || 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
}

const CATEGORY_COPY = {
  character: {
    frequencyHelp: 'Repeated outfits, poses or settings can become part of the character.',
    leakSummary: 'Identity terms should stay out of captions',
  },
  concept: {
    frequencyHelp: 'Use the leak check to find captions that name the concept.',
    leakSummary: 'Concept terms should stay out of captions',
  },
  style: {
    frequencyHelp: 'Repeated subjects can bias a style LoRA. Captions should omit style terms.',
    leakSummary: 'Aesthetic terms should stay out of captions',
  },
}

export function captionCategoryCopy(kind = 'character', mode = 'prose') {
  const category = CATEGORY_COPY[kind] || CATEGORY_COPY.character
  const tagMode = mode === 'booru'
  return {
    ...category,
    frequencyTitle: tagMode ? 'Most frequent tags' : 'Most frequent words',
    frequencyItem: tagMode ? 'tag' : 'word',
    filterPlaceholder: tagMode ? 'tag to filter by' : 'word to filter by',
  }
}

export function recaptionConfirmation(kind = 'character', count = 0, asserted = 0) {
  const rule = kind === 'concept'
    ? 'New captions omit the concept.'
    : kind === 'style'
      ? 'New captions omit the style.'
      : 'New captions omit identity traits.'
  // `count` is what the pass will actually rewrite: hand-written ('asserted')
  // captions are spared by the server, so quoting them here would announce work
  // the pass refuses to do.
  const overwrite = asserted > 0
    ? `Re-captioning overwrites the ${count} machine-written caption(s) · your ${asserted} hand-written one(s) are kept.`
    : `Re-captioning overwrites the ${count} existing caption(s).`
  return `${overwrite} ${rule} Continue?`
}
