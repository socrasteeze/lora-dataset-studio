import { engineCatalog } from '../../engines/catalog.js'
import { capabilityDestination, deriveSetupSteps } from '../../hooks/useSetupSteps.js'
import { pluginActive, pluginDesired } from '../../plugins/lifecycle.js'
import { pluginSettingsPath } from '../../pages/pluginSettings.js'

export const SETUP_GOALS = [
  { id: 'dataset', title: 'Prepare Dataset', description: 'Import your images, organize them and edit captions. No extra download needed.', icon: 'images' },
  { id: 'captions', title: 'Auto Caption', description: 'Let a local AI describe your images. We will help connect it and choose a vision model.', icon: 'captions' },
  { id: 'images', title: 'Generate Images', description: 'Choose an image engine, then prepare only the tools and models it needs.', icon: 'generate' },
  { id: 'plugins', title: 'Videos & Plugins', description: 'Open Plugins to choose a plugin, then follow its activation and preparation steps.', icon: 'plugins' },
]

const ID = /^[a-z][a-z0-9_-]{0,63}(\.[a-z][a-z0-9_-]{0,63})?$/
export function normalizeJourney(value) {
  if (!value || !SETUP_GOALS.some(goal => goal.id === value.goal)) return null
  const result = { goal: value.goal }
  for (const key of ['plugin', 'engine']) {
    if (typeof value[key] === 'string' && ID.test(value[key])) result[key] = value[key]
  }
  if (typeof value.capability === 'string' && value.capability.length <= 200) result.capability = value.capability
  return result
}

export function journeyPath(value) {
  const journey = normalizeJourney(value)
  return journey ? '/setup?' + new URLSearchParams(journey) : '/setup'
}

export function journeyToolPath(step, value) {
  const params = new URLSearchParams(normalizeJourney(value) || {})
  params.set('step', step)
  return '/setup?' + params
}

export function localJourneyPath(value) {
  return typeof value === 'string' && /^\/(?!\/)[^\s\\\u0000-\u001f]*$/.test(value) ? value : null
}

export function journeyProducts(catalog, installed = []) {
  const products = new Map()
  for (const product of catalog?.products || []) {
    const release = product.recommended || product.releases?.[0]
    if (release?.manifest) products.set(product.id, { id: product.id, name: release.manifest.name,
      description: release.manifest.description, experience: release.manifest.experience,
      issues: release.compatibility_issues || [], price: release.price, installed: false })
  }
  for (const plugin of installed) {
    products.set(plugin.id, { ...products.get(plugin.id), id: plugin.id, name: plugin.name,
      description: plugin.description, experience: plugin.package_contract?.experience,
      installed: true })
  }
  return [...products.values()]
}

const action = (label, to) => ({ label, to })
const row = (id, title, ready, description, next) => ({ id, title, ready, description, action: next })
const finish = (title, description, to, label) => ({ title, description, links: [action(label, to)] })

function pluginLifecycle(plugin, product, journey) {
  const installedPath = '/plugins?tab=installed&plugin=' + encodeURIComponent(journey.plugin || '')
  const discoverPath = '/plugins?plugin=' + encodeURIComponent(journey.plugin || '')
  const activationReady = !!plugin && pluginActive(plugin) && pluginDesired(plugin) && !plugin.pending_action
  const rows = [
    row('package', 'Install ' + (product?.name || plugin?.name || 'the plugin'), !!plugin,
      plugin ? 'Package downloaded'
        : 'Check requirements and price before installing.',
      action('Review Plugin', discoverPath)),
    row('activation', 'Activate Plugin', activationReady,
      activationReady ? 'Active'
        : plugin?.pending_action ? 'Restart LDS to apply changes.'
          : !plugin ? 'Installation requires a restart.'
            : plugin.error || 'Enable or repair the plugin.',
      action(plugin?.pending_action ? 'Apply Changes' : 'Open Plugins', installedPath)),
  ]
  if (plugin?.environment) rows.push(row('environment', 'Plugin Tools', plugin.environment.ready === true,
    plugin.environment.ready ? 'Ready'
      : plugin.environment.reason || 'Install the plugin environment.',
    action('Prepare Tools', installedPath)))
  return rows
}

