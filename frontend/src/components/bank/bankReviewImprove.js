import { improveEngineBlockedReason } from '../../utils/improveEngines.js'

export function improveSheetItems(engines) {
  return [
    { id: 'seedvr2', engine: 'seedvr2', label: 'Upscale with SeedVR2' },
    { id: 'klein', engine: 'klein', label: 'Upscale with Klein' },
    { id: 'edit', engine: 'klein', label: 'Klein Edit' },
  ].map((item) => {
    const engine = engines.find(({ id }) => id === item.engine)
    const reason = engine ? engine.reason : improveEngineBlockedReason(item.engine, { eligibleCount: 1 })
    return { ...item, disabled: engine?.disabled ?? true, reason, title: engine?.title ?? reason }
  })
}

export function improveRequestBody(engine, id, prompt = '', deviceId) {
  const instruction = prompt.trim()
  return { engine, ...(deviceId ? { device_id: deviceId } : {}), image_ids: [id], statuses: ['keep', 'pending', 'reject'], redo: true, ...(instruction && { prompt: instruction }) }
}

export function improveOutcome({ before, after, activity, queue_state }) {
  if (queue_state?.state === 'failed') {
    return { kind: 'error', error: queue_state.error || 'The queued job failed.' }
  }
  if (queue_state || (activity && !activity.finished)) return { kind: 'pending' }
  if (after === undefined) return { kind: 'read-image' }
  if (after && ((after.edit_sequence ?? 0) !== (before.edit_sequence ?? 0)
    || (after.edit_generation ?? 0) !== (before.edit_generation ?? 0))) {
    const { edit_method, edit_generation, edit_history_count, edit_sequence, rotation, width, height } = after
    return { kind: 'changed', state: { edit_method, edit_generation, edit_history_count, edit_sequence, rotation, width, height } }
  }
  return { kind: 'error', error: activity?.error || activity?.detail || 'It finished without a change.' }
}
