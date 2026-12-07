import { improvePreparations } from '../../utils/improveEngines'
import SettingsLink from './SettingsLink'

export function ImprovePathLinks({ files }) {
  if (!files?.length) return null
  return (
    <ul className="mt-1 text-xs">
      {files.map(({ label, settings_focus }) => (
        <li key={settings_focus} className="flex items-center gap-2">
          <span className="whitespace-nowrap">{label}</span>
          <SettingsLink section="engines" focus={settings_focus} tone="warning" showArrow={false}
            className="inline-flex min-h-10 items-center whitespace-nowrap lg:min-h-0">
            Set path<span className="sr-only"> for {label}</span>
          </SettingsLink>
        </li>
      ))}
    </ul>
  )
}

/** Visible, keyboard-accessible preparation beside the disabled action. */
export default function ImprovePreparationLinks({ caps }) {
  const preparations = improvePreparations(caps)
  if (!preparations.length) return null
  return (
    <div className="w-full min-w-0 space-y-1 text-xs text-content-muted">
      {preparations.map(engine => (
        <p key={engine.id} className="[overflow-wrap:anywhere]">
          {engine.label} needs preparation.{' '}
          <SettingsLink pluginId={engine.plugin} tone="warning"
            className="inline-flex min-h-10 items-center lg:min-h-0">
            Prepare {engine.label}
          </SettingsLink>
        </p>
      ))}
    </div>
  )
}
