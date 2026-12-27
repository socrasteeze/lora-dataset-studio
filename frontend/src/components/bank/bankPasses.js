/* Bank pass options, scope restrictions, saved settings, and run caveats. */
import { PASS_SCOPE_OPTIONS } from './bankPassScope.js';
import { normalizeSemanticEngine, semanticEngineLabel } from './bankSemanticEngine.js';

/* The reason a whole-bank pass refuses a scope. One sentence, said the same way
   everywhere, because it is the same fact three times. */
const PARTITION_REASON = (what) =>
  `${what} is one numbering of the WHOLE bank, recomputed from scratch on every `
  + 'run. A pass handed part of the bank would number that part from 1 and land '
  + 'those ids on top of unrelated groups already saved · so this pass covers '
  + 'everything, always.';

const SEMANTIC_INDEX_REASON = 'The semantic index is one cache for the WHOLE Bank. '
  + 'Search, similarity, diversity and crops/variants must all read the same '
  + 'embedding space, so selections and status scopes do not apply.';

/**
 * The passes, keyed by the id used in `payload.pass_scopes` and in the tests.
 *
 * `scopes: true`  — every option in PASS_SCOPE_OPTIONS is offered.
 * `scopes: string`— none are: the string is the reason, shown next to the one
 *                   immutable THIS RUN line.
 * `selection`     — true, or the reason it is refused.
 * `redo`          — the "run it again on rows that already have a result" line,
 *                   which is where "Rescan all" went: it was never an action of
 *                   its own, it was a SCOPE wearing a button's clothes.
 * `countable`     — false when no honest number exists (see ✂ below).
 */
