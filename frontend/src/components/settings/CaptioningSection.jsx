import { INPUT_CLASS, Card, TextField } from './primitives'
import { SettingsGroup, SettingsGroupsToc, useSettingsGroupProps } from './SettingsGroupsView'
import { CAPTIONING_GROUPS } from './settingsGroups'
import ResetToDefault from './ResetToDefault'
import { useCapabilities } from '../../context/CapabilitiesContext'
import { defaultValueAt } from './settingDefaults.js'
import { folderNamesValue, splitFolderNames } from './bankFolderNames.js'
import { localLlmLabel } from '../../utils/localLlm.js'
import { AUTO_CAPTION_LABEL, AUTO_CAPTION_HELP } from '../../utils/captionEngines.js'
import { importInputLimitLine, IMPORT_INPUT_UNLIMITED_NOTE } from '../dataset/importPolicy.js'

// Decoded RGB costs 3 bytes per pixel, and an edit or analysis pass can hold a
// second copy at the same time — so the choices are labelled in the memory they
// actually commit, not in abstract megapixels. `0` is offered because "remove
// the limit" is a legitimate answer for a panorama or a camera master; it is
// last, and it says what it disarms.
const INPUT_MAX_PIXELS_OPTIONS = [
  { value: 16 * 1024 * 1024, label: '16 Mi-pixels · ~48 MiB per decode' },
  { value: 32 * 1024 * 1024, label: '32 Mi-pixels · ~96 MiB per decode' },
  { value: 64 * 1024 * 1024, label: '64 Mi-pixels · ~192 MiB per decode (default)' },
  { value: 128 * 1024 * 1024, label: '128 Mi-pixels · ~384 MiB per decode' },
  { value: 256 * 1024 * 1024, label: '256 Mi-pixels · ~768 MiB per decode' },
  { value: 0, label: 'No Limit' },
]

const INPUT_MAX_SIDE_OPTIONS = [
  { value: 8192, label: '8192 px' },
  { value: 16384, label: '16384 px (default)' },
  { value: 32768, label: '32768 px' },
  { value: 65536, label: '65536 px' },
  { value: 0, label: 'No Limit' },
]

// The stored id 'ollama' is in users' config files and means "the configured local
// provider" now, so it never moves -- only the word beside it follows the choice made
// two panels up, in Local tools.
const captioningOptions = (llm) => [
  { id: 'auto', label: AUTO_CAPTION_LABEL },
  { id: 'qwen3vl', label: 'Qwen3-VL Only' },
  { id: 'joycaption', label: 'JoyCaption Only' },
  { id: 'wd14', label: 'WD14 Tagger' },
  { id: 'ollama', label: `${llm} vision` },
  { id: 'none', label: 'None' },
]

// Same shape, same word ("backend"), same 'auto'-first order as the captioning
// engine above — deliberately, because it is the same idea: two interchangeable
// engines and a default that picks whichever is installed. Read by BOTH Find
// watermarks surfaces (bank and dataset), which used to disagree: the bank had
// always taken the detector when present, the dataset had never looked.
const WATERMARK_BACKEND_OPTIONS = [
  { id: 'auto', label: 'Auto' },
  { id: 'detector', label: 'Watermark Detector' },
  { id: 'vision', label: 'Vision Model (Ollama)' },
]

