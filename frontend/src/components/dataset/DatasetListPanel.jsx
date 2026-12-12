import { useEffect, useState } from 'react';
import { familyBadge } from '../../utils/familyBadges';
import { AlertTriangle, Download, Image as ImageIcon, Lightbulb, Palette, PenLine, PersonStanding, Plus, Save, Smile, Tags, Trash2, User, X } from 'lucide-react';
import { datasetThumbUrl } from '../../utils/datasetThumbUrl';
import ShotIllustration from './ShotIllustration';
import FullBackupControls from './FullBackupControls';
import ExternalRecaptionDialog from './ExternalRecaptionDialog.jsx';
import QuickSetDialog from './QuickSetDialog.jsx';
import { DatasetTrainedAction } from './DatasetTrainedControls';
import { Button, Chip, Input, Select, btnClass, btnShape, fieldClass } from '../common/Controls.jsx';
import Pagination from '../common/Pagination.jsx';
import TileSizeControl from '../shared/TileSizeControl';
import { HelpBadge } from '../../help/HelpMode';
import { DEFAULT_TRAIN_TYPE, TRAIN_TYPE_OPTIONS, canCreateDataset } from './newDataset';
import FolderCategoryFields from './FolderCategoryFields.jsx';
import {
  filterDatasetsByTrained, nextTrainedFilter, normalizeTrainedFilter, TRAINED_FILTER_KEY,
} from './datasetTraining.js';
import { categoryForKind } from '../common/folderNaming.js';
import { useUnsavedWork } from '../../hooks/useUnsavedWork';
import { settingsLinkHref } from '../common/settingsLinkHref';
import { requestHelpTip } from '../../help/helpTips';
import { contributions } from '../../plugins/registry.js';
import { PluginPanel } from '../../plugins/PluginSlot.jsx';
import {
  datasetMatches, groupDatasets, kindsPresent,
  LIBRARY_SORTS, normalizeLibrarySort, sortDatasets,
  libraryPageFor, normalizeCollapsedMap, normalizePageSize, normalizeTileSize, paginate,
} from '../../utils/datasetLibrary';

// Fixed gradient palette for the dataset avatars — deterministic per name so a
// dataset keeps its color across sessions (Tailwind needs literal class names).
// Safelight: muted tonal pairs, not saturated two-hue gradients — distinct
// enough to tell datasets apart, quiet enough to never compete with a photo.
const AVATAR_GRADIENTS = [
  'from-[#4A4340] to-[#5C5450]',
  'from-[#3E4650] to-[#4E5763]',
  'from-[#464049] to-[#57505B]',
  'from-[#414A44] to-[#525C55]',
  'from-[#4E453F] to-[#605650]',
  'from-[#4B4244] to-[#5D5254]',
];

function gradientFor(name = '') {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}

/** Empty state keeps one clear creation path and a compact shot contact sheet. */
function EmptyState() {
  const shots = [
    { framing: 'face', label: '' },
    { framing: 'face', label: 'Visage 3/4 gauche' },
    { framing: 'bust', label: '' },
    { framing: 'face', label: 'Profil droite' },
    { framing: 'body', label: '' },
    { framing: 'back', label: '' },
  ];
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-app/30 px-4 py-6 text-center">
        <div className="grid grid-cols-6 gap-1.5" aria-hidden="true">
          {shots.map((s, i) => (
            <ShotIllustration key={i} framing={s.framing} label={s.label}
              className={`w-9 h-9 ${i === 0 ? 'text-indigo-300' : 'text-content-subtle'}`} />
          ))}
        </div>
        <p className="text-content-muted text-sm font-medium">No datasets yet</p>
    </div>
  );
}