export const BANK_PASSES = {
  scan: {
    id: 'scan',
    label: 'Scan quality',
    verb: 'Scan',
    endpoint: 'scan',
    what: 'Sharpness, noise, flatness, size, detail and exact duplicates. CPU.',
    scopes: true,
    selection: true,
    redo: {
      key: 'rescan',
      label: 'Rescan Images',
      note: 'Includes previously scanned images.',
    },
    settings: [
      { name: 'Duplicate distance (Filter thresholds ▸ dup_distance)',
        note: 'Affects duplicate grouping only.' },
    ],
    notHere: [
      'Sharpness / noise / flat / small / detail thresholds · those decide which '
        + 'measured images get FLAGGED and how the grid sorts. Change them and the '
        + 'grid re-sorts on save; no rescan is needed.',
    ],
    caveats: [
      'Duplicate grouping still covers the entire Bank.',
    ],
    binCost: 'a rejected image is re-read from disk and re-measured',
  },

  score: {
    id: 'score',
    label: 'Score',
    verb: 'Score',
    endpoint: 'score',
    what: 'Aesthetics, NSFW and style groups with Kaloscope or CLIP.',
    scopes: PARTITION_REASON('The style grouping'),
    selection: PARTITION_REASON('The style grouping'),
    fixedScopeLine: 'Kept + undecided',
    redo: {
      key: 'rescore',
      label: 'Recompute Scores',
      note: 'Rescoring all images in scope costs a full pass. Otherwise, existing scores are reused.',
    },
    settings: [
      { name: 'Style threshold (Filter thresholds ▸ style_threshold)',
        note: 'Controls CLIP style groups when k-means is off.' },
      { name: 'Style groups, k-means (Settings ▸ Captioning ▸ bank_style.kmeans_k)',
        note: 'Above 0, sets the CLIP group count.' },
      { name: 'Bank scoring models folder + Python (Setup ▸ Quality tools)' },
      { name: 'Scoring device (CPU / GPU, resolved from this machine)',
        note: 'GPU scoring unloads ComfyUI and blocks training.' },
    ],
    notHere: [
      'Aesthetic minimum and NSFW maximum · they only decide which scored images '
        + 'get flagged and how the grid sorts. Retunable with no pass at all.',
    ],
    caveats: [],
  },

  semantic_index: {
    id: 'semantic_index',
    label: 'Build semantic index',
    verb: 'Build semantic index',
    endpoint: 'semantic-index',
    what: 'Builds the selected engine cache for search and crops.',
    scopes: SEMANTIC_INDEX_REASON,
    selection: SEMANTIC_INDEX_REASON,
    fixedScopeLine: 'Entire Bank',
    countable: false,
    redo: {
      key: 'rescan',
      explicit: true,
      label: 'Rebuild Index',
      note: 'Preserves the other engine cache and CLIP scores.',
    },
    settings: [
      { name: 'This Bank’s selected semantic engine' },
      { name: 'Managed model + Python (Setup ▸ Quality tools)' },
    ],
    notHere: [
      'Which engine this Bank uses · choose it in Analyze before opening this window.',
      'Score’s aesthetic, NSFW, style and Medium results.',
    ],
    caveats: [
      'A rebuild recomputes this engine’s entire cache.',
    ],
  },

  faces: {
    id: 'faces',
    label: 'Group by person',
    verb: 'Group',
    endpoint: 'faces',
    what: 'No reference photo required.',
    scopes: PARTITION_REASON('A person clustering'),
    selection: PARTITION_REASON('A person clustering'),
    fixedScopeLine: 'Kept + undecided · single-person folders excluded',
    redo: null,
    settings: [
      { name: 'Face threshold (Filter thresholds ▸ face_threshold)',
        note: 'Minimum face confidence' },
      { name: 'Face scoring models folder, Python and device (Setup ▸ Quality tools)' },
    ],
    notHere: [
      'Which folders count as “one person” · that is Single person here, on the '
        + 'subfolder panel, and it takes effect without a pass.',
    ],
    caveats: [],
  },

  angles: {
    id: 'angles',
    label: '⤢ Measure head angles',
    verb: '⤢ Measure',
    endpoint: 'angles',
    what: 'Updates missing head angles only.',
    scopes: true,
    selection: true,
    redo: null,
    settings: [
      { name: 'Face scoring models folder, Python and device (Setup ▸ Quality tools)' },
      { name: 'Time estimate · NOT configurable',
        note: 'Fixed estimate of about two seconds per image.' },
    ],
    notHere: [
      'The ⤢ angle filter buckets (front / three-quarter / profile) read the '
        + 'measured value; they need no re-measure.',
    ],
    caveats: [
      'The default scope includes rejected images.',
    ],
    binCost: 'the face detector runs again on each rejected image',
  },

  watermark: {
    id: 'watermark',
    label: 'Find watermarks',
    verb: 'Scan',
    endpoint: 'watermark',
    what: 'Records zones for cropping or repainting.',
    scopes: true,
    selection: true,
    redo: {
      key: 'rescan',
      label: 'Rescan Images',
      note: 'Includes prior scans. Dismissed flags stay dismissed.',
    },
    settings: [],   // The launch dialog lists settings for the available detector route.
    notHere: [
      'Which watermarked images get rejected, and the crop / repaint levels · '
        + 'those are their own actions on the watermark panel.',
    ],
    caveats: [],
    binCost: 'each rejected image is put through the detector',
  },

  /* 🔤 The OTHER detection feeding the same funnel. Not in BANK_PASS_ORDER for
   * the same reason as the cleaning levels: its button lives on the Watermarks
   * panel, inside the funnel it feeds — a second copy in the pass row would
   * read as an unrelated action. */
  text_scan: {
    id: 'text_scan',
    label: 'Find text',
    verb: 'Scan',
    endpoint: 'text',
    what: 'CPU only. Marks text zones for 🧽 Repaint.',
    scopes: true,
    selection: true,
    redo: {
      key: 'rescan',
      label: 'Rescan Images',
      note: 'Includes prior scans. Dismissed flags stay dismissed.',
    },
    settings: [
      { name: 'Sensitivity (this window · stored as a setting)',
        note: 'Shared with Dataset text detection.' },
    ],
    notHere: [
      'The repaint itself · 🧽 Inpaint on the Watermarks panel erases the '
        + 'zones this pass records.',
    ],
    caveats: [],
    binCost: 'each rejected image is read by the OCR engine',
  },

  /* THE TWO LEVELS THAT PRODUCE A NEW IMAGE.
   *
   * Every other entry here computes a verdict: a wrong scope costs time. These
   * two build a cleaned copy of each image they touch — a real bank offered
   * "✂ Auto-crop (16 052)" and "🧽 Inpaint (16 507)" from a single click each,
   * with no way to say WHICH images. That is why they now open a window too.
   *
   * They are NOT in BANK_PASS_ORDER on purpose: their buttons live on the 🚩
   * Watermarks panel, inside the funnel they belong to. A second copy in the
   * pass row would read as two different actions.
   *
   * THEIR POOL IS NOT A PILE. Both act on flagged images that carry something to
   * act on — a stored box or a mask you drew — so a scope INTERSECTS that set and
   * can never widen it. The numbers on the scope lines come from that same pool,
   * per pile, measured server-side from the clause the run itself filters on.
   */
  watermark_crop: {
    id: 'watermark_crop',
    label: 'Auto-crop watermarks',
    verb: 'Crop',
    endpoint: 'watermark/crop',
    what: 'Crops marked borders on the CPU.',
    scopes: true,
    selection: true,
    redo: null,
    settings: [],
    notHere: [
      'WHERE each mark sits · that is Find watermarks, and this level only '
        + 'routes on the box it stored.',
      'Images whose mask you drew by hand in ▶ Review: a crop cannot express '
        + 'several zones, or a zone on the subject, so those are Inpaint’s.',
    ],
    caveats: [
      'Source files are never written to. ↩ Undo cleaning skips promoted copies and sources changed on disk. Rescan changed files.',
      'Undo is bank-wide. It reverses all cleaning and clears affected scores. Run Score again.',
      'Counts show what the pass checks, not what it will change. Nonborder marks stay flagged.',
    ],
    binCost: 'each rejected image is decoded and re-encoded into the bank’s working copy',
  },

  watermark_inpaint: {
    id: 'watermark_inpaint',
    label: 'Repaint watermarks',
    verb: 'Repaint',
    endpoint: 'watermark/inpaint',
    what: 'LaMa edits marked zones. Klein can change the entire image.',
    scopes: true,
    selection: true,
    redo: null,
    settings: [
      { name: 'Level 3 engine · LaMa or Klein (picked on this panel, for this run)' },
      { name: 'LaMa models folder, Python and device (Setup ▸ Quality tools)' },
      { name: 'Klein weights + ComfyUI (Setup ▸ Generation models), when Klein is picked',
        note: 'Klein selects the model automatically.' },
    ],
    notHere: [
      'WHERE each mark sits · Find watermarks stores the box, and ▶ Review is '
        + 'where you redraw it.',
      'Whether a watermarked image is rejected at all · that is the flag’s own '
        + 'chip in the grid.',
    ],
    caveats: [
      'Source files are never written to. ↩ Undo cleaning skips promoted copies and sources changed on disk. Rescan changed files.',
      'Undo is bank-wide. It reverses all cleaning and clears affected scores. Run Score again.',
      'LaMa skips marks on the subject. Empty masks skip repainting.',
      'Klein may change unmarked details or miss marks. Review before promotion.',
    ],
    binCost: 'each rejected image costs a full repaint, the slowest step of the funnel',
  },

  /* ✨ THE THIRD PASS THAT PRODUCES A NEW IMAGE, and the only one that spends
   * GPU-minutes PER IMAGE. Asked for by nofaceman on Discord, in the same breath
   * as the ✂ crop: the Bank holds the filtering and the curation, so being sent
   * to a Dataset just to upscale — and exported back out to curate the result —
   * is a detour around the screen you are already on.
   *
   * IT IS NOT THE DATASET PASS OF THE SAME NAME, in the one way that matters to
   * the person pressing the button: a dataset improve creates a separate
   * candidate you review next to the original, a BANK improve replaces what the
   * bank shows. A bank IS the review — so ↩ Revert is the "no thanks", exactly
   * like the watermark clean it sits next to.
   *
   * NOT IN BANK_PASS_ORDER, for the same reason as the two cleaning levels: its
   * button lives on the ✂ Edits panel, with the ↩ Revert that takes it back.
   */
  improve: {
    id: 'improve',
    label: 'Upscale & improve',
    verb: 'Improve',
    endpoint: 'improve',
    what: 'Klein can redraw the image. SeedVR2 preserves its appearance.',
    scopes: true,
    selection: true,
    // No "do it again" lane on purpose: an improved image LEAVES the pool, and
    // the way back in is ↩ Revert — one click, and it says what it takes back.
    // A tick box here would be a second, quieter way to spend the same
    // GPU-minutes twice on the same image.
    redo: null,
    settings: [],
  },

  framing: {
    id: 'framing',
    label: 'Classify framing',
    verb: 'Classify',
    endpoint: 'framing',
    what: 'Auto-Crop saves full subjects above the confidence threshold.',
    scopes: true,
    selection: true,
    redo: {
      key: 'rescan',
      label: 'Reclassify Images',
    },
    settings: [
      { name: 'Vision model + local LLM URL (Settings ▸ Local tools)' },
      { name: 'Vision concurrency (Settings ▸ Local tools)' },
      { name: 'The prompt · NOT configurable',
        note: 'Uses the dataset classifier prompt.' },
    ],
    notHere: [
      'The coverage advice and the framing target · they read the stored framing '
        + 'and recompute on the spot.',
    ],
    caveats: [],
    binCost: 'each rejected image costs one vision-model call',
  },

  medium: {
    id: 'medium',
    label: 'Classify medium',
    verb: 'Classify',
    endpoint: 'medium',
    what: 'Uses cached Score embeddings. No GPU required.',
    scopes: true,
    selection: true,
    redo: {
      key: 'rescan',
      label: 'Reclassify Images',
    },
    settings: [
      { name: 'The decision margins · NOT configurable',
        note: 'Fixed at 0.005 for photos and 0.030 otherwise.' },
      { name: 'CLIP text encoder (its phrase cache is written once per install)' },
    ],
    notHere: [
      'The medium chips re-read the stored verdict and its margin, so a borderline '
        + 'call can be reconsidered without running this again.',
    ],
    caveats: [
      'Score also classifies kept and undecided images.',
      'The bin can use only scores saved before rejection.',
    ],
    binFree: true,
  },

  semantic_dedup: {
    id: 'semantic_dedup',
    label: 'Find Crops & Variants',
    verb: 'Find Crops & Variants',
    endpoint: 'semantic-dedup',
    what: 'Uses the existing index. No GPU required.',
    scopes: PARTITION_REASON('The “same shot” grouping'),
    selection: PARTITION_REASON('The “same shot” grouping'),
    fixedScopeLine: 'All images indexed by the selected engine, including rejected. Count unavailable.',
    countable: false,
    redo: null,
    settings: [
      { name: 'The selected engine’s same-shot threshold',
        note: 'CLIP and SigLIP 2 require separate thresholds.' },
    ],
    notHere: [
      'How a group is resolved (keep best / keep first) · that is the Same shot '
        + 'chip’s own action.',
    ],
    caveats: [],
  },

  caption: {
    id: 'caption',
    label: 'Caption',
    verb: 'Caption',
    endpoint: 'caption',
    what: 'Promoted images include captions.',
    scopes: true,
    selection: true,
    // Caption's "redo" is 🔄 Re-caption: a destructive second launch with its own
    // confirmation and its own two figures, so it is NOT a tick box here.
    redo: null,
    settings: [
      { name: 'Captioning engine (Settings ▸ Captioning & quality)',
        note: 'Engine selection overrides this run.' },
      { name: 'Vision model + local LLM URL (Settings ▸ Local tools)',
        note: 'Model selection overrides this run.' },
      { name: 'Vision concurrency (Settings ▸ Local tools)' },
    ],
    notHere: [
      'The search and the tag chips read the captions that exist; they never '
        + 'ask for a pass.',
    ],
    caveats: [],
    binCost: 'each rejected image requires a full captioning call',
  },
};

