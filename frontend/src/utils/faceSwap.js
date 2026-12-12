import { postForm } from '../api/fetchClient.js'

export function swapForm(target, face) {
  const data = new FormData()
  for (const [key, item] of Object.entries({ target, face })) {
    data.set(key + '_kind', item.kind)
    if (item.file) data.set(key, item.file)
    else data.set(key + '_id', item.id)
  }
  return data
}

export function besideSources(images) {
  const ids = new Set(images.map(row => row.id))
  const groups = new Map()
  const roots = []
  for (const row of images) {
    if (row.derivation_kind === 'face_swap' && ids.has(row.parent_image_id) && row.parent_image_id < row.id) {
      if (!groups.has(row.parent_image_id)) groups.set(row.parent_image_id, [])
      groups.get(row.parent_image_id).push(row)
    } else roots.push(row)
  }
  const family = row => [row, ...(groups.get(row.id) || []).flatMap(family)]
  return roots.flatMap(family)
}

export function swapPictures(target, face) {
  return postForm('/api/face-swap', swapForm(target, face))
}