// Display preferences — persisted globally (display settings, not dataset
// data; same pattern as datasetGridTileSize / the CloudRuns group folds).
// S = compact tiles, M = the historical photo grid, L = large previews.
const TILE_SIZE_KEY = 'datasetLibraryTileSize';
const SORT_KEY = 'datasetLibrarySort';
const PAGE_SIZE_KEY = 'datasetLibraryPageSize';
const COLLAPSED_KEY = 'datasetLibraryCollapsed_v1';
const PREVIEWS_VISIBLE_KEY = 'datasetLibraryPreviewsVisible';
const TILE_SIZE_TITLES = { S: 'Small tiles', M: 'Medium tiles', L: 'Large tiles' };
// Phone (below sm): 5 / 4 / 3 tiles per row, S and M as compact tiles.
const GRID_COLS = {
  S: 'grid grid-cols-5 gap-1 sm:gap-1.5 sm:grid-cols-3 lg:grid-cols-8',
  M: 'grid grid-cols-4 gap-1.5 sm:gap-2.5 sm:grid-cols-3 lg:grid-cols-7',
  L: 'grid grid-cols-3 gap-2 sm:gap-2.5 sm:grid-cols-2 lg:grid-cols-6',
};

// The filter is transient. A persisted filter can make datasets look lost.
const KIND_LABELS = {
  all: 'All',
  character: 'Character',
  concept: 'Concept',
  style: 'Style',
};
const KIND_ICONS = { character: User, concept: Lightbulb, style: Palette };

/** One-line status of a tile: how big, how far along. Text, not color-only. */
function tileStats(d) {
  const total = d.images_total ?? 0;
  const kept = d.images_kept ?? 0;
  const captioned = d.images_captioned ?? 0;
  if (!total) return 'empty';
  if (!kept) return `${total} img · none kept`;
  if (captioned >= kept) return `${kept} kept · ✓ captioned`;
  if (d.kind === 'style') return `${kept} kept · ${captioned}/${kept} required captions`;
  if (captioned > 0) return `${kept} kept · ${captioned}/${kept} captioned`;
  return `${kept} kept`;
}

/** window.prompt-based rename (same pattern as VariationCatalog's shot-preset
 *  rename) — a quick fix for a name typed carelessly at creation (e.g. a bare
 *  "1"), reachable right from the library tile instead of buried in the
 *  workspace's ⋯ More → Edit settings. */
function promptRename(onRename, d) {
  const name = window.prompt('Rename dataset:', d.name);
  if (name != null && name.trim() && name.trim() !== d.name) onRename(d.id, name.trim());
}

/** Assigned reference, else the first kept (or first) image the list sent. */
function tilePreviewName(d) {
  return d?.ref_filename || d?.preview_filename || '';
}