/** Every pass id, in the order the panel lists its buttons. */
export const BANK_PASS_ORDER = ['scan', 'faces', 'score', 'medium', 'framing',
  'semantic_index', 'semantic_dedup', 'watermark', 'angles', 'caption'];

export function bankPass(passId, { semanticEngine = 'clip' } = {}) {
  const spec = BANK_PASSES[passId] || null;
  if (!spec || (passId !== 'semantic_index' && passId !== 'semantic_dedup')) return spec;
  const engine = normalizeSemanticEngine(semanticEngine);
  const label = semanticEngineLabel(engine);
  if (passId === 'semantic_index') {
    return {
      ...spec,
      label: `Build ${label} semantic index`,
      verb: `Build ${label} semantic index`,
      what: `Builds the ${label} cache for search and crops.`,
      settings: [
        { name: `${label} · this Bank’s selected semantic engine` },
        ...spec.settings.slice(1),
      ],
    };
  }
  return {
    ...spec,
    what: `Same-shot crops from the ${label} semantic index.`,
    fixedScopeLine: `All images indexed by ${label}, including rejected. Count unavailable.`,
    settings: engine === 'siglip2' ? [
      { name: 'SigLIP 2 same-shot threshold '
          + '(bank_semantic.siglip2_semantic_dup_threshold)',
        note: 'Review groups before relying on the SigLIP 2 threshold.' },
    ] : [
      { name: 'CLIP same-shot threshold '
          + '(Filter thresholds ▸ semantic_dup_threshold)',
        note: 'Can change for one run.' },
      { name: 'Style threshold (Filter thresholds ▸ style_threshold)',
        note: 'CLIP skips comparisons across style clusters. Loose thresholds can require all comparisons.' },
    ],
    notHere: engine === 'siglip2'
      ? [...spec.notHere,
        'CLIP style clusters · SigLIP 2 never reuses them to block comparisons.']
      : spec.notHere,
  };
}

