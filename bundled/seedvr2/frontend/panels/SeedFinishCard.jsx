import { Card, ResetToDefault } from '@lds/plugin-sdk/ui'
import { defaultValueAt } from '@lds/plugin-sdk/data'

const FIELDS = [
  { key: 'seedvr2-finish-sharpen', name: 'sharpen', label: 'Sharpen', max: 1.5, step: 0.05, hint: 'High values can cause outlines.' },
  { key: 'seedvr2-finish-grain', name: 'grain', label: 'Film grain', max: 0.05, step: 0.002, hint: 'Set to 0 for no grain.' },
  { key: 'seedvr2-finish-grain-saturation', name: 'grain_saturation', label: 'Grain colour', max: 1, step: 0.05, hint: '0 for monochrome, 1 for colour.' },
]

export default function SeedFinishCard({ config, setField, configDefaults }) {
  return (
    <Card id="seedvr2-finish" title="SeedVR2 finishing pass">
      {FIELDS.map(({ key: id, name, label, max, step, hint }) => {
        const field = `finish_${name}`
        const value = Number(config.seedvr2?.[field] ?? defaultValueAt(configDefaults, 'seedvr2', field)) || 0
        return (
          <div key={field} className="mt-3 sm:max-w-md">
            <label htmlFor={id} className="block text-xs font-medium text-content">{label} ({value})</label>
            <input id={id} type="range" min={0} max={max} step={step} value={value}
              onChange={event => setField('seedvr2', field, Number(event.target.value))}
              className="mt-1 w-full accent-violet-500" />
            <p className="mt-1 text-2xs text-content-subtle">{hint}</p>
            <ResetToDefault label={label} section="seedvr2" field={field}
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
        )
      })}
    </Card>
  )
}
