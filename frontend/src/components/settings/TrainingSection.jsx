import { useEffect, useState } from 'react'
import { apiFetch } from '../../api/fetchClient'
import { INPUT_CLASS, Card } from './primitives'
import PasswordInput from '../common/PasswordInput.jsx'
import { SettingsGroup, SettingsGroupsToc, useSettingsGroupProps } from './SettingsGroupsView'
import { TRAINING_GROUPS } from './settingsGroups'
import ResetToDefault from './ResetToDefault'
import { defaultValueAt } from './settingDefaults.js'

// Keep in sync with backend TRAIN_TYPES (face_dataset_service.py) — 'flux' had
// been forgotten here when the FLUX.1 family landed (fixed alongside flux2klein).
const FAMILY_OPTIONS = ['zimage', 'sdxl', 'krea', 'flux', 'flux2klein', 'anima', 'qwenimage21']

const STARTING_KINDS = [['character', 'Character'], ['concept', 'Concept'], ['style', 'Style']]

/* The preset a new dataset of this family starts on, per dataset type. Stored
   as training.starting_presets[family][kind]; '' means the app defaults. Saved
   settings are never overwritten: only a dataset with none gets the preset. */
function StartingPresets({ config, setField }) {
  const family = config.training.default_family
  const [presets, setPresets] = useState(null)
  useEffect(() => {
    let live = true
    apiFetch('/api/train/presets')
      .then((d) => { if (live) setPresets(d.presets || []) })
      .catch(() => { if (live) setPresets([]) })
    return () => { live = false }
  }, [])
  const table = config.training.starting_presets || {}
  const choose = (kind, value) => setField('training', 'starting_presets', {
    ...table, [family]: { ...(table[family] || {}), [kind]: value },
  })
  return (
    <div id="training-starting-presets" className="col-span-full">
      <p className="text-sm font-medium text-content">{family} Preset</p>
      <div className="mt-1 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {STARTING_KINDS.map(([kind, label]) => {
          const options = (presets || []).filter((p) => p.train_type === family
            && (!p.dataset_kind || p.dataset_kind === kind))
          return (
            <label key={kind} className="flex flex-col gap-1 text-sm text-content-muted">{label}
              <select value={table[family]?.[kind] ?? ''} disabled={presets == null}
                onChange={(e) => choose(kind, e.target.value)} className={INPUT_CLASS}>
                <option value="">None (app defaults)</option>
                {options.map((p) => <option key={p.id} value={String(p.id)}>{p.name}</option>)}
              </select>
            </label>
          )
        })}
      </div>
      <p className="mt-1 text-xs text-content-muted">
        Saved dataset settings take priority.
      </p>
    </div>
  )
}

/* Concept face masking (issue #15, reported by shivdbz2010 on GitHub). Both knobs
   are exposed because nobody has measured the right value — no public A/B of a
   concept LoRA trained with vs without face masking exists — so a frozen number
   would be a guess dressed as a default. Every shipped value is read from the
   server payload; a literal here would drift the day the default moves. */
function ConceptFaceMaskCard({ config, setField, configDefaults }) {
  const dflt = (key) => defaultValueAt(configDefaults, 'face_mask', key)
  return (
    <Card title="Concept Face Masking"
      help="Only affects training with face masking enabled.">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="face-mask-expand" className="block text-sm font-medium text-content">
            Head Coverage (×)
          </label>
          <input
            id="face-mask-expand"
            type="number"
            min="1"
            max="3"
            step="0.1"
            value={config.face_mask?.expand ?? dflt('expand')}
            onChange={(e) => setField('face_mask', 'expand', parseFloat(e.target.value) || dflt('expand'))}
            className={INPUT_CLASS}
          />
          <ResetToDefault label="Head coverage" section="face_mask" field="expand"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
        <div>
          <label htmlFor="face-mask-min-weight" className="block text-sm font-medium text-content">
            Face Loss Weight
          </label>
          <input
            id="face-mask-min-weight"
            type="number"
            min="0.05"
            max="1"
            step="0.05"
            value={config.face_mask?.min_weight ?? dflt('min_weight')}
            onChange={(e) => setField('face_mask', 'min_weight', parseFloat(e.target.value) || dflt('min_weight'))}
            className={INPUT_CLASS}
          />
          <p className="mt-1 text-xs text-content-muted">
            Lower values reduce the effect of faces on training.
          </p>
          <ResetToDefault label="Face Loss Weight" section="face_mask" field="min_weight"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
      </div>
    </Card>
  )
}

export default function TrainingSection(props) {
  const { config, setField, configDefaults } = props
  // Summary + collapsible groups — same shells as Image engines.
  const [defaultsGroup, peerGroup, maskingGroup] = TRAINING_GROUPS
  const groupProps = useSettingsGroupProps('training')
  return (
    <div className="space-y-4">
      <SettingsGroupsToc sectionId="training" groups={TRAINING_GROUPS} />

      <SettingsGroup {...groupProps(defaultsGroup)}>
      <Card title="Defaults">
        <div>
          <label htmlFor="training-default-family" className="block text-sm font-medium text-content">Training Family</label>
          <select
            id="training-default-family"
            value={config.training.default_family}
            onChange={(e) => setField('training', 'default_family', e.target.value)}
            className={INPUT_CLASS}
          >
            {FAMILY_OPTIONS.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
        <StartingPresets config={config} setField={setField} />
      </Card>
      </SettingsGroup>

      <SettingsGroup {...groupProps(peerGroup)}>
      <Card title="Remote Training"
        help="Enter the local ai-toolkit address. Remote runs send the dataset to the selected machine.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="aitoolkit-url" className="block text-sm font-medium text-content">
              ai-toolkit URL
            </label>
            <input
              id="aitoolkit-url"
              type="text"
              placeholder="http://localhost:8675"
              value={config.aitoolkit?.url || ''}
              onChange={(e) => setField('aitoolkit', 'url', e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="aitoolkit-token" className="block text-sm font-medium text-content">
              Access Token <span className="text-content-subtle">(Optional)</span>
            </label>
            <PasswordInput
              id="aitoolkit-token"
              label="Access Token"
              value={config.aitoolkit?.token || ''}
              onChange={(e) => setField('aitoolkit', 'token', e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        </div>
      </Card>
      </SettingsGroup>

      <SettingsGroup {...groupProps(maskingGroup)}>
      <ConceptFaceMaskCard config={config} setField={setField} configDefaults={configDefaults} />
      </SettingsGroup>
    </div>
  )
}