/**
 * Is this scope available for this pass, and why not?
 * @returns {{ok: boolean, reason: string}}
 *
 * NEVER returns "absent". An option a pass cannot honour is rendered disabled
 * with this reason next to it — the whole point of the disabled state is that the
 * user can see the capability was considered and read the objection, instead of
 * concluding the feature does not exist.
 */
// `_scopeId` is kept for the call shape (passScopeRows hands every option in):
// today a pass either takes scopes or refuses them all, so the answer does not
// depend on which one is asked about.
function passScopeAvailability(passId, _scopeId) {
  const spec = bankPass(passId);
  if (!spec) return { ok: false, reason: 'Unknown pass.' };
  if (spec.scopes === true) return { ok: true, reason: '' };
  return { ok: false, reason: String(spec.scopes) };
}

/** Can a selection drive this pass, and why not? */
export function passSelectionAvailability(passId) {
  const spec = bankPass(passId);
  if (!spec) return { ok: false, reason: 'Unknown pass.' };
  if (spec.selection === true) return { ok: true, reason: '' };
  return { ok: false, reason: String(spec.selection) };
}

/** The scope lines a dialog draws: every option, each with its availability. */
export function passScopeRows(passId) {
  return PASS_SCOPE_OPTIONS.map((o) => ({
    ...o, ...passScopeAvailability(passId, o.id),
  }));
}

/** Which watermark route will actually run, and the settings IT reads.
 *
 *  The pass picks between two engines at launch, and the settings are not the
 *  same for both — so the window names the one that is going to run rather than
 *  listing both and letting the user guess which half applies. */
export function watermarkSettings(detectorReady) {
  if (detectorReady) {
    return {
      route: 'The dedicated watermark detector (SigLIP2) · installed, so this is '
        + 'the route this run will take. ~0.14 s per image.',
      settings: [
        { name: 'Detector threshold (Settings ▸ Captioning & quality ▸ watermark_detect)' },
        { name: 'Detector models folder, Python and device (Setup ▸ Quality tools)' },
      ],
    };
  }
  return {
    route: 'The vision model (your local LLM) · the detector extra is not installed, so '
      + 'this run falls back to the route that has always worked. ~1.7 s per image.',
    settings: [
      { name: 'Vision model + local LLM URL (Settings ▸ Local tools)' },
      { name: 'Vision concurrency (Settings ▸ Local tools)' },
      { name: 'The prompt · NOT configurable' },
    ],
  };
}