/** Photo-first tile: the reference face IS the identity — lead with it. */
function DatasetTile({ d, onOpen, onDelete, onRename, onUpdateTrained, onExportZip, onExportBackup, showPreviews, compact = false }) {
  const canExportZip = (d.images_kept ?? 0) > 0;
  const previewName = tilePreviewName(d);
  // compact: S and M on a phone pack 5 / 4 tiles per row, too narrow for
  // anything but the thumbnail and the name. The rest returns from sm up and
  // stays reachable inside the dataset. Literal classes: Tailwind scans text.
  const phoneHidden = compact ? 'hidden sm:block' : '';
  return (
    <div className="library-card group relative overflow-hidden rounded-xl border border-border bg-surface transition-colors hover:border-primary/40">
      <button type="button" onClick={() => onOpen(d.id)}
        aria-label={`Open the dataset ${d.name}`}
        className="block w-full text-left">
        <div className="relative aspect-[3/4] bg-app/60">
          {showPreviews && previewName ? (
            <img
              src={datasetThumbUrl(`/api/dataset/${d.id}/img/${encodeURIComponent(previewName)}`, 384)}
              alt="" loading="lazy" decoding="async" aria-hidden="true"
              className="h-full w-full object-cover" />
          ) : (
            <span className={`grid h-full w-full place-items-center bg-gradient-to-br ${gradientFor(d.name)} text-white text-2xl font-bold`}
              aria-hidden="true">
              {(d.name || '?').charAt(0).toUpperCase()}
            </span>
          )}
          {d.kind === 'concept' && (
            <span className="absolute left-1.5 top-1.5 rounded border border-fuchsia-400/40 bg-black/75 px-1.5 py-px text-2xs font-semibold uppercase text-fuchsia-300 inline-flex items-center gap-1">
              <Lightbulb aria-hidden="true" className="h-2.5 w-2.5" /> <span className={phoneHidden}>Concept</span>
            </span>
          )}
          {d.kind === 'style' && (
            <span className="absolute left-1.5 top-1.5 rounded border border-cyan-400/40 bg-black/75 px-1.5 py-px text-2xs font-semibold uppercase text-cyan-300 inline-flex items-center gap-1">
              <Palette aria-hidden="true" className="h-2.5 w-2.5" /> <span className={phoneHidden}>Style</span>
            </span>
          )}
        </div>
        <div className={`flex flex-col gap-0.5 ${compact ? 'p-1.5 sm:p-2.5' : 'p-2.5'}`}>
          <span className="flex items-center gap-1.5 min-w-0">
            <span className={`truncate font-semibold text-content ${compact ? 'text-2xs sm:text-sm' : 'text-sm'}`}>{d.name}</span>
            {(d.trained_families || []).map((f) => {
              const [lbl, cls] = familyBadge(f);
              return (
                <span key={f} className={`shrink-0 rounded border px-1.5 py-px text-2xs font-semibold uppercase ${cls} ${compact ? 'hidden sm:inline' : ''}`}
                  title={`A ${lbl} LoRA has been trained from this dataset`}>
                  {lbl}
                </span>
              );
            })}
          </span>
          <span className={`truncate text-2xs ${d.kind === 'style' ? 'text-cyan-300' : 'font-mono text-indigo-300'} ${phoneHidden}`}>
            {d.kind === 'style' ? 'always-on · no activation trigger' : (d.trigger_word || 'N/A')}
          </span>
          <span className={`text-2xs text-content-subtle ${phoneHidden}`}>{tileStats(d)}</span>
        </div>
      </button>
      {onUpdateTrained && (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex aspect-[3/4] items-end p-1">
          <DatasetTrainedAction dataset={d} quick
            className={`${btnClass({ size: 'sm' })} pointer-events-auto w-10 !px-1 aria-pressed:bg-primary aria-pressed:text-gray-950 lg:w-7`}
            updateTrained={(changes) => onUpdateTrained(d.id, changes)} />
        </div>
      )}
      <div className={`library-card__actions library-card__actions--bar grid-cols-2 gap-1.5 border-t border-border bg-surface px-2 py-2 lg:gap-1 lg:px-1 ${compact ? 'hidden sm:grid' : 'grid'}`}>
        <button type="button"
          onClick={() => onExportZip?.(d.id)}
          disabled={!canExportZip}
          title={canExportZip
            ? 'Download the kept images and captions as a training-ready ZIP'
            : 'Keep at least one image before exporting a training ZIP'}
          aria-label={`Export training ZIP for ${d.name}`}
          className="rounded-md border border-border bg-app/50 px-2 py-1 text-2xs font-semibold text-content-muted transition-colors hover:border-primary/40 hover:bg-surface-raised hover:text-content disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border disabled:hover:bg-app/50 disabled:hover:text-content-muted inline-flex items-center justify-center gap-1 lg:px-1">
          <Download aria-hidden="true" className="h-3 w-3" /> ZIP
        </button>
        <button type="button"
          onClick={() => onExportBackup?.(d.id)}
          title="Download a portable backup with all images, captions and settings"
          aria-label={`Export portable backup for ${d.name}`}
          className="rounded-md border border-border bg-app/50 px-2 py-1 text-2xs font-semibold text-content-muted transition-colors hover:border-primary/40 hover:bg-surface-raised hover:text-content inline-flex items-center justify-center gap-1 lg:px-1">
          <Save aria-hidden="true" className="h-3 w-3" /> Backup
        </button>
      </div>
      <div className={`library-card__actions absolute right-1.5 top-1.5 gap-1 ${compact ? 'hidden sm:flex' : 'flex'}`}>
        {onRename && (
          <button type="button" onClick={() => promptRename(onRename, d)}
            title="Rename this dataset" aria-label={`Rename the dataset ${d.name}`}
            className="grid h-6 w-6 place-items-center rounded-lg border border-border bg-black/75 text-xs text-content-subtle opacity-70 transition-opacity hover:bg-white/10 hover:text-content hover:opacity-100">
            <PenLine aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        )}
        {onDelete && (
          <button type="button"
            onClick={() => {
              if (window.confirm(`Permanently delete the dataset "${d.name}" and all its images? This cannot be undone.`)) onDelete(d.id);
            }}
            title="Delete this dataset" aria-label={`Delete the dataset ${d.name}`}
            className="grid h-6 w-6 place-items-center rounded-lg border border-red-500/40 bg-black/75 text-xs text-red-300 opacity-70 transition-opacity hover:bg-red-500/25 hover:opacity-100">
            <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

/** The creation form — folded behind "New dataset" (auto-open on an empty
 *  library). Fields unchanged from the historical always-open card. */
function NewDatasetForm({ onCreate, onClose, onQuickSet }) {
  const [media, setMedia] = useState('images');
  const creators = contributions('datasets.create', 'datasets');
  const creator = creators.find((item) => `${item.plugin}:${item.id}` === media);
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState('');
  // Dataset kind: character (identity bound to the trigger) or concept (recurring action/effect
  // bound to the trigger, with raw import, inverse captions and no reference/face tools).
  const [kind, setKind] = useState('character');
  const [folderCategory, setFolderCategory] = useState(null);
  const [destinationReady, setDestinationReady] = useState(false);
  // The target model supplies the default caption format and menu group.
  const [trainType, setTrainType] = useState(DEFAULT_TRAIN_TYPE);
  // Concept only: what the captioner must OMIT from every caption so the concept binds to the
  // trigger, the inverse of a character LoRA. Required for concepts.
  const [conceptDesc, setConceptDesc] = useState('');
  useUnsavedWork(!!(name.trim() || trigger.trim() || conceptDesc.trim() || folderCategory));
  // Character only: face fidelity (default) or face + body. Body mode excludes body markings from
  // captions and targets more body shots.
  const [fidelity, setFidelity] = useState('face');
  const concept = kind === 'concept';
  // Style: the LoRA absorbs a global aesthetic, requiring content-only captions, no activation
  // trigger and no face fidelity.
  const style = kind === 'style';
  // The rule (and the reasoning that used to sit here) moved into
  // newDataset.js the moment ⬆ Promote gained a "🆕 A new dataset" door: two
  // copies of a rule that mirrors the server is two chances to stop mirroring
  // it. Same behaviour, now tested.
  const canCreate = destinationReady && canCreateDataset({ name, trigger, kind, conceptDesc });
  return (
    /* No card of its own: it opens in the page flow under the toolbar, whose
       New dataset / Close button already names and closes it. */
    <section id="new-dataset-form" aria-label="New dataset" className="flex w-full flex-col gap-2">
      <Button className="self-start" onClick={onQuickSet}>Quick Set</Button>
      {creators.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Dataset media">
          {[{ key: 'images', label: 'Images' }, ...creators.map((item) => ({
            key: `${item.plugin}:${item.id}`, label: item.label,
          }))].map((item) => (
            <button key={item.key} type="button" aria-pressed={media === item.key}
              onClick={() => setMedia(item.key)}
              className={`${btnShape()} flex-1 border font-semibold ${media === item.key
                ? 'border-primary/60 bg-primary/15 text-content'
                : 'border-border text-content-muted hover:bg-surface-raised'}`}>
              {item.label}
            </button>
          ))}
        </div>
      )}
      {creator ? (
        <PluginPanel panelKey={`datasets.create:${media}`} importer={creator.panel} onClose={onClose} />
      ) : (<>
      <p className="text-xs text-content-subtle">
        New Datasets follow the installation destination when configured. Existing Datasets keep their location.{' '}
        <a href={settingsLinkHref('storage', 'dataset-images-root')}
          target="_blank" rel="noreferrer"
          className="inline-flex min-h-10 items-center underline lg:min-h-0">
          Dataset Location
        </a>
      </p>
      <FolderCategoryFields name={name} category={folderCategory || categoryForKind(kind)}
        onChange={setFolderCategory} onReady={setDestinationReady} />
      {/*
       * Kind: character (default) or concept. Concept adapts the rest: raw import preserves aspect
       * ratio, captions retain identity, and reference photos and the variation generator are
       * hidden.
       */}
      <div className="flex gap-1.5">
        {[['character', User, 'Character', 'A person/face · identity binds to the trigger'],
          ['concept', Lightbulb, 'Concept', 'A recurring act/effect · the concept binds to the trigger'],
          ['style', Palette, 'Style', 'An always-on aesthetic: load the LoRA and control its influence with the LoRA weight']].map(
          ([val, KindIcon, label, hint]) => (
            <button key={val} type="button" onClick={() => setKind(val)} title={hint}
              className={`${btnShape()} flex-1 border font-semibold ${
                kind === val
                  ? 'border-primary/60 bg-primary/15 text-content'
                  : 'border-border bg-app/40 text-content-muted hover:bg-surface-raised'}`}>
              <KindIcon aria-hidden="true" className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className={`flex flex-col gap-1 text-xs text-content-muted ${style ? 'sm:col-span-2' : ''}`}>
          {concept ? 'Concept name' : style ? 'Style name' : 'Character name'}
          <input id="new-dataset-name" autoCapitalize="characters" value={name}
            onChange={(e) => setName(e.target.value.toUpperCase())}
            placeholder={concept ? 'e.g. cim' : style ? 'e.g. ink-wash' : 'e.g. Emma'}
            className={`${fieldClass()} !text-base`} />
        </label>
        {!style && (
          <label className="flex flex-col gap-1 text-xs text-content-muted">
            Trigger Word
            <input value={trigger} onChange={(e) => setTrigger(e.target.value)}
              placeholder={concept ? 'e.g. cim_act' : 'e.g. zchar_emma'}
              className={`${fieldClass()} !text-base`} />
            {/* Guard-rail: a plain short word ("emma", "girl") collides with the base
                model's existing vocabulary — the identity bleeds into that word
                everywhere. A unique token (prefix/underscore/digits) binds cleanly. */}
            {trigger.trim() && /^[a-z]{1,7}$/i.test(trigger.trim()) && (
              <span className="text-amber-300 text-2xs">
                <AlertTriangle aria-hidden="true" className="mr-0.5 inline h-3 w-3 align-[-1px]" />“{trigger.trim()}” looks like a common word · the base model already has a meaning
                for it.
              </span>
            )}
          </label>
        )}
      </div>
      <label className="flex flex-col gap-1 text-xs text-content-muted">
        Target Model
        <select value={trainType} onChange={(e) => setTrainType(e.target.value)}
          className={fieldClass()}>
          {TRAIN_TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {/*
       * Character fidelity: face only (default) or face + body. Body mode excludes permanent body
       * markings from captions so they bind to the trigger, and targets more bust/body shots.
       */}
      {!concept && !style && (
        <div className="flex flex-col gap-1 text-2xs text-content-muted">
          <span>Fidelity <span className="text-content-subtle normal-case">: what the LoRA must reproduce (changeable later)</span></span>
          <div className="flex gap-1.5">
            {[['face', Smile, 'Face', 'Identity = the face. Body shape may vary with the prompt.'],
              ['body', PersonStanding, 'Face + body', 'Total fidelity: body shape, tattoos and marks bind to the trigger too. Prefers full-frame imports and more bust/body shots.']].map(
              ([val, FidIcon, label, hint]) => (
                <button key={val} type="button" onClick={() => setFidelity(val)} title={hint}
                  className={`${btnShape()} flex-1 border font-semibold ${
                    fidelity === val
                      ? 'border-primary/60 bg-primary/15 text-content'
                      : 'border-border bg-app/40 text-content-muted hover:bg-surface-raised'}`}>
                  <FidIcon aria-hidden="true" className="h-3.5 w-3.5" /> {label}
                </button>
              ))}
          </div>
        </div>
      )}
      {/*
       * Concept description: the recurring action OMITTED from captions. Fills {concept} in
       * caption/refinement/ban-list prompts. Describe the ACTION, not the subject.
       */}
      {concept && (
        <label className="flex flex-col gap-1 text-xs text-content-muted">
          What is the recurring concept? <span className="text-fuchsia-300">(required · it will be omitted from every caption)</span>
          <textarea value={conceptDesc} onChange={(e) => setConceptDesc(e.target.value)} rows={2}
            placeholder="Describe the recurring act/effect itself, not the people · e.g. “a tongue licking an ice-cream cone”"
            className="bg-app/60 border border-border rounded px-2 py-1.5 text-base/5 text-content resize-y" />
        </label>
      )}
      <div className="flex items-center gap-2 flex-wrap">
        <p className="text-content-subtle text-2xs">
          {concept
            ? 'The trigger word is the token you type to summon this concept. Import raw images of it, then caption and train.'
            : style
              ? 'Always-on Style: import varied images, then caption every kept image with content only (subject, action, setting) while leaving the aesthetic unspoken. Combine it with a character LoRA by adjusting each LoRA weight.'
              : 'Use this trigger word in prompts.'}
        </p>
        <button type="button"
          onClick={() => canCreate && onCreate(name.trim(), trigger.trim(), kind, conceptDesc.trim(), trainType,
            (concept || style) ? undefined : fidelity, folderCategory || categoryForKind(kind))}
          disabled={!canCreate}
          className={`ml-auto ${btnClass({ variant: 'primary' })}`}>
          Create
        </button>
      </div>
      </>)}
    </section>
  );
}

/** Shown in place of the empty state while the list has not been loaded. */
function ListStatusNotice({ status, onRetry }) {
  if (status === 'error') {
    return (
      <div role="alert"
        className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-red-500/40 bg-red-500/5 px-4 py-5 text-center">
        <p className="text-sm text-content-muted">Could not load your datasets.</p>
        {onRetry && (
          <button type="button" onClick={onRetry}
            className="min-h-10 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-content hover:bg-surface-raised lg:min-h-0">
            Retry
          </button>
        )}
      </div>
    );
  }
  return (
    <p role="status"
      className="rounded-xl border border-dashed border-border bg-app/30 px-4 py-5 text-center text-sm text-content-muted">
      Loading datasets
    </p>
  );
}

export default function DatasetListPanel({
  datasets, listStatus = 'ready', onRetryList, onOpen, onCreate, onDelete, onRename, onUpdateTrained, onRestore, onExportZip, onExportBackup, backup,
}) {
  // Library-first: the creation form stays folded behind "+ New dataset" so the
  // page opens on the collection — except on an empty library, where creating
  // is the only meaningful action.
  const [creating, setCreating] = useState(false);
  const [recaptioning, setRecaptioning] = useState(false);
  const [quickSet, setQuickSet] = useState(false);
  const [query, setQuery] = useState('');
  const [trainedFilter, setTrainedFilter] = useState(() => {
    try { return normalizeTrainedFilter(localStorage.getItem(TRAINED_FILTER_KEY)); }
    catch { return 'Active'; }
  });
  // Reset the kind filter on every page load.
  const [kindFilter, setKindFilter] = useState('all');
  // Tile size + collapsed sections: persisted display preferences (same lazy
  // init + save effect as datasetGridTileSize / the CloudRuns group folds).
  const [tileSize, setTileSize] = useState(() => {
    try { return normalizeTileSize(localStorage.getItem(TILE_SIZE_KEY)); } catch { return 'M'; }
  });
  useEffect(() => {
    try { localStorage.setItem(TILE_SIZE_KEY, tileSize); } catch { /* ignore — private mode */ }
  }, [tileSize]);
  const [pageSize, setPageSize] = useState(() => {
    try { return normalizePageSize(localStorage.getItem(PAGE_SIZE_KEY)); } catch { return 24; }
  });
  useEffect(() => {
    try { localStorage.setItem(PAGE_SIZE_KEY, String(pageSize)); } catch { /* ignore — private mode */ }
  }, [pageSize]);
  const [sort, setSort] = useState(() => {
    try { return normalizeLibrarySort(localStorage.getItem(SORT_KEY)); } catch { return 'newest'; }
  });
  useEffect(() => {
    try { localStorage.setItem(SORT_KEY, sort); } catch { /* private mode */ }
  }, [sort]);
  const [page, setPage] = useState(1);
  const filters = { query, kindFilter, tileSize, sort };
  const [appliedFilters, setAppliedFilters] = useState(filters);
  const viewPage = libraryPageFor(page, filters, appliedFilters);
  if (Object.keys(filters).some((key) => filters[key] !== appliedFilters[key])) {
    setAppliedFilters(filters);
    if (viewPage !== page) setPage(viewPage);
  }
  // Image requests are intentionally conditional below: when previews are
  // hidden, cards show their local initial fallback without mounting an <img>.
  const [showPreviews, setShowPreviews] = useState(() => {
    try { return localStorage.getItem(PREVIEWS_VISIBLE_KEY) !== '0'; } catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem(PREVIEWS_VISIBLE_KEY, showPreviews ? '1' : '0'); } catch { /* ignore — private mode */ }
  }, [showPreviews]);
  const [collapsed, setCollapsed] = useState(() => {
    try { return normalizeCollapsedMap(localStorage.getItem(COLLAPSED_KEY)); } catch { return {}; }
  });
  useEffect(() => {
    try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed)); } catch { /* ignore — private mode */ }
  }, [collapsed]);
  const toggleSection = (family) => setCollapsed((m) => {
    const next = { ...m };
    if (next[family]) delete next[family];
    else next[family] = 1;
    return next;
  });
  const empty = datasets.length === 0;
  // An empty list that has not been LOADED (still loading, or the load failed)
  // is not an empty library: say so instead of "No datasets yet", and do not
  // push the creation form at someone whose datasets simply have not arrived.
  const pending = empty && listStatus !== 'ready';
  const soleForm = empty && !pending;
  const formOpen = creating || soleForm;
  // One-time tip: once the library is sizeable, point out tile sizing / folding /
  // filtering. Gated at ≥6 so it never fires for a first-time, near-empty library.
  useEffect(() => { if (datasets.length >= 6) requestHelpTip('library-browse'); }, [datasets.length]);
  const kinds = ['all', ...kindsPresent(datasets)];
  const activeKind = kinds.includes(kindFilter) ? kindFilter : 'all';
  const nextKind = kinds[(kinds.indexOf(activeKind) + 1) % kinds.length];
  const KindIcon = KIND_ICONS[activeKind];
  const statusDatasets = filterDatasetsByTrained(datasets, trainedFilter);
  const nextStatus = nextTrainedFilter(trainedFilter);
  const cycleTrainedFilter = () => {
    setTrainedFilter(nextStatus);
    setPage(1);
    try { localStorage.setItem(TRAINED_FILTER_KEY, nextStatus); } catch { /* private mode */ }
  };
  const filtered = statusDatasets.filter((d) => datasetMatches(d, query, activeKind));
  const paged = paginate(sortDatasets(filtered, sort), viewPage, pageSize);
  const groups = groupDatasets(paged.items);
  // While a search/filter is active every section is forced open: a fold that
  // hides matches would read as lost datasets. Folding resumes when cleared.
  const filterActive = Boolean(query.trim()) || activeKind !== 'all' || trainedFilter === 'Trained';
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h1 className="sr-only">Datasets</h1>
        <div className="relative z-30 grid items-center gap-2 xl:grid-cols-[repeat(3,8.5rem)_minmax(0,1fr)_auto_repeat(3,8.5rem)_auto]">
          <div className="grid grid-cols-3 gap-2 xl:contents">
            <Button variant="primary" className="min-w-0 !px-1 !text-xs sm:!px-3 sm:!text-sm"
              onClick={() => {
                if (soleForm) document.getElementById('new-dataset-name')?.focus();
                else setCreating((v) => !v);
              }}
              aria-expanded={soleForm ? undefined : formOpen}
              aria-controls={soleForm ? undefined : 'new-dataset-form'}>
              {!soleForm && creating
                ? <><X aria-hidden="true" className="h-4 w-4" /> Close</>
                : <><Plus aria-hidden="true" className="hidden h-4 w-4 sm:block" /> New Dataset</>}
            </Button>
            <FullBackupControls backup={backup} onRestore={onRestore} />
            <Button onClick={() => setRecaptioning(true)} className="min-w-0 !px-1 !text-xs sm:!px-3 sm:!text-sm">
              <Tags aria-hidden="true" className="hidden h-4 w-4 sm:block" /> Caption Folder
            </Button>
          </div>
          {!empty && (
            <div className="grid grid-cols-2 items-center gap-2 md:grid-cols-[repeat(3,minmax(0,1fr))_auto] xl:contents">
              <Input
                type="search"
                size="md"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
                aria-label="Find a dataset"
                className="min-w-0 w-full md:col-span-2 xl:col-span-1"
              />
              <Select aria-label="Sort datasets" value={sort} onChange={(e) => setSort(e.target.value)}
                className="min-w-0 w-full md:col-span-2 xl:col-span-1">
                {LIBRARY_SORTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </Select>
              <Button size="md" onClick={cycleTrainedFilter} className="min-w-0 w-full !px-1"
                aria-label={`${trainedFilter} ${statusDatasets.length}. Switch to ${nextStatus}`}>
                <span className="truncate whitespace-nowrap">{trainedFilter} {statusDatasets.length}</span>
              </Button>
              <Button className="min-w-0 !px-1" onClick={() => setKindFilter(nextKind)}
                title={`Next: ${KIND_LABELS[nextKind]}`}
                aria-label={`Dataset filter: ${KIND_LABELS[activeKind]}. Switch to ${KIND_LABELS[nextKind]}`}>
                {KindIcon && <KindIcon aria-hidden="true" className="hidden h-3 w-3 lg:block" />}
                {KIND_LABELS[activeKind]}
              </Button>
              <Chip size="md" className="min-w-0 !px-1" pressed={showPreviews}
                onClick={() => setShowPreviews((visible) => !visible)}>
                <ImageIcon aria-hidden="true" className="hidden h-3.5 w-3.5 lg:block" />
                Previews
              </Chip>
              <TileSizeControl size={tileSize} onChange={setTileSize} titles={TILE_SIZE_TITLES} />
            </div>
          )}
        </div>
        <div className="mt-2 flex gap-2 empty:hidden">
          <HelpBadge topic="page-datasets" />
          <HelpBadge topic="library-backup" />
        </div>
      </div>

      {recaptioning && <ExternalRecaptionDialog onClose={() => setRecaptioning(false)} />}
      {quickSet && <QuickSetDialog onClose={() => setQuickSet(false)} onOpen={onOpen} />}

      {formOpen && (
        <NewDatasetForm onCreate={onCreate} onQuickSet={() => setQuickSet(true)}
          onClose={soleForm ? null : () => setCreating(false)} />
      )}

      {pending ? (
        <ListStatusNotice status={listStatus} onRetry={onRetryList} />
      ) : empty ? (
        <EmptyState />
      ) : groups.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-app/30 px-4 py-5 text-center text-sm text-content-muted">
          {statusDatasets.length === 0 ? `No ${trainedFilter.toLowerCase()} datasets.` : query.trim()
            ? <>No dataset matches “{query.trim()}”{activeKind !== 'all' ? ` in ${KIND_LABELS[activeKind]}` : ''}.</>
            : <>No {KIND_LABELS[activeKind]} dataset.</>}
        </p>
      ) : (
        <>
          {groups.map(({ family, label, emoji: GroupIcon, items }) => {
            const open = filterActive || !collapsed[family];
            return (
              <section key={family} className="flex flex-col gap-2">
                <h2>
                  <button type="button"
                    onClick={() => toggleSection(family)}
                    disabled={filterActive}
                    aria-expanded={open}
                    title={filterActive
                      ? 'Sections stay open while a search or filter is active'
                      : (open ? `Collapse the ${label} section` : `Expand the ${label} section`)}
                    className="flex w-full items-center gap-2 font-mono text-2xs font-semibold uppercase tracking-[0.18em] text-content-subtle transition-colors hover:text-content disabled:cursor-default disabled:hover:text-content-subtle">
                    <span aria-hidden="true"
                      className={`text-2xs transition-transform ${open ? 'rotate-90' : ''} ${filterActive ? 'opacity-40' : ''}`}>
                      ▶
                    </span>
                    <GroupIcon aria-hidden="true" className="h-3.5 w-3.5" /> {label}
                    <span className="font-normal normal-case tracking-normal">({items.length})</span>
                  </button>
                </h2>
                {open && (
                  <div className={GRID_COLS[tileSize]}>
                    {items.map((d) => (
                      <DatasetTile key={d.id} d={d} onOpen={onOpen} onDelete={onDelete} onRename={onRename}
                        onUpdateTrained={onUpdateTrained}
                        onExportZip={onExportZip} onExportBackup={onExportBackup}
                        showPreviews={showPreviews} compact={tileSize !== 'L'} />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
          <Pagination
            page={paged.page}
            pages={paged.pages}
            pageSize={paged.pageSize}
            total={paged.total}
            rangeStart={paged.rangeStart}
            rangeEnd={paged.rangeEnd}
            onPage={setPage}
            onPageSize={setPageSize}
            label="Datasets per page"
          />
        </>
      )}
    </div>
  );
}