export default function CaptioningSection({ config, setField, configDefaults }) {
  const { caps } = useCapabilities()
  // From `config`, not from caps: this screen shows what is SAVED, and the provider
  // select sits on it -- reading a capability snapshot would lag a change by a refresh.
  const llmName = localLlmLabel({ local_llm: config.local_llm })
  const CAPTIONING_OPTIONS = captioningOptions(llmName)
  // The bank thresholds below were tuned on a real 36 000-image bank and are
  // re-tuned between releases: the numbers shown when a key is missing, like the
  // ones "Reset to default" writes, come from the server (config_defaults).
  const bankDefault = (key) => defaultValueAt(configDefaults, 'bank', key)
  const excludedNames = folderNamesValue(config.bank_processing?.excluded_folder_names,
    defaultValueAt(configDefaults, 'bank_processing', 'excluded_folder_names'))
  const importDefault = (key) => defaultValueAt(configDefaults, 'dataset_import', key)
  const importEncoding = String(config.dataset_import?.encoding ?? importDefault('encoding') ?? 'preserve')
  const preservesOriginals = importEncoding === 'preserve'
  const inputDefault = (key) => defaultValueAt(configDefaults, 'image_input', key)
  // The sentence must quote the CONFIGURED budget, not a copy of the shipped
  // default: this card is where the number is changed, so it is the last place
  // allowed to describe a value the app no longer uses.
  const inputMaxSide = Number(config.image_input?.max_side ?? inputDefault('max_side') ?? 16384)
  const inputMaxPixels = Number(
    config.image_input?.max_pixels ?? inputDefault('max_pixels') ?? 64 * 1024 * 1024)
  const inputLimit = importInputLimitLine(
    { input_max_side: inputMaxSide, input_max_pixels: inputMaxPixels })
  const inputUnlimited = !inputMaxSide || !inputMaxPixels
  // Summary + collapsible groups — same shells as Image engines; a collapsed
  // group opens itself under any ?focus= deep-link or search hit.
  const [importGroup, captionGroup, watermarkGroup, qualityGroup] = CAPTIONING_GROUPS
  const groupProps = useSettingsGroupProps('captioning')
  return (
    <div className="space-y-4">
      <SettingsGroupsToc sectionId="captioning" groups={CAPTIONING_GROUPS} />

      <SettingsGroup {...groupProps(importGroup)}>
      <Card
        title="Dataset Import"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="dataset-import-max-side" className="block text-sm font-medium text-content">
              WebP Resolution
            </label>
            <select id="dataset-import-max-side"
              value={String(config.dataset_import?.max_side ?? importDefault('max_side'))}
              onChange={(e) => setField('dataset_import', 'max_side', Number(e.target.value))}
              className={INPUT_CLASS}>
              <option value="1024">1024 px</option>
              <option value="1536">1536 px</option>
              <option value="2048">2048 px</option>
              <option value="4096">4096 px</option>
              <option value="0">Original Size</option>
            </select>
            <p className="mt-0.5 text-xs text-content-muted">
              {preservesOriginals
                ? 'Preserve Originals skips resizing.'
                : 'WebP keeps the aspect ratio and never enlarges images.'}
            </p>
            <ResetToDefault label="WebP Resolution" section="dataset_import" field="max_side"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="dataset-import-encoding" className="block text-sm font-medium text-content">
              Encoding
            </label>
            <select id="dataset-import-encoding"
              value={importEncoding}
              onChange={(e) => setField('dataset_import', 'encoding', e.target.value)}
              className={INPUT_CLASS}>
              <option value="preserve">Preserve Originals (Default)</option>
              <option value="standard">WebP 92</option>
              <option value="high">WebP 100</option>
              <option value="lossless">Lossless WebP</option>
            </select>
            {importEncoding === 'lossless' && (
              <p className="mt-0.5 text-xs text-content-muted">Lossless WebP can use about 5× as much disk space.</p>
            )}
            <ResetToDefault label="Encoding" section="dataset_import" field="encoding"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
        </div>
        <p className="mt-3 text-xs text-content-muted">
          <span className="font-medium">All imports</span> must fit {inputLimit}, including WebP and auto head crops. Resize larger images or raise the Image Size Limit.
        </p>
        <p className="mt-3 text-xs text-content-muted">
          Applies to <span className="font-medium">new imports only</span>. You cannot recover originals from converted WebP files.
        </p>
      </Card>

      <Card
        title="Image Size Limit"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="image-input-max-pixels" className="block text-sm font-medium text-content">
              Maximum Pixels
            </label>
            <select id="image-input-max-pixels"
              value={String(inputMaxPixels)}
              onChange={(e) => setField('image_input', 'max_pixels', Number(e.target.value))}
              className={INPUT_CLASS}>
              {INPUT_MAX_PIXELS_OPTIONS.map((o) => (
                <option key={o.value} value={String(o.value)}>{o.label}</option>
              ))}
            </select>
            <p className="mt-0.5 text-xs text-content-muted">
              Edits and analysis can use twice the memory shown.
            </p>
            <ResetToDefault label="Maximum Pixels" section="image_input" field="max_pixels"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="image-input-max-side" className="block text-sm font-medium text-content">
              Maximum Side
            </label>
            <select id="image-input-max-side"
              value={String(inputMaxSide)}
              onChange={(e) => setField('image_input', 'max_side', Number(e.target.value))}
              className={INPUT_CLASS}>
              {INPUT_MAX_SIDE_OPTIONS.map((o) => (
                <option key={o.value} value={String(o.value)}>{o.label}</option>
              ))}
            </select>
            <ResetToDefault label="Maximum Side" section="image_input" field="max_side"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
        </div>
        {inputUnlimited && (
          <p className="mt-3 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-content">
            <span className="font-medium">No limit is set.</span> {IMPORT_INPUT_UNLIMITED_NOTE}
          </p>
        )}
        <p className="mt-3 text-xs text-content-muted">
          Bank inference skips images over 16 Mi-pixels or 8192 px per side.
        </p>
      </Card>

      </SettingsGroup>

      <SettingsGroup {...groupProps(captionGroup)}>
      <Card
        title="Captioning"
        help={`${AUTO_CAPTION_HELP} Anima uses the local LLM instead.`}
      >
        <div>
          <label htmlFor="captioning-backend" className="block text-sm font-medium text-content">Captioning Backend</label>
          <select
            id="captioning-backend"
            value={config.captioning.backend}
            onChange={(e) => setField('captioning', 'backend', e.target.value)}
            className={INPUT_CLASS}
          >
            {!CAPTIONING_OPTIONS.some((o) => o.id === config.captioning.backend) && (
              <option value={config.captioning.backend} disabled>Engine Unavailable</option>
            )}
            {CAPTIONING_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
          <ResetToDefault label="Captioning backend" section="captioning" field="backend"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
        <label className="mt-3 flex items-start gap-2 text-sm text-content">
          <input id="captioning-bank-sidecar-sync" type="checkbox"
            checked={(config.captioning?.bank_sidecar_sync
              ?? defaultValueAt(configDefaults, 'captioning', 'bank_sidecar_sync')) !== false}
            onChange={(e) => setField('captioning', 'bank_sidecar_sync', e.target.checked)}
            className="mt-0.5" />
          <span>
            <span className="font-medium">Write Caption Files</span>
            <span className="block text-xs text-content-muted">
              Updates the matching .txt file in writable banks. Clearing a caption keeps the file.
            </span>
          </span>
        </label>
        <ResetToDefault label="Write Caption Files" section="captioning" field="bank_sidecar_sync"
          config={config} configDefaults={configDefaults} setField={setField} />
      </Card>
      <Card
        title="Tagging (WD14)"
      >
        <div>
          <label htmlFor="wd14-device" className="block text-sm font-medium text-content">Tagging Device</label>
          <select id="wd14-device" value={config.wd14?.device || defaultValueAt(configDefaults, 'wd14', 'device')}
            onChange={(e) => setField('wd14', 'device', e.target.value)} className={INPUT_CLASS}>
            <option value="auto">Auto (GPU/CPU)</option>
            <option value="cuda">GPU (CUDA Required)</option>
            <option value="cpu">CPU</option>
          </select>
          <ResetToDefault label="Tagging Device" section="wd14" field="device"
            config={config} configDefaults={configDefaults} setField={setField} />
          {caps?.wd14_gpu_warning && (
            <p role="status" className="mt-2 text-xs text-amber-400">{caps.wd14_gpu_warning}</p>
          )}
        </div>
      </Card>

      </SettingsGroup>

      <SettingsGroup {...groupProps(watermarkGroup)}>
      <Card
        title="Watermark Inpainting" help="GPU cleaning pauses ComfyUI."
      >
        <div>
          <label htmlFor="watermark-device" className="block text-sm font-medium text-content">Processing Device</label>
          <select id="watermark-device" value={config.watermark?.device || defaultValueAt(configDefaults, 'watermark', 'device')}
            onChange={(e) => setField('watermark', 'device', e.target.value)} className={INPUT_CLASS}>
            <option value="auto">Auto (GPU/CPU)</option>
            <option value="cuda">GPU (CUDA Required)</option>
            <option value="cpu">CPU</option>
          </select>
          <ResetToDefault label="Processing Device" section="watermark" field="device"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
        <label className="mt-3 flex items-start gap-2 text-sm text-content">
          <input id="watermark-allow-crop" type="checkbox"
            checked={config.watermark?.allow_crop === true}
            onChange={(e) => setField('watermark', 'allow_crop', e.target.checked)}
            className="mt-0.5" />
          <span>
            <span className="font-medium">Automatic Crop</span>
            <span className="block text-xs text-content-muted">
              When off, the app repaints border marks.
            </span>
          </span>
        </label>
        <TextField id="watermark-custom-workflow" label="Custom Klein Workflow"
          value={config.watermark_clean?.custom_workflow ?? ''}
          onChange={(value) => setField('watermark_clean', 'custom_workflow', value)}
          help="Use a ComfyUI API JSON path on the host. Leave blank for the default." />
      </Card>

      </SettingsGroup>

      <SettingsGroup {...groupProps(qualityGroup)}>
      <Card
        title="Face Similarity"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="face-threshold-green" className="block text-sm font-medium text-content">
              Green Threshold
            </label>
            <input
              id="face-threshold-green"
              type="number"
              min="0"
              max="1"
              step="0.01"
              value={config.face_scoring.green}
              onChange={(e) => setField('face_scoring', 'green', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS}
            />
            <ResetToDefault label="Green Threshold" section="face_scoring" field="green"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="face-threshold-orange" className="block text-sm font-medium text-content">
              Orange Threshold
            </label>
            <input
              id="face-threshold-orange"
              type="number"
              min="0"
              max="1"
              step="0.01"
              value={config.face_scoring.orange}
              onChange={(e) => setField('face_scoring', 'orange', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS}
            />
            <ResetToDefault label="Orange Threshold" section="face_scoring" field="orange"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
        </div>
      </Card>

      <Card
        id="bank-quality-thresholds"
        title="Bank Triage"
        help="Quality flags update when you save."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="bank-sharpness-min" className="block text-sm font-medium text-content">
              Minimum Sharpness
            </label>
            <input id="bank-sharpness-min" type="number" min="0" step="10"
              value={config.bank?.sharpness_min ?? bankDefault('sharpness_min')}
              onChange={(e) => setField('bank', 'sharpness_min', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS} />
            <ResetToDefault label="Minimum Sharpness" section="bank" field="sharpness_min"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-noise-max" className="block text-sm font-medium text-content">
              Maximum Noise
            </label>
            <input id="bank-noise-max" type="number" min="0" step="1"
              value={config.bank?.noise_max ?? bankDefault('noise_max')}
              onChange={(e) => setField('bank', 'noise_max', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS} />
            <ResetToDefault label="Maximum Noise" section="bank" field="noise_max"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-uniformity-min" className="block text-sm font-medium text-content">
              Minimum Uniformity
            </label>
            <input id="bank-uniformity-min" type="number" min="0" step="1"
              value={config.bank?.uniformity_min ?? bankDefault('uniformity_min')}
              onChange={(e) => setField('bank', 'uniformity_min', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS} />
            <ResetToDefault label="Minimum Uniformity" section="bank" field="uniformity_min"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-min-side" className="block text-sm font-medium text-content">
              Minimum Side (px)
            </label>
            <input id="bank-min-side" type="number" min="0" step="64"
              value={config.bank?.min_side ?? bankDefault('min_side')}
              onChange={(e) => setField('bank', 'min_side', parseInt(e.target.value, 10) || 0)}
              className={INPUT_CLASS} />
            <ResetToDefault label="Minimum Side" section="bank" field="min_side"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-detail-min" className="block text-sm font-medium text-content">
              Minimum Detail
            </label>
            <input id="bank-detail-min" type="number" min="0" max="1" step="0.02"
              value={config.bank?.detail_min ?? bankDefault('detail_min')}
              onChange={(e) => setField('bank', 'detail_min', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS} />
            <ResetToDefault label="Minimum Detail" section="bank" field="detail_min"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-bars-max" className="block text-sm font-medium text-content">
              Maximum Black Bars
            </label>
            <input id="bank-bars-max" type="number" min="0" max="1" step="0.01"
              value={config.bank?.bars_max ?? bankDefault('bars_max')}
              onChange={(e) => setField('bank', 'bars_max', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS} />
            <ResetToDefault label="Maximum Black Bars" section="bank" field="bars_max"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-dup-distance" className="block text-sm font-medium text-content">
              Duplicate Distance
            </label>
            <input id="bank-dup-distance" type="number" min="0" max="16" step="1"
              value={config.bank?.dup_distance ?? bankDefault('dup_distance')}
              onChange={(e) => setField('bank', 'dup_distance', parseInt(e.target.value, 10) || 0)}
              title="Maximum dHash distance on the next scan."
              className={INPUT_CLASS} />
            <ResetToDefault label="Duplicate Distance" section="bank" field="dup_distance"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-face-threshold" className="block text-sm font-medium text-content">
              Same-Person Similarity
            </label>
            <input id="bank-face-threshold" type="number" min="0" max="1" step="0.01"
              value={config.bank?.face_threshold ?? bankDefault('face_threshold')}
              onChange={(e) => setField('bank', 'face_threshold', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS} />
            <ResetToDefault label="Same-Person Similarity" section="bank" field="face_threshold"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-aesthetic-min" className="block text-sm font-medium text-content">
              Minimum Aesthetic Score
            </label>
            <input id="bank-aesthetic-min" type="number" min="0" max="10" step="0.5"
              value={config.bank?.aesthetic_min ?? bankDefault('aesthetic_min')}
              onChange={(e) => setField('bank', 'aesthetic_min', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS} />
            <ResetToDefault label="Minimum Aesthetic Score" section="bank" field="aesthetic_min"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-nsfw-max" className="block text-sm font-medium text-content">
              Maximum NSFW Score
            </label>
            <input id="bank-nsfw-max" type="number" min="0" max="1" step="0.05"
              value={config.bank?.nsfw_max ?? bankDefault('nsfw_max')}
              onChange={(e) => setField('bank', 'nsfw_max', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS} />
            <ResetToDefault label="Maximum NSFW Score" section="bank" field="nsfw_max"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="wmdet-backend" className="block text-sm font-medium text-content">
              Watermark Detection
            </label>
            <select id="wmdet-backend"
              value={String(config.watermark_detect?.backend
                ?? defaultValueAt(configDefaults, 'watermark_detect', 'backend'))}
              onChange={(e) => setField('watermark_detect', 'backend', e.target.value)}
              title="Auto falls back to the vision model."
              className={INPUT_CLASS}>
              {WATERMARK_BACKEND_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
            <ResetToDefault label="Watermark Detection" section="watermark_detect"
              field="backend" config={config} configDefaults={configDefaults}
              setField={setField} />
          </div>
          <div>
            <label htmlFor="wmdet-threshold" className="block text-sm font-medium text-content">
              Detector Sensitivity
            </label>
            <input id="wmdet-threshold" type="number" min="0" max="1" step="0.01"
              value={config.watermark_detect?.threshold
                ?? defaultValueAt(configDefaults, 'watermark_detect', 'threshold')}
              onChange={(e) => setField('watermark_detect', 'threshold',
                parseFloat(e.target.value) || 0)}
              title="Lower values detect fainter marks."
              className={INPUT_CLASS} />
            <ResetToDefault label="Detector Sensitivity" section="watermark_detect"
              field="threshold" config={config} configDefaults={configDefaults}
              setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-style-threshold" className="block text-sm font-medium text-content">
              Same-Style Similarity
            </label>
            <input id="bank-style-threshold" type="number" min="0" max="1" step="0.01"
              value={config.bank?.style_threshold ?? bankDefault('style_threshold')}
              onChange={(e) => setField('bank', 'style_threshold', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS} />
            <ResetToDefault label="Same-Style Similarity" section="bank" field="style_threshold"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-style-kmeans-k" className="block text-sm font-medium text-content">
              Style Groups (k-means)
            </label>
            <input id="bank-style-kmeans-k" type="number" min="0" step="1"
              value={config.bank_style?.kmeans_k ?? defaultValueAt(configDefaults, 'bank_style', 'kmeans_k')}
              onChange={(e) => setField('bank_style', 'kmeans_k', Math.max(0, parseInt(e.target.value, 10) || 0))}
              title="Zero groups images by similarity."
              className={INPUT_CLASS} />
            <ResetToDefault label="Style Groups (k-means)" section="bank_style" field="kmeans_k"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
          <div>
            <label htmlFor="bank-semantic-dup-threshold" className="block text-sm font-medium text-content">
              Semantic Duplicate Similarity
            </label>
            <input id="bank-semantic-dup-threshold" type="number" min="0" max="1" step="0.01"
              value={config.bank?.semantic_dup_threshold ?? bankDefault('semantic_dup_threshold')}
              onChange={(e) => setField('bank', 'semantic_dup_threshold', parseFloat(e.target.value) || 0)}
              className={INPUT_CLASS} />
            <ResetToDefault label="Semantic Duplicate Similarity" section="bank" field="semantic_dup_threshold"
              config={config} configDefaults={configDefaults} setField={setField} />
          </div>
        </div>
      </Card>
      <Card
        title="Skipped Folders"
        help="Applies at any depth. Skipped images stay visible."
      >
        <div>
          <label htmlFor="bank-excluded-folder-names" className="block text-sm font-medium text-content">
            Folder Names
          </label>
          <input id="bank-excluded-folder-names" type="text"
            key={excludedNames.join(',')}
            defaultValue={excludedNames.join(', ')}
            onBlur={(e) => setField('bank_processing', 'excluded_folder_names', splitFolderNames(e.target.value))}
            className={INPUT_CLASS} />
          <p className="mt-0.5 text-xs text-content-muted">Separate names with commas. Case does not matter.</p>
          <ResetToDefault label="Folder Names" section="bank_processing" field="excluded_folder_names"
            config={config} configDefaults={configDefaults} setField={setField} />
        </div>
      </Card>
      </SettingsGroup>
    </div>
  )
}
