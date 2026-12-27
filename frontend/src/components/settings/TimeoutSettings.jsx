import { Card, INPUT_CLASS } from './primitives'
import ResetToDefault from './ResetToDefault'
import { defaultValueAt } from './settingDefaults.js'

function TimeoutField({ config, configDefaults, setField, section, field, id, label, help, ...bounds }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-content">{label}</label>
      <input id={id} type="number" {...bounds} className={INPUT_CLASS}
        value={config[section]?.[field] ?? defaultValueAt(configDefaults, section, field) ?? ''}
        onChange={(event) => setField(section, field, Number(event.target.value))} />
      <p className="mt-1 text-xs text-content-muted">{help}</p>
      <ResetToDefault label={label} section={section} field={field}
        config={config} configDefaults={configDefaults} setField={setField} />
    </div>
  )
}

export default function TimeoutSettings(props) {
  return (
    <Card title="Time Limits"
      help="Changes apply to new operations.">
      <TimeoutField {...props} section="comfyui" field="repair_timeout_minutes" id="klein-repair-timeout"
        label="Klein Repair (min)" min={0} max={1440} step={1}
        help="Includes watermark cleanup and queue time. Zero disables the limit." />
      <TimeoutField {...props} section="comfyui" field="improve_timeout_minutes" id="bank-improve-timeout"
        label="Bank Improve (min)" min={0} max={1440} step={1}
        help="Includes upscaling. Zero disables the limit." />
      <TimeoutField {...props} section="timeouts" field="processing_multiplier" id="processing-timeout-multiplier"
        label="Processing Multiplier" min={0.1} max={100} step={0.1}
        help="Unlimited operations stay unlimited." />
      <TimeoutField {...props} section="timeouts" field="network_multiplier" id="network-timeout-multiplier"
        label="Network Multiplier" min={0.1} max={100} step={0.1}
        help="Higher values delay connection errors." />
    </Card>
  )
}