/** All readiness comes from the live probes. Clicks never mark a step ready. */
export function deriveJourney(value, { caps = {}, runtime = null, installed = [], catalog = null,
  productRows = [], interfaceProblem = '' } = {}) {
  const journey = normalizeJourney(value)
  if (!journey) return null
  const goal = SETUP_GOALS.find(item => item.id === journey.goal)
  const result = { title: goal.title, rows: [], ready: false, first: null }
  const tools = step => journeyToolPath(step, journey)
  if (journey.goal === 'dataset') {
    result.rows = [row('workspace', 'Import Images', true,
      'No plugin or model required')]
    result.first = finish('Create Dataset', 'Name the dataset and import images.',
      '/datasets', 'Create Dataset')
  } else if (journey.goal === 'captions') {
    const llm = deriveSetupSteps(caps, runtime).find(step => step.id === 'ollama')
    const name = llm.isLmStudio ? 'LM Studio' : 'Ollama'
    result.rows = [
      row('service', 'Connect ' + name, llm.reachable,
        llm.reachable ? name + ' is responding.'
          : llm.managedInitializing ? 'Service starting. Check again shortly.'
            : name + ' is offline.',
        action('Connect ' + name, tools('ollama'))),
      row('model', 'Vision Model', llm.reachable && llm.visionModelReady,
        llm.visionModelReady ? 'Model available'
          : 'Select or download a vision model.',
        action(llm.isLmStudio ? 'Load Model' : 'Download Model', tools('ollama'))),
    ]
    result.first = finish('Caption Images', 'Choose a local model in Captions.',
      '/datasets?section=captions', 'Open Captions')
  } else if (journey.goal === 'images') {
    const engine = engineCatalog().find(item => item.id === journey.engine)
    if (!engine) return { ...result, chooseEngine: true }
    result.title = engine.label
    if (engine.plugin) {
      const plugin = installed.find(item => item.id === engine.plugin)
      result.rows.push(...pluginLifecycle(plugin, null, { ...journey, plugin: engine.plugin }))
    }
    if (engine.kind === 'local') result.rows.push(row('service', 'Connect ComfyUI', caps.comfyui?.reachable === true,
      caps.comfyui?.reachable ? 'ComfyUI is running.'
        : 'Start or connect ComfyUI.',
      action('Connect ComfyUI', tools('comfyui'))))
    const target = engine.plugin ? pluginSettingsPath(engine.plugin)
      : tools(engine.id === 'krea' ? 'install' : 'comfyui')
    result.rows.push(row('engine', 'Prepare ' + engine.label, caps.engines?.[engine.id] === true,
      caps.engines?.[engine.id] ? 'Engine ready'
        : engine.kind === 'local' ? 'Install missing models and tools.'
          : 'Connect your account or API key. Check pricing before generating.',
      action(engine.kind === 'local' ? 'Prepare Engine' : 'Connect Engine', target)))
    result.first = finish('Generate Image', 'Add a reference photo to a character dataset. Select ' + engine.label + ' and enter your prompt.',
      '/datasets?section=add&panel=generate', 'Generate Variations')
  } else {
    const product = journeyProducts(catalog, installed).find(item => item.id === journey.plugin)
    if (!journey.plugin) return { ...result, choosePlugin: true }
    const plugin = installed.find(item => item.id === journey.plugin)
    result.title = product?.name || plugin?.name || journey.plugin
    result.rows = pluginLifecycle(plugin, product, journey)
    if (result.rows.every(item => item.ready)) {
      if (interfaceProblem) result.rows.push(row('interface', 'Load Plugin', false,
        interfaceProblem, { label: 'Reload LDS', kind: 'reload' }))
      else if (productRows.length && !productRows.some(item => item.label === journey.capability)) {
        return { ...result, chooseCapability: true }
      } else if (productRows.length) {
        const selected = productRows.find(item => item.label === journey.capability)
        const destination = capabilityDestination({ ...selected, ok: selected.state === 'ready', pending: selected.state === 'pending' })
        let target = localJourneyPath(destination?.href) || pluginSettingsPath(plugin.id) + '?focus=plugin-preparation'
        if (target.startsWith('/setup')) {
          const query = new URL(target, 'http://lds.invalid').searchParams
          target = journeyToolPath(query.get('step') || 'tools', journey)
        }
        result.rows.push(row('function', selected.label, selected.state === 'ready',
          selected.note || selected.what || 'Check the plugin requirements.',
          action('Prepare Function', target)))
      } else {
        result.manual = true
        result.rows.push(row('manual', 'Plugin Instructions', false,
          product?.experience?.setup_hint || 'No automatic check. Follow the plugin instructions.',
          action('Plugin Settings', pluginSettingsPath(plugin.id))))
      }
    } else result.rows.push(row('function', 'Choose Function', false,
      'Requires an active plugin',
      action('Open Plugins', '/plugins?tab=installed')))
    result.first = { title: 'Try Plugin', description: journey.capability
      ? 'Open the plugin and try ' + journey.capability + '.'
      : 'Use the plugin’s own entry points to start your first task.',
    links: (product?.experience?.entrypoints || []).filter(item => localJourneyPath(item.path))
      .map(item => action(item.label, item.path)) }
  }
  result.next = result.rows.find(item => !item.ready)
  result.ready = result.rows.length > 0 && !result.next
  return result
}
