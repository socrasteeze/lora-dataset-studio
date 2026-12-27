import { HelpBadge } from '@lds/plugin-sdk';
import { referenceBaseMissing } from './videoPerformance.js';

export const REFERENCE_BASES = [
  { id: 'official', label: 'MiniMax H3 Reference · INT8', hint: 'About 21 GB' },
  { id: 'light', label: 'MiniMax H3 Reference · W4A8', hint: 'About 12.5 GB. Uses less memory.' },
  { id: 'eros', label: '10Eros Reference · INT8', hint: 'About 22.5 GB. Identity may change.' },
];
const REF_ACCEL = [
  { id: 'ref4', label: 'LightX2V Reference · 4 steps', steps: 4 },
  { id: 'ref8', label: 'LightX2V Reference · 8 steps', steps: 8 },
  { id: 'vdn', label: 'VDN-H3 hybrid attention · 8 steps', steps: 8,
    hint: 'Requires ComfyUI-VDN-H3. One GPU per video. Sparse is off.' },
];

export default function VideoReferenceOptions({ options, value, onChange, onRefresh, performance }) {
  const bases = options?.bases || REFERENCE_BASES;
  const accels = options?.accelerations || REF_ACCEL;
  const base = bases.find((b) => b.id === value.base);
  const accel = accels.find((a) => a.id === value.accel);
  const remote = options?.remote;
  const select = 'min-h-10 w-full rounded-md border border-border bg-app px-2 py-1 text-xs text-content lg:min-h-0';
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm font-semibold text-content">Reference model <HelpBadge topic="video-studio-reference-model" /></div>
      <label className="flex flex-col gap-1 text-xs text-content-muted">Base
        <select value={value.base} onChange={(e) => onChange({ base: e.target.value, fused: false, ...(e.target.value === 'fused' ? { accel: '', steps: '' } : {}) })} className={select}>
          {bases.map((b) => <option key={b.id} value={b.id}>{b.label}{!remote && b.available === false ? ' · needs Setup' : ''}</option>)}
        </select>
      </label>
      <p className="text-2xs text-content-subtle">{base?.hint || REFERENCE_BASES.find((b) => b.id === value.base)?.hint}</p>
      <label className="flex flex-col gap-1 text-xs text-content-muted">Reference acceleration
        <select disabled={value.base === 'fused'} value={value.accel || ''} onChange={(e) => onChange({ accel: e.target.value, steps: '', ...(e.target.value === 'vdn' ? { h3_attention: 'native', h3_spectrum: false, sparse: '' } : {}) })} className={select}>
          <option value="">Off · dense reference model</option>
          {accels.map((a) => <option key={a.id} value={a.id}>{a.label}{!remote && a.available === false ? ' · needs Setup' : ''}</option>)}
        </select>
      </label>
      <p className="text-2xs text-content-subtle">{accel?.hint || (value.accel ? 'Distilled for references.' : 'Use the undistilled reference base for comparison.')}</p>
      {value.accel === 'vdn' && <p className="text-2xs text-content-subtle">Use the VDN stage from Setup and the <a href="https://github.com/Saganaki22/ComfyUI-VDN-H3" target="_blank" rel="noopener noreferrer" className="underline">ComfyUI-VDN-H3 pack by Saganaki22</a>. Its Turbo adapter replaces LightX acceleration.</p>}
      <label className="flex flex-col gap-1 text-xs text-content-muted">Reference image detail
        <select value={value.imageSize} onChange={(e) => onChange({ imageSize: e.target.value })} className={select}>
          <option value="match">Match output size</option>
          <option value="max">More Detail</option>
        </select>
      </label>
      <p className="text-2xs text-content-subtle">Up to 2048 px on the short edge. Each reference increases memory use.</p>
      {remote && <p className="text-xs text-content-muted">Prepare the rented GPU first.</p>}
      {!remote && (referenceBaseMissing(base, value, performance) || accel?.available === false) && (
        <div role="status" className="rounded-lg border border-amber-400/40 bg-amber-400/10 p-2 text-xs text-amber-200">
          Install missing files or nodes in Video settings, then refresh.
          {!!options?.missing_nodes?.length && <p className="mt-1 break-words">{options.missing_nodes.map((n) => typeof n === 'string' ? n : n.label || n.class_type || n.name).filter(Boolean).join(', ')}</p>}
        </div>
      )}
      {onRefresh && <button type="button" onClick={onRefresh} className="min-h-10 rounded-md border border-border px-2 py-1 text-xs text-content-muted hover:text-content lg:min-h-0">Refresh Availability</button>}
    </div>
  );
}
