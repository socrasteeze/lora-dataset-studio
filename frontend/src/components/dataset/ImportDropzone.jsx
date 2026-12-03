import { useRef, useState } from 'react';
import { ImageDown } from 'lucide-react';
import { useCapabilities } from '../../context/CapabilitiesContext';
import { btnClass, controlHeight } from '../common/controls';
import { IMPORT_IMAGE_ACCEPT } from './importPolicy.js';

export default function ImportDropzone({ onImport, busy, visionBusy = false, cropOption = false, defaultCrop = false, children }) {
  const { caps } = useCapabilities();
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);
  const importPolicy = caps?.dataset_import;
  // Auto head-crop (square, vision pass). OFF keeps the original file and
  // framing — a bust/body photo stays a bust/body photo (aspect kept, no padding).
  // Head cropping is opt-in. Importing photos should preserve their framing.
  const [crop, setCrop] = useState(defaultCrop);
  const handle = (files) => {
    if (busy) return; // drop events bypass pointer-events-none — guard here too (I2)
    // `policy` rides along so the hook can split the drop by the SERVER's two
    // limits (files and bytes per request) instead of a copy kept here.
    if (files && files.length) onImport(files, { crop: cropOption ? crop && !visionBusy : false, policy: importPolicy });
  };

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); handle(e.dataTransfer.files); }}
      className={`grid min-w-0 grid-cols-2 gap-2 rounded-lg border border-dashed px-2 py-2
        ${cropOption ? 'sm:grid-cols-3' : ''}
        ${over ? 'border-primary bg-primary/10' : 'border-border bg-surface'}`}
    >
      <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}
        className={btnClass()}>
        <ImageDown aria-hidden="true" className="h-4 w-4 shrink-0" />Import Photos
      </button>
      {children}
      {cropOption && (
        <label className={`${controlHeight()} col-span-full flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md border border-border px-2 text-sm text-content-muted sm:col-span-1`}
          title={visionBusy ? 'Unavailable during generation.' : 'Crop to a square headshot. Saves a WebP copy.'}>
          <input type="checkbox" checked={crop} disabled={busy || visionBusy} onChange={(e) => setCrop(e.target.checked)}
            className="h-4 w-4 shrink-0 accent-indigo-500" />
          ✂ Auto Head Crop{visionBusy ? ' (Paused)' : ''}
        </label>
      )}
      <input ref={inputRef} type="file" accept={IMPORT_IMAGE_ACCEPT} multiple className="hidden"
        onChange={(e) => { handle(e.target.files); e.target.value = ''; }} />
    </div>
  );
}
