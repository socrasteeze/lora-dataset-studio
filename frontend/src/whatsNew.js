// =====================================================================
//  🎁 What's new — in-app changelog feed (source of truth)
// =====================================================================
//
//  WHY THIS FILE EXISTS
//  --------------------
//  The update banner only fires on TAGGED releases. Between releases, features
//  ship silently after an "Update & restart" and users never learn they exist.
//  This file backs the in-app "What's new" panel: a short, benefit-oriented feed
//  of what changed, surfaced in the header with an unseen badge.
//
//  This is a FLOW OF NOVELTIES, not documentation. The Guide/Help registry owns
//  docs — from here, point at it with a plain URL if you want to explain rather
//  than jump. Do NOT grow a second help surface in this file.
//
//  ── HOW TO ADD AN ENTRY (do this at the tail of EVERY shipping wave) ─────────
//  Prepend a new object to the TOP of WHATS_NEW (newest first). Shape:
//
//    {
//      id:    'YYYY-MM-DD-short-slug',  // unique, stable, NEVER reused or edited
//      date:  'YYYY-MM-DD',            // ship date (drives ordering + display)
//      title: 'Benefit-first headline', // short, like a Discord announcement
//      blurb: 'One or two sentences, English, oriented on what the user gets.',
//      to:    '/settings/engines',     // OPTIONAL in-app target for "Try it →"
//    }
//
//  RULES
//  -----
//  • Write like the Discord #announcements posts: benefit-first, plain English,
//    no changelog jargon ("Added --allow-crop flag" → "Clean watermarks without
//    ever cropping the shot").
//  • `id` is a PERMANENT handle. Never change or reuse one: the "seen" marker
//    (localStorage) and the unseen badge are keyed on it. Editing an id would
//    re-flag that entry as unseen for everyone who had already read it. To
//    withdraw an entry, delete it and add its id to WITHDRAWN_ID_ALIASES.
//  • `date` is `YYYY-MM-DD` (zero-padded). Ordering is by date desc, then id
//    desc — so same-day entries stay stable regardless of array position.
//  • `to` is OPTIONAL. Omit it for reliability/plumbing changes with nothing to
//    click. When present it MUST be a valid in-app target (see isValidTarget):
//    a top-level route ('/studio', '/cloud', '/settings/<id>') or a dataset
//    deep-link ('/datasets?section=<id>&panel=<id>'). The section/panel ids are
//    validated against the LIVE navigation registries by whatsNew.test.js, so a
//    stale target fails the test the moment a section is renamed.
//  • `image` is OPTIONAL: a repo-relative path to a screenshot
//    ('docs/screenshots/canvas/board.png'). It is shown in the GITHUB RELEASE
//    body only — the in-app panel does not render it — under the prose, pinned
//    to the released tag so an old release keeps showing what actually shipped.
//    Three rules, and they are not style preferences:
//      1. ONE per release, on the headline change. A wall of screenshots reads
//         as a brochure; one picture reads as evidence.
//      2. NEVER from a real bank or dataset. The maintainer's own images are
//         NSFW and are out of bounds for anything public, cropped or not — use
//         the showcase instance (scripts/seed_showcase.py) whose data is
//         generated.
//      3. COMMIT THE PICTURE BEFORE YOU TAG. The URL is pinned to the tag,
//         so the file has to exist inside it — a screenshot added after the
//         release is a dead link, and a published release cannot be fixed
//         by attaching one. Order: shoot, commit, tag, release. (Measured:
//         v2026.08.22 and v2026.08.18 both carry no docs/screenshots/release/
//         folder at all, so neither could be retrofitted.)
//      4. Prefer a screen that shows the CHANGE, not the app. A settings panel,
//         a toolbar, a queue — those photograph without any dataset image at
//         all, which is why most entries can carry one cheaply.
//      5. WIRE THE `image:` FIELD BEFORE THE TAG, on an entry that is NEW in
//         that tag. The notes select new ids only, so a picture wired onto an
//         already-shipped entry never appears anywhere. This is not
//         hypothetical: v2026.08.23 went out imageless with the mechanism
//         landed AND the PNG committed — nobody had written the one field
//         line. release-notes-contract.test.mjs now fails on an orphan
//         screenshot, so the miss is loud instead of silent.
//  • Keep the list tidy: entries whose release has LONG shipped move to
//    frontend/src/whatsNewArchive.js — their own lazy chunk, loaded by the
//    panel's "Show older updates". NEVER archive an entry that has not been
//    in a tagged release yet: release notes are built from THIS file's id
//    diff, so archiving an unshipped entry silently costs it its notes.
//    `id`/`date` move unchanged (the seen-marker keys on ids); `to:` is
//    dropped on the way (months-old targets go stale, and no `to` keeps the
//    archive import-free). whatsNewArchive.test.js holds the pairing.
// =====================================================================
import { SETTINGS_SECTIONS } from './components/settings/registry.js';
import { WORKSPACE_SECTIONS } from './components/dataset/workspaceSections.js';
import { SETUP_DEEP_LINK_STEPS } from './hooks/useSetupSteps.js';
import { registeredDescriptors, routes as pluginRoutes } from './plugins/registry.js';

// Newest first. Prepend new waves at the top.
export const WHATS_NEW = [
  {
    id: '2027-01-01-toolkit-runs',
    date: '2027-01-01',
    title: 'Review AI Toolkit runs alongside local training',
    blurb: 'Link a run to a bank or dataset, inspect samples and loss, or stop and resume a Toolkit job. External files stay in place.',
    to: '/cloud',
  },
  {
    id: '2027-01-01-profile-library',
    date: '2027-01-01',
    title: 'Browse profiles together and open any item directly',
    blurb: 'Choose All in Banks, Datasets or Training Runs. Studio switches to the owner when needed. New items go to the active profile.',
    to: '/datasets',
  },
  {
    id: '2027-01-01-profile-reconnect',
    date: '2027-01-01',
    title: 'Switch profiles without reloading your tabs',
    blurb: 'Studio stops work, clears queued jobs and reconnects automatically, even when a worker stalls.',
  },
  {
    id: '2026-12-30-dataset-caption-txt-sync',
    date: '2026-12-30',
    title: 'Train from the dataset folder without a separate Write TXT step',
    blurb: 'When you caption, re-caption or edit a kept image, its TXT file updates with the saved trigger and caption. Clearing the caption removes the TXT file.',
  },
  {
    id: '2026-12-27-dataset-mobile-image-controls',
    date: '2026-12-27',
    title: 'Reach dataset image controls in fewer rows',
    blurb: 'Find filters, view settings and tools in three menus. Select images to keep, reject or undecide them from one row, with other actions under More.',
    to: '/datasets?section=images',
  },
  {
    id: '2026-12-27-dataset-klein-workflow',
    date: '2026-12-27',
    title: 'Choose the shared Klein workflow in Curation',
    blurb: 'Dataset and Bank use the same workflow for text and watermark cleanup. Klein progress now shows GPU.',
  },
  {
    id: '2026-12-27-bank-pass-launch',
    date: '2026-12-27',
    title: 'Queue a Bank pass without waiting for the grid',
    blurb: 'Start a pass while another runs. The grid refreshes in the background.',
  },
  {
    id: '2026-12-27-bank-threshold-actions',
    date: '2026-12-27',
    title: 'Adjust Bank thresholds more easily on a phone',
    blurb: 'Re-run and reset share one row. Save and discard share another. Status messages appear below the buttons.',
  },
  {
    id: '2026-12-26-pwa-install-icons',
    date: '2026-12-26',
    title: 'Use the LDS icon on your home screen',
    blurb: 'The web app now serves its install manifest and home screen icons.',
  },
  {
    id: '2026-12-26-kaloscope-setup',
    date: '2026-12-26',
    title: 'Prepare Kaloscope for offline scoring',
    blurb: 'Download or repair Kaloscope in Setup > Quality tools. Score explains why it uses CLIP if Kaloscope fails.',
  },
  {
    id: '2026-12-26-kaloscope-styles',
    date: '2026-12-26',
    title: 'Group bank images by art style',
    blurb: 'Score now uses Kaloscope by default. Open Styles > Browse All to switch engines or regroup cached images. Choose Use Kaloscope to update an existing bank.',
  },
  {
    id: '2026-12-22-custom-clean-size',
    date: '2026-12-22',
    title: 'Reduce processing time for large watermark cleans',
    blurb: 'Bank and Dataset now send custom workflows up to 2 MP by default. Choose Native for full resolution. Output Size controls the saved dimensions.',
  },
  {
    id: '2026-12-22-link-job',
    date: '2026-12-22',
    title: 'Add a finished AI-Toolkit job to dataset history',
    blurb: 'Use Link job in Training to register a run by job name or output folder.',
  },
  {
    id: '2026-12-21-krea-outside-folder',
    date: '2026-12-21',
    title: 'Caption Folder offers Anima and Krea',
    blurb: 'Choose Anima for booru tags or Krea for prose captions with the local Qwen3-VL engine.',
  },
  {
    id: '2026-12-21-bank-rotate-orientation',
    date: '2026-12-21',
    title: 'Bank rotation shows the right way in the grid and Review',
    blurb: 'Rotating an image you cropped or improved in a Bank now turns it. Grid thumbnails no longer keep an old or sideways orientation, and phone photos with a rotation tag show upright.',
  },
  {
    id: '2026-12-21-bank-queue-all-filter',
    date: '2026-12-21',
    title: 'Queue all follows the Banks filter',
    blurb: 'Queue all on the Banks page queues only active banks, or only archived banks when the filter shows Archived. Set the filter to All to queue both.',
  },
  {
    id: '2026-12-21-krea-hair',
    date: '2026-12-21',
    title: 'Get more precise hair descriptions in Krea captions',
    blurb: 'The Krea 2 preset selects local Qwen3-VL and sets Hair to Describe. It asks for specific hair colours and styles.',
  },
  {
    id: '2026-12-16-bank-dup-crop',
    date: '2026-12-16',
    title: 'Keep the full image for another crop',
    blurb: 'Draw a crop in Bank review and select Dup & Crop. Bank saves a full copy beside the source, then crops the current image and marks it as kept.',
  },
  {
    id: '2026-12-14-siglip2-index-fresh-install',
    date: '2026-12-14',
    title: 'The SigLIP 2 index counts on a fresh install',
    blurb: 'A new installation now includes the numpy package that Bank needs to count a SigLIP 2 index and run Pick diverse. An index you already built counts without a rebuild.',
  },
  {
    id: '2026-12-14-compact-notices',
    date: '2026-12-14',
    title: 'Clear notices with a tap or swipe',
    blurb: 'Smaller notices clear automatically. One connection warning replaces duplicate errors.',
  },
  {
    id: '2026-12-14-bank-curate-row',
    date: '2026-12-14',
    title: 'Tap anywhere on the Curate row',
    blurb: 'Curate now spans the full width of the Bank panel.',
  },
  {
    id: '2026-12-14-bank-trim-progress',
    date: '2026-12-14',
    title: 'Track border trimming in Bank',
    blurb: 'See how many images Bank has checked and stop between images.',
  },
  {
    id: '2026-12-12-e-no-previews',
    date: '2026-12-12',
    title: 'Skip training previews',
    blurb: 'Select No previews in Advanced to skip sample images without changing your preview settings.',
    to: '/datasets?section=training',
  },
  {
    id: '2026-12-12-d-checkpoint-choices',
    date: '2026-12-12',
    title: 'Keep up to 30 intermediate checkpoints',
    blurb: 'LoRA presets also support saves every 150 or 350 steps. The default remains four saves.',
    to: '/datasets?section=training',
  },
  {
    id: '2026-12-12-c-trained-cards',
    date: '2026-12-12',
    title: 'Mark a dataset trained from its card',
    blurb: 'Select the graduation cap to move a dataset between Active and Trained. Its run history stays intact.',
    to: '/datasets',
  },
  {
    id: '2026-12-12-b-family-control',
    date: '2026-12-12',
    title: 'Choose the LoRA family in one place',
    blurb: 'The family override stays on one row when you switch datasets.',
    to: '/datasets?section=training',
  },
  {
    id: '2026-12-12-a-dataset-sorts',
    date: '2026-12-12',
    title: 'Find datasets by age, name or image count',
    blurb: 'The library remembers your sort order. Inside a dataset, sort images by file name or show the oldest first.',
    to: '/datasets',
  },
  {
    id: '2026-12-11-view-swap',
    date: '2026-12-11',
    title: 'Swap a head with Klein 9B',
    blurb: 'Use the dataset reference and undo in place, or choose a face in Gallery or Face Swap.',
  },
  {
    id: '2026-12-11-view-studio-compare',
    date: '2026-12-11',
    title: 'Compare an upscale at the same zoom',
    blurb: 'Results shows the improvement beside its source. Open it and select Show source.',
  },
  {
    id: '2026-12-11-krea-adult',
    date: '2026-12-11',
    title: 'Select nine adult shots in Krea 2',
    blurb: 'NSFW mode offers a human preset with a separate DesireX X3 import.',
  },
  {
    id: '2026-12-11-reference-background',
    date: '2026-12-11',
    title: 'Preview a plain reference background',
    blurb: 'Keep the subject or describe what stays. Apply keeps the previous file. Requires Remove Background 1.1.0.',
  },
  {
    id: '2026-12-11-krea-v2',
    date: '2026-12-11',
    title: 'Install Identity Edit v2 once',
    blurb: 'Krea 2 Edit keeps older weights selectable and preserves custom tuning.',
  },
  {
    id: '2026-12-11-triage-retry',
    date: '2026-12-11',
    title: 'Clear low scores or try again',
    blurb: 'Analyze faces in Auto-triage. Delete low scores or retry generated shots and score them again.',
  },
  {
    id: '2026-12-11-regenerate-preset',
    date: '2026-12-11',
    title: 'Retry with the original model',
    blurb: 'Regenerate reuses the base model and LoRA stack recorded on the image.',
  },
  {
    id: '2026-12-11-bank-peer-improve',
    date: '2026-12-11',
    title: 'Upscale Bank images on a peer',
    blurb: 'Choose a device in Edits or Review for Klein or SeedVR2.',
  },
  {
    id: '2026-12-10-edit-in-bank-review', date: '2026-12-10',
    title: 'Edit Images During Bank Review',
    blurb: 'Upscale with SeedVR2 or Klein, or send Klein an edit prompt. Keep reviewing while the job runs.',
    to: '/bank',
  },
  {
    id: '2026-12-09-wrap-up-trained-datasets', date: '2026-12-09',
    title: 'Keep Your Best LoRA Checkpoints',
    blurb: 'Star the checkpoints you want to keep. Mark finished datasets as trained, finalize checkpoints, and move finished work to your archive.',
    to: '/datasets',
  },
  {
    id: '2026-12-09-uppercase-new-datasets', date: '2026-12-09',
    title: 'Consistent Dataset Names',
    blurb: 'New image dataset names use uppercase in Datasets, Bank promotion, and Quick Set.',
    to: '/datasets',
  },
  {
    id: '2026-12-09-sort-promote-targets', date: '2026-12-09',
    title: 'Find Promotion Targets Faster',
    blurb: 'Both Bank promotion lists sort datasets alphabetically, with numbers in order.',
    to: '/bank',
  },
  {
    id: '2026-12-09-tidy-active-bank-list', date: '2026-12-09',
    title: 'Keep Finished Banks off the Active List',
    blurb: 'Archive a bank to hide it from the Active list and keep its files in place. Tap the list filter to see Archived or All banks.',
    to: '/bank',
  },
  {
    id: '2026-12-09-prefill-promote-trigger', date: '2026-12-09',
    title: 'Prefilled Trigger Word',
    blurb: 'New character datasets start with zchar in the Trigger Word field. Edit it before promoting if needed.',
    to: '/bank',
  },
  {
    id: '2026-12-09-describe-krea-hair', date: '2026-12-09',
    title: 'Describe Krea Hair',
    blurb: 'Krea character datasets without a saved appearance policy now describe visible hair.',
    to: '/datasets',
  },
  {
    id: '2026-12-09-compact-dataset-actions', date: '2026-12-09',
    title: 'Compact Tile Actions',
    blurb: 'Small touch tiles give Expand more room and keep image actions in one row.',
    to: '/datasets',
  },
  {
    id: '2026-12-09-capitalize-dataset-names', date: '2026-12-09',
    title: 'Capitalize Dataset Names',
    blurb: 'The iOS keyboard starts each word with a capital when you enter a new dataset name.',
    to: '/datasets',
  },
  {
    id: '2026-12-08-caption-with-qwen3-vl', date: '2026-12-08',
    title: 'Caption With Cached Qwen3-VL',
    blurb: 'Auto uses Qwen3-VL first when its weights are cached. You can also select Qwen3-VL for the whole pass.',
    to: '/settings/captioning?focus=captioning-backend',
  },
  {
    id: '2026-12-07-set-klein-enhancement-path', date: '2026-12-07',
    title: 'Choose the Klein enhancement LoRA',
    blurb: 'Pick the enhancement file in Settings. Upscale & Improve now flags missing files before it queues and links to each path.',
    to: '/settings/engines?focus=klein-model-enhancement_lora',
  },
  {
    id: '2026-12-07-review-toast-clearance', date: '2026-12-07',
    title: 'Close Review While Notices Show',
    blurb: 'Notifications leave the Bank Review and Dataset Cull close buttons clear.',
  },
  {
    id: '2026-12-07-crop-ratio-flip', date: '2026-12-07',
    title: 'Fit Crop Controls on One Row',
    blurb: 'Bank Review and Dataset Cull share a compact crop row on wide screens. Flip switches the selected ratio between portrait and landscape.',
  },
  {
    id: '2026-12-07-bank-thumbnail-fit', date: '2026-12-07',
    title: 'Fill Bank thumbnails with Crop',
    blurb: 'Tap the active Shape chip to switch between a full-image Fit and a center Crop. Bank remembers the mode when you change shapes or open another Bank.',
  },
  {
    id: '2026-12-06-multi-select-bank-filters', date: '2026-12-06',
    title: 'Combine Bank Filters',
    blurb: 'Match several statuses, quality flags or resolution tiers in one view. Combine rows to narrow the results.',
    to: '/bank',
  },
  {
    id: '2026-12-06-move-dataset-folder', date: '2026-12-06',
    title: 'Move a Dataset Folder',
    blurb: 'Preview a move to another folder or drive from Edit Settings. You can also rename the folder to match the saved dataset name.',
    to: '/datasets',
  },
  {
    id: '2026-12-04-compact-bank-progress', date: '2026-12-04',
    title: 'Read Bank Progress at a Glance',
    blurb: 'Launch all shows the current step and image count together. Press Stop to see what the pass is finishing.',
    to: '/bank',
  },
  {
    id: '2026-12-04-compact-bank-filters', date: '2026-12-04',
    title: 'Scan Bank Filters at a Glance',
    blurb: 'Bank filters use even rows and hide empty choices while keeping your selected filters visible. Choose Small, Medium or Large tiles on desktop and in the mobile drawer.',
  },
  {
    id: '2026-12-03-z-toggle-krea-appearance', date: '2026-12-03',
    title: 'Choose Appearance Details for Krea',
    blurb: 'Krea character captions follow your choices for hairstyle, makeup and nails, facial hair, and glasses.',
  },
  {
    id: '2026-12-03-z-stay-in-dataset-review', date: '2026-12-03',
    title: 'Crop While Culling',
    blurb: 'Drag a crop box or press C in Dataset Review. Use Crop to stay on the image or Keep to save the crop and advance.',
  },
  {
    id: '2026-12-03-z-stable-bank-create-form',
    date: '2026-12-03',
    title: 'Create Bank Keeps Controls Aligned',
    blurb: 'Field errors stay above the inputs. After a single or batch create, the form resets for the next bank.',
  },
  {
    id: '2026-12-03-z-image-sources-datasets',
    date: '2026-12-03',
    title: 'Find Image Sources in Add Images',
    blurb: 'Open Image Sources from Datasets. Scan fields share the desktop width and stack on narrow screens.',
    to: '/datasets?section=add',
  },
  {
    id: '2026-12-03-tighter-dataset-layout',
    date: '2026-12-03',
    title: 'More Room on the Dataset Page',
    blurb: 'Next Step fits on one desktop row. Caption controls align, phone buttons stack in rows, and extra help text is gone.',
  },
  {
    id: '2026-12-03-shared-training-triggers',
    date: '2026-12-03',
    title: 'Share a Trigger Word Across Datasets',
    blurb: 'Train datasets that share a trigger word on the same base model. Each dataset keeps its own training files and LoRAs.',
    to: '/datasets',
  },
  {
    id: '2026-12-01-dataset-caption-format',
    date: '2026-12-01',
    title: 'Captions follow the training family',
    blurb: 'Krea 2 gets one-sentence captions that keep hairstyle and glasses state. In Captions > Options, choose Auto or save a format for the dataset.',
    to: '/datasets?section=captions&panel=generate',
  },
  {
    id: '2026-11-29-source-results-view',
    date: '2026-11-29',
    title: 'Read Image Sources on your phone',
    blurb: 'Job details and folder import fields stack on narrow screens. Result cards show thumbnails at their original proportions.',
    to: '/datasets?section=add',
  },
  {
    id: '2026-11-29-source-results-recovery',
    date: '2026-11-29',
    title: 'Open previews from saved Civitai scans',
    blurb: 'Load missing thumbnails from the result cards. Stopping a scan keeps its results and reports that the scan stopped.',
    to: '/datasets?section=add',
  },
  {
    id: '2026-11-29-source-results-delete',
    date: '2026-11-29',
    title: 'Remove source jobs you no longer need',
    blurb: 'Delete a stopped or finished job to clear its results and move staged files to Trash. Imported images stay in place.',
    to: '/datasets?section=add',
  },
  {
    id: '2026-11-29-source-panel-layout', date: '2026-11-29',
    title: 'Larger Source Previews',
    blurb: 'Results fill the panel width. Civitai thumbnails appear during the scan when available.',
    to: '/datasets?section=add',
  },
  {
    id: '2026-11-29-source-bank-folder', date: '2026-11-29',
    title: 'A Bank for Each Scan',
    blurb: 'Choose New Bank to create and link a Bank when you scan. Use Save Folder to pick where its files go.',
  },
  {
    id: '2026-11-29-civitai-image-search', date: '2026-11-29',
    title: 'Queue Civitai Images',
    blurb: 'Import Civitai images with generation details from Image Sources.',
    to: '/datasets?section=add',
  },
  {
    id: '2026-11-29-bank-review-crop-rotate', date: '2026-11-29',
    title: 'Crop Directly in Bank Review',
    blurb: 'Draw a crop on the image and save it with Crop or Keep. Saved turns show right away.',
    to: '/bank',
  },
  {
    id: '2026-11-27-zzz-dataset-phone-layout', date: '2026-11-27',
    title: 'Easier Dataset Controls on Phones',
    blurb: 'Tabs scroll in one row. Buttons line up, and shorter labels leave more room.',
    to: '/datasets',
  },
  {
    id: '2026-11-27-zz-ios-field-zoom', date: '2026-11-27',
    title: 'Steady iPhone Forms',
    blurb: 'Text fields stay at 16 px on touch and small screens to prevent focus zoom. The app checks for a newer build when you return.',
  },
  {
    id: '2026-11-27-zz-bank-multi-person', date: '2026-11-27',
    title: 'Control how many group shots make the cut',
    blurb: 'Balanced and Diverse picks can exclude, cap, or allow images with multiple detected faces. The report counts images without a face count.',
    to: '/bank',
  },
  {
    id: '2026-11-27-zy-bank-auto-curate', date: '2026-11-27',
    title: 'Review a Bank shortlist after one click',
    blurb: 'Auto-Curate runs available local passes, uses saved results, and brings picks and proposed rejects into the Bank for review.',
    to: '/bank',
  },
  {
    id: '2026-11-27-review-crop-controls', date: '2026-11-27',
    title: 'Even review and crop controls on phones',
    blurb: 'Short labels stay on one line. Bank Review keeps edit history on its own row after a crop.',
  },
  {
    id: '2026-11-27-faster-crop-editor', date: '2026-11-27',
    title: 'Smoother crop controls on phones',
    blurb: 'Bank and Dataset crop editors load smaller previews and redraw the box as you drag. Saved crops use the full-resolution image.',
  },
  {
    id: '2026-11-25-zz-late-comfyui-renders', date: '2026-11-25',
    title: 'A render that finishes late is no longer lost',
    blurb: 'When ComfyUI finishes an image or a clip after the waiting time, its result now joins its place by itself, even with the Studio page closed. If ComfyUI reports an error instead, you see which node failed.',
    to: '/studio',
  },
  {
    id: '2026-11-24-zzzz-datasets-studio-plugins-fixes', date: '2026-11-24',
    title: 'Fixes for the Studio and plugin engines',
    blurb: 'When a model folder moved while ComfyUI was running, the Studio now asks you to restart ComfyUI instead of updating it. A plugin engine with a damaged package is repaired with one verified retry.',
    to: '/studio',
  },
  {
    id: '2026-11-24-video-sparse-attention-current-pack', date: '2026-11-24',
    title: 'Sparse attention works with current H3-Optimizations releases',
    blurb: 'From version 0.2.31, H3-Optimizations renamed the backend LDS asks for and added required settings, so '
      + 'ComfyUI refused every Video and Live render with sparse attention on. LDS now reads what your installed '
      + 'release offers and fills those settings with the values that keep the clip LDS was tuned for: Early KV held, '
      + 'the stock token order and one shared budget. Older releases get exactly the same graph as before.',
  },
  {
    id: '2026-11-24-video-h3-nodes-and-sageattention', date: '2026-11-24',
    title: 'Video and Live: two Install buttons work',
    blurb: 'The MiniMax H3 block attention switch and the reference LoRA loader, two ComfyUI nodes LDS writes '
      + 'itself, now come with LDS: their Install buttons used to fail.',
  },
  {
    id: '2026-11-24-profile-switch-always',
    date: '2026-11-24',
    title: 'Profile Switches Stop Running Work',
    blurb: 'Choose a profile to stop running work and open that profile without a confirmation prompt.',
  },
  {
    id: '2026-11-24-krea-comfyui-too-old-named', date: '2026-11-24',
    title: 'Krea 2 Edit says when ComfyUI is too old for it',
    blurb: 'A ComfyUI older than Krea 2 support lacks the "krea2" text encoder type. Setup and the engine picker '
      + 'used to show Krea 2 Edit as ready there, and the first edit was refused. They now say to update ComfyUI '
      + 'before you launch anything.',
  },
  {
    id: '2026-11-23-iphone-status-bar',
    date: '2026-11-23',
    title: 'Solid iPhone Status Bar',
    blurb: 'The header fills the area behind the iPhone status bar with a solid color.',
  },
  {
    id: '2026-11-23-bank-grid-sorts',
    date: '2026-11-23',
    title: 'Find bank images by date, name or folder',
    blurb: 'Sort a bank\'s images by newest or oldest added, file name, or full folder path. These orders work before any scan or scoring pass.',
    to: '/bank',
  },
  {
    id: '2026-11-23-studio-zimage-model-downloads', date: '2026-11-23',
    title: 'Z-Image test models download in one click',
    blurb: 'When the Test Studio is missing a Z-Image file, it now offers a Download button with the size and progress of the official file: the Z-Image Turbo model, its Qwen3 4B text encoder or its VAE. Settings offers the same downloads. LDS checks each file against its published size and fingerprint, puts it where the Studio finds it, and reuses a file you already have.',
    to: '/settings/engines',
  },
  {
    id: '2026-11-22-watermark-scope-budget',
    date: '2026-11-22',
    title: 'Scan Every Selection',
    blurb: 'Bank passes include every selected image, even above 500. Watermark detection uses your image budget and reports unreadable images without hiding them from a retry.',
  },
  {
    id: '2026-11-20-klein-workflow-picker',
    date: '2026-11-20',
    title: 'Choose a Klein workflow in Watermarks',
    blurb: 'Pick a ComfyUI API export or use Built-in. Klein also detects weights in shared model folders.',
    to: '/bank',
  },
  {
    id: '2026-11-20-compact-controls',
    date: '2026-11-20',
    title: 'Find controls faster',
    blurb: 'Pass windows are wider on desktop. Shorter labels and even button rows make choices easier to scan.',
  },
  {
    id: '2026-11-20-bank-widen-ancestor',
    date: '2026-11-20',
    title: 'Widen a bank without losing your analysis',
    blurb: 'Choose a parent folder in Move Folder and keep your scores, captions and decisions. Check for extra images and overlapping banks before you apply.',
    to: '/bank',
  },
  {
    id: '2026-11-20-bank-clean-selected',
    date: '2026-11-20',
    title: 'Repaint Selected Bank Images',
    blurb: 'Use Clean selected with Klein before a scan, or use LaMa on marked images. The shorter Watermarks panel keeps the action counts and engine controls together.',
    to: '/bank',
  },
  {
    id: '2026-11-19-custom-klein-clean',
    date: '2026-11-19',
    title: 'Clean with your own Klein workflow',
    blurb: 'Use a ComfyUI API workflow to clean watermarks and text in Bank and Dataset. Each successful clean replaces the image in place and keeps the original for undo.',
    to: '/settings/captioning',
  },
  {
    id: '2026-11-18-datasets-portrait-previews', date: '2026-11-18',
    title: 'Portrait Dataset Previews',
    blurb: 'Dataset previews fill a 3:4 frame. On desktop, Small shows eight per row, Medium seven, and Large six.',
    to: '/datasets',
  },
  {
    id: '2026-11-18-datasets-toolbar-width', date: '2026-11-18',
    title: 'Compact Dataset Controls',
    blurb: 'The Datasets toolbar fits on one desktop row. Tap the filter or tile size to cycle through its options.',
    to: '/datasets',
  },
  {
    id: '2026-11-18-bank-toolbar-layout', date: '2026-11-18',
    title: 'Aligned Bank Controls',
    blurb: 'The Bank list controls line up with the creation form on desktop. On phones, Browse, Subfolders, Read-Only, and Create Bank use two equal columns.',
    to: '/bank',
  },
  {
    id: '2026-11-18-bank-cards-first', date: '2026-11-18',
    title: 'Bank Cards Load First',
    blurb: 'Open a Bank from the list while image totals, pass coverage, and folder status load separately.',
    to: '/bank',
  },
  {
    id: '2026-11-18-bank-navigation', date: '2026-11-18',
    title: 'Images Load First',
    blurb: 'When you open a Bank, the first page of images gets priority over the statistics. The Bank list also loads all card previews together.',
    to: '/bank',
  },
  {
    id: '2026-11-18-import-bank-caption-files', date: '2026-11-18',
    title: 'Bank captions you already wrote in .txt files stay yours',
    blurb: 'Import captions, in the Bank passes panel, copies a same-name .txt file into an empty bank caption and treats it as one you wrote. A later Caption or Re-caption leaves it alone. A caption already in the bank is not replaced, and the .txt file itself is never changed.',
    to: '/bank',
  },
  {
    id: '2026-11-15-zzz-studio-runs-the-lora-you-pick', date: '2026-11-15',
    title: 'The Studio runs the LoRA you pick',
    blurb: 'LDS no longer refuses a LoRA because of the model family it reads in the file. Krea 2 LoRAs saved in the kohya naming were turned away as "SDXL" although ComfyUI loads them; they are now recognized, and no LoRA is refused on that reading, in a test or at import. A file that reads as another family keeps a warning badge, nothing more.',
    to: '/studio',
  },
  {
    id: '2026-11-12-pillow-13-python-3-11', date: '2026-11-12',
    title: 'Image decoding security update, on Python 3.11 or newer',
    blurb: 'LDS now runs Pillow 13 and filelock 4.2, which fix the security advisories filed against image decoding and file locking. Both need Python 3.11 or newer. If your .venv is still on Python 3.10, start.bat rebuilds it on Python 3.11 or 3.12 and keeps datasets, settings and the Image Bank; optional ML extras installed in the old environment are installed again from Setup. Installed plugins keep working.',
  },
  {
    id: '2026-11-12-peer-run-card-back', date: '2026-11-12',
    title: 'A run on another machine shows in the Training panel again',
    blurb: 'A LoRA training on another machine has its row back under the Train button: where it runs, its Stop, and the reason if it failed. Train unlocks again when that run ends, and a run for one dataset no longer locks the others.',
    to: '/datasets?section=training&panel=launch',
  },
  {
    id: '2026-11-12-busy-click-retried', date: '2026-11-12',
    title: 'A Bank click during a background pass is retried for you',
    blurb: 'In the Bank, when a pass or the queue is saving at the moment you click, the app now repeats your request up to twice by itself. It asks you to try again only if the database is still busy after that.',
  },
  {
    id: '2026-11-09-quicker-framing-pass', date: '2026-11-09',
    title: 'A quicker Bank Framing pass',
    blurb: 'The Framing pass now shows the local vision model a 1024 px picture instead of 1536 px, which took about a third less time per image on qwen3-vl 8B. Captions, Auto-Crop and compute peers keep the full size.',
    to: '/bank',
  },
  {
    id: '2026-11-09-match-all-tags', date: '2026-11-09',
    title: 'Find Bank images that have every tag you tick',
    blurb: 'Switch the new Any / All choice beside the Bank Tags heading to All and the grid shows only images with every ticked tag, across the category menus and Other Tags. Any still works as before. All checks up to 64 tags.',
    to: '/bank',
  },
  {
    id: '2026-11-09-bank-tighter-passes', date: '2026-11-09',
    title: 'A tighter Bank header and Passes panel',
    blurb: 'On a wide screen the counters sit in the action row, and the Passes panel balances its two columns, so the overview no longer leaves half the panel empty.',
    to: '/bank',
  },
  {
    id: '2026-11-09-bank-rail-stays', date: '2026-11-09',
    title: 'The Bank filters stay put on a desktop',
    blurb: 'Opening Compare or Collections no longer hides the filter rail. If yours had vanished, it is back the next time you open a bank.',
    to: '/bank',
  },
  {
    id: '2026-11-09-bank-one-row-controls', date: '2026-11-09',
    title: 'Bank selection controls share one row',
    blurb: 'Compare and Collections now sit beside Review, Select All and Auto-Reject on a wide screen, so your first images start one row higher.',
    to: '/bank',
  },
  {
    id: '2026-11-09-start-bat-python-shim',
    date: '2026-11-09',
    title: 'start.bat starts when python is a version-manager shim',
    blurb: 'With pyenv-win, or another tool whose python command is a .bat or .cmd file, start.bat could stop right after '
      + 'its Python check: back to the prompt, no message, no app. It now carries on. And when a step does fail, start.bat '
      + 'says which one and waits for a key, so a double-clicked window no longer closes before you can read why.',
  },
  {
    id: '2026-11-08-zz-plugin-engine-reuse',
    date: '2026-11-08',
    title: 'Plugin updates keep compatible Python engines',
    blurb: 'Updating a plugin no longer asks you to reinstall its CPU engine when its dependencies have not changed. '
      + 'Compatible engines installed by earlier versions are reused automatically; different dependencies keep separate environments.',
    to: '/plugins',
  },
  {
    id: '2026-11-08-z-diagnostic-report-firefox',
    date: '2026-11-08',
    title: 'The diagnostic report copies in Firefox',
    blurb: 'In Firefox, 📋 Copy diagnostic report could fail with "Clipboard write was blocked due to lack of user activation" '
      + 'when the report took more than a few seconds to build. The copy now starts with your click and finishes once the '
      + 'report is ready. If a browser still refuses, the report appears under the button so you can copy it by hand.',
    to: '/settings/maintenance',
  },
  {
    id: '2026-11-08-y-start-bat-powershell-7',
    date: '2026-11-08',
    title: 'start.bat works from a PowerShell 7 prompt',
    blurb: 'Launched from PowerShell 7, start.bat could not fetch its own Python ("Get-FileHash is not recognized") and warned '
      + 'that the ML extras would not install. The download now works from any prompt, and a Python 3.10-3.12 already on '
      + 'your PATH is used as is, even without the py launcher.',
  },
  {
    id: '2026-11-08-zz-bank-queue-status', date: '2026-11-08',
    title: 'Bank Queue progress stays on one line',
    blurb: 'A running bank now uses the empty space in its row, so its step, count and time left no longer wrap into a cramped block.',
    to: '/bank',
  },
  {
    id: '2026-11-08-z-bank-form-errors', date: '2026-11-08',
    title: 'The Bank form keeps its shape when a field is missing',
    blurb: 'A missing name or folder now shows under its own field. Browse, Subfolders and Create Bank stay together on one row.',
    to: '/bank',
  },
  {
    id: '2026-11-08-one-click-profiles', date: '2026-11-08',
    title: 'Switch profiles in one click',
    blurb: 'Pick a profile and Studio restarts faster and comes back on the same screen. Buttons that wait on setup checks appear sooner, and large banks open faster after a restart.',
  },
  {
    id: '2026-11-07-zzzzz-krea-negative-prompt',
    date: '2026-11-07',
    title: 'A negative prompt for Krea test runs above CFG 1',
    blurb: 'The Test Studio offered no negative prompt for Krea, even on a Raw base that samples at CFG 4, where it changes the image. '
      + 'The Negative section now appears as soon as a Krea run uses a CFG above 1. At CFG 1 the sampler ignores it.',
  },
  {
    id: '2026-11-07-zzzz-bank-heic-avif',
    date: '2026-11-07',
    title: 'Your Bank shows HEIC and AVIF photos too',
    blurb: 'A Bank over a folder of iPhone photos or AVIF images used to skip them. They are now inventoried, shown, '
      + 'scored, face-sorted and promoted like any other image, through a lossless PNG copy the app keeps in its own '
      + 'data folder. Your files are never touched.',
  },
  {
    id: '2026-11-07-zzz-heic-photo-import',
    date: '2026-11-07',
    title: 'iPhone photos (HEIC) and AVIF images import into your datasets',
    blurb: 'HEIC/HEIF photos and AVIF images were refused at import. They now import from the dropzone, a ZIP or a folder, '
      + 'with or without auto head-crop, and work as a reference too. The trainers cannot read them, so the default '
      + 'original-file mode keeps each one as a lossless PNG.',
  },
  {
    id: '2026-11-07-zzy-queued-training-failure-shown',
    date: '2026-11-07',
    title: 'A queued training that cannot start says why',
    blurb: 'When a training waiting in the queue failed to start when its turn came, it left the queue without a word. '
      + 'The Training panel now names it and gives the reason.',
  },
  {
    id: '2026-11-07-zzx-queued-training-keeps-its-place',
    date: '2026-11-07',
    title: 'A queued training waits for the GPU instead of vanishing',
    blurb: 'A training in the queue could disappear when its turn came while ComfyUI was generating or a vision pass held '
      + 'the GPU. It now keeps its place, the queue says what it is waiting for, and it starts on its own once the GPU is free.',
  },
  {
    id: '2026-11-07-zz-stopped-local-run-checkpoints',
    date: '2026-11-07',
    title: 'A stopped local training keeps its checkpoints in Runs',
    blurb: 'Stopping a local training showed it as a crash, with an error and ↻ Retry, and the Runs page offered no ◉ Graph '
      + 'for a local run on its own. A Stop now reads as a stop, and every local run opens its ◉ Graph with the checkpoints it saved.',
    to: '/cloud',
  },
  {
    id: '2026-11-07-z-local-token-settings-card',
    date: '2026-11-07',
    title: 'Local token protection shows up in Settings',
    blurb: 'With LDS_REQUIRE_LOCAL_TOKEN=1, Server & access now shows your access token, puts it in the phone links and the QR code, '
      + 'and keeps the switch locked on. A new token works as soon as you save.',
    to: '/settings/server',
  },
  {
    id: '2026-11-07-z-regenerate-keeps-its-source',
    date: '2026-11-07',
    title: 'Regenerate no longer remakes a camera view from the wrong picture',
    blurb: 'A camera view is made from one picture of your dataset, but 🔄 and the retry offered when rejecting it restarted from '
      + 'the dataset reference and made an unrelated image. Those tiles no longer offer it: generate the view again from its picture.',
  },
  {
    id: '2026-10-19-zz-studio-trigger-as-trained', date: '2026-10-19',
    title: 'Test Studio sends the trigger your LoRA learned',
    blurb: 'A trigger typed with spaces, like "Double pen", trains as "Double_pen", and the Studio used to send the typed words, which the LoRA never learned. It now sends the trigger recorded in each LoRA file, in every model family, and respells the typed one in your prompt.',
    to: '/studio',
  },
  {
    id: '2026-11-07-z-plugin-repair-damaged-files',
    date: '2026-11-07',
    title: 'Repairing a plugin environment replaces damaged files',
    blurb: 'Repair could report a verified environment that still could not import its packages, because pip keeps an installed '
      + 'version even when its files are gone. It now compares each package with what was installed, reinstalls only the damaged ones, '
      + 'and keeps the environment unready if files are still missing.',
  },
  {
    id: '2026-11-07-z-moss-size-ceiling',
    date: '2026-11-07',
    title: 'MOSS-Image stays within the size it supports',
    blurb: 'MOSS-Image is documented up to 4 MP (2048×2048), but Max with a high multiplier could ask for almost 6 MP. '
      + 'Larger sizes now scale down to that limit with the same proportions, and the size picker shows what will be rendered.',
    to: '/studio',
  },
  {
    id: '2026-11-07-setup-opens-on-tools',
    date: '2026-11-07',
    title: 'Setup opens on your tools',
    blurb: 'Setup now opens on the overview of your tools: what is ready, what is missing, and Downloads & Repair. '
      + 'Guided Setup by goal is one click away.',
    to: '/setup',
  },
  {
    id: '2026-11-01-faster-keep-reject', date: '2026-11-01',
    title: 'Keep and Reject respond right away',
    blurb: 'On a large bank, the grid no longer waits for every counter to recalculate after a decision. Prev and Next now fill the row, and changing page returns you to the top.',
    to: '/bank',
  },
  {
    id: '2026-11-01-bank-thumbnail-shapes', date: '2026-11-01',
    title: 'See whole images in the Bank grid',
    blurb: 'Choose 3:4, 4:3 or 1:1 thumbnails next to the sort menu. Every shape shows the entire image instead of cropping it, and your choice is remembered.',
    to: '/bank',
  },
  {
    id: '2026-11-01-exclude-folder-deleted', date: '2026-11-01',
    title: 'Deleted folders no longer block Exclude folder',
    blurb: 'If you hid a folder and later deleted it, ticking any other folder in Exclude folder failed with a "no folder" error. Saving now works and forgets the deleted folder.',
  },
  {
    id: '2026-11-01-cleaner-bank-thresholds', date: '2026-11-01',
    title: 'A cleaner thresholds panel',
    blurb: 'The Bank thresholds panel drops its help text, so each field is just its name, its number and its buttons. Hover a number box to see which way catches more images.',
  },
  {
    id: '2026-11-01-bank-caption-sidecars', date: '2026-11-01',
    title: 'Bank Captions Stay Beside the Files',
    blurb: 'When a Bank caption is written or edited, the same-stem .txt next to the image is updated to match. Clearing a caption leaves that file in place, and tags stay in their own columns. Turn it off in Settings ▸ Captioning if you want captions only in the database.',
    to: '/settings/captioning',
  },
  {
    id: '2026-11-02-zzz-final-save-galleries',
    date: '2026-11-02',
    title: 'See every image made with a run’s final save',
    blurb: 'The Canvas and the checkpoint galleries now show every image made with a run’s final save, '
      + 'including the ones tested from its deployed LoRA file. Images tested earlier are added the next time the app starts.',
  },
  {
    id: '2026-11-02-zz-saved-keys-survive-restart',
    date: '2026-11-02',
    title: 'A key you change in Settings stays changed after a restart',
    blurb: 'After an in-app restart, the app could go back to an older copy of a key you had replaced in Settings · a new Hugging Face token was then refused as if it were wrong. '
      + 'The keys saved in Settings now always win when the app starts.',
  },
  {
    id: '2026-10-31-huggingface-error-settings',
    date: '2026-10-31',
    title: 'Fix Hugging Face access errors from the failed run',
    blurb: 'A Hugging Face access error in Training now offers a read-token creation link and a field to save it without leaving the run. '
      + 'Links also open the model’s access page and the exact token setting.',
  },
  {
    id: '2026-10-31-error-setting-shortcuts',
    date: '2026-10-31',
    title: 'Open the relevant setting directly from a warning',
    blurb: 'Warnings about AI Toolkit, ComfyUI, local prompt models and quality thresholds now link to their exact settings.',
  },
  {
    id: '2026-10-31-tidier-launch-report',
    date: '2026-10-31',
    title: 'A Launch All report you can skim',
    blurb: 'Each pass in the last-run report shows its result in one short line, and threshold warnings get their own line instead of a paragraph. Classify framing now starts unticked in Launch All.',
  },
  {
    id: '2026-10-31-bank-queue-progress',
    date: '2026-10-31',
    title: 'See Bank Queue progress at a glance',
    blurb: 'A running bank in the queue now shows its step, count and time left with a progress bar, so you no longer have to open it. The empty legacy datasets folder also stops reappearing once new datasets go to your installation destination.',
  },
  {
    id: '2026-10-31-profiles-share-models',
    date: '2026-10-31',
    title: 'Profiles share installed tools and models',
    blurb: 'A new profile no longer downloads WD14, scoring or watermark tools again: every profile uses the ones the Default profile installed.',
  },
  {
    id: '2026-10-31-restart-studio-menu',
    date: '2026-10-31',
    title: 'Restart Studio from the menu',
    blurb: 'The ⚙ menu (☰ on a phone) now has Restart Studio. The page reloads by itself once Studio is back.',
  },
  {
    id: '2026-10-31-phone-menu-full-height',
    date: '2026-10-31',
    title: 'Profiles is back in the phone menu',
    blurb: 'On the iPhone home-screen app the menu stopped halfway and hid Settings, Profiles, Plugins and Help. It now uses the whole screen height.',
  },
  {
    id: '2026-10-30-crop-edge-handles-centered',
    date: '2026-10-30',
    title: 'Crop edges grow from the middle',
    blurb: 'With a fixed ratio such as 1:1, dragging the middle handle of an edge now grows the box evenly around its centre instead of spreading it to one side.',
  },
  {
    id: '2026-10-30-dataset-add-tag',
    date: '2026-10-30',
    title: 'Add a tag to just the images you pick',
    blurb: 'Select images in a dataset and press 🏷️ Add tag to append one tag to their captions. Captions that already have it are left alone.',
    to: '/datasets',
  },
  {
    id: '2026-10-30-cleaner-duplicate-review',
    date: '2026-10-30',
    title: 'A cleaner near-duplicate review',
    blurb: 'Images no longer peek out above the title or under Done while you scroll, and the pairs sit directly in the window instead of in boxes within boxes.',
  },
  {
    id: '2026-10-30-tidier-bank-and-launch',
    date: '2026-10-30',
    title: 'Launch All fits on one screen',
    blurb: 'Launch All drops its intro and plan list, and puts Cancel, Queue and Launch in one row. Read-only Source is now a simple on/off button, the Bank header loses its dividers, and new datasets start on Anima with the model list in A-Z order.',
  },
  {
    id: '2026-10-30-phone-dataset-library',
    date: '2026-10-30',
    title: 'More datasets on one phone screen',
    blurb: 'On a phone the Datasets page drops its title and fits the controls in two rows. S, M and L show 5, 4 and 3 tiles per row; S and M show just the picture and name. Backup and Caption folder sit in the ⋯ menu.',
    to: '/datasets',
  },
  {
    id: '2026-10-30-promote-target-model',
    date: '2026-10-30',
    title: 'Pick the model when you promote to a new dataset',
    blurb: 'Promote → New dataset now asks for the target model and, for characters, face or face + body fidelity · the same choices as the Datasets page.',
  },
  {
    id: '2026-10-30-clear-vram-button',
    date: '2026-10-30',
    title: 'A Clear VRAM button you can read',
    blurb: 'The broom next to the machine load now says Clear VRAM. The fold button is gone, so the load line always stays on screen.',
  },
  {
    id: '2026-10-30-compact-bank-passes',
    date: '2026-10-30',
    title: 'A tighter Bank passes panel',
    blurb: 'Pass buttons now fit their labels, and each pass coverage tile reads on one line. Launch all shows Run On right away instead of a few seconds later.',
  },
  {
    id: '2026-10-30-hide-image-sources',
    date: '2026-10-30',
    title: 'Hide Image Sources',
    blurb: 'Not using Image Sources? Hide the panel from the Bank and dataset pages in Settings. Your saved jobs stay.',
    to: '/settings/scraping',
  },
  {
    id: '2026-10-30-wd14-dataset-captions',
    date: '2026-10-30',
    title: 'Caption with WD14',
    blurb: 'Choose WD14 Tagger for local booru captions. Preview one image in Caption Lab before you apply it.',
    to: '/datasets?section=captions&panel=generate',
  },
  {
    id: '2026-10-30-global-activity', date: '2026-10-30',
    title: 'See Work Anywhere',
    blurb: 'The Activity button shows a count of active work and waiting Banks on every page. Open it for progress and status.',
  },
  {
    id: '2026-10-30-profile-switch-reload', date: '2026-10-30',
    title: 'Finish Profile Switches',
    blurb: 'Profile switches reload the app when the address stays the same. The dialog no longer stays busy after the selected profile is ready.',
  },
  {
    id: '2026-10-29-compact-launch-plan', date: '2026-10-29',
    title: 'Compact Launch Plan',
    blurb: 'The Launch all preview uses two numbered columns. The bottom help text is removed, and the action buttons wrap on narrow screens.',
    to: '/bank',
  },
  {
    id: '2026-10-29-profiles-one-port', date: '2026-10-29',
    title: 'Profiles Stay on One Address',
    blurb: 'Switching profiles restarts on the same port as Default. An installed app bound to that address keeps working, and a profile that saved another port comes back on this one.',
    to: '/settings/server',
  },
  {
    id: '2026-10-29-no-access-token', date: '2026-10-29',
    title: 'Open from your phone without a token',
    blurb: 'A phone on your LAN or Tailscale opens the app with no access token. Turn Require an access token on in Settings when you want one. A public internet address still asks for a token.',
    to: '/settings/server',
  },
  {
    id: '2026-10-26-zzzzzzz-shared-pass-reuse', date: '2026-10-26',
    title: 'Reuse More Models',
    blurb: 'Queued SigLIP2 indexing and watermark detection reuse loaded models. Face and Video grouping use less temporary memory while keeping the same thresholds and groups.',
    to: '/bank',
  },
  {
    id: '2026-10-26-zzzzzz-score-style-memory', date: '2026-10-26',
    title: 'Score Uses Less Memory',
    blurb: 'Style grouping uses less working memory and keeps the same groups and thresholds.',
    to: '/bank',
  },
  {
    id: '2026-10-26-zzz-anima-content-tags', date: '2026-10-26',
    title: 'Cleaner Anima Captions',
    blurb: 'Anima captions keep content tags, apply the displayed omission defaults and preserve subject counts in short captions.',
    to: '/settings/engines',
  },
  {
    id: '2026-10-26-zz-gpu-preferred-inference', date: '2026-10-26',
    title: 'GPU Inference',
    blurb: 'Identity, masks, OCR, text embeddings and video scores now prefer prepared CUDA runtimes. CPU fallback keeps these actions available when CUDA is unavailable or the GPU is occupied.',
    to: '/settings/engines',
  },
  {
    id: '2026-10-26-yes-starting-presets-per-family', date: '2026-10-26',
    title: 'Pick the settings new datasets start with',
    blurb: 'Settings ▸ Training ▸ Defaults now has a starting preset for each dataset type of the selected family. New datasets, and datasets switched to that family before they have saved settings, start on it. Settings a dataset already has are never replaced.',
    to: '/settings/training',
  },
  {
    id: '2026-10-26-wider-promote-dialog', date: '2026-10-26',
    title: 'A roomier Promote dialog',
    blurb: 'Promote the selection is wider, its three destinations sit on one row with plain labels, and the new-dataset fields pair up side by side, so the form fits in far fewer lines. On a phone the choices still stack.',
  },
  {
    id: '2026-10-26-readable-control-states', date: '2026-10-26',
    title: 'Clearer Control States',
    blurb: 'Small secondary text has higher contrast. Primary buttons show hover and pressed states without changing size.',
  },
  {
    id: '2026-10-26-print-guide-chapters', date: '2026-10-26',
    title: 'Print Guide Chapters',
    blurb: 'Your browser can print the current Guide chapter on a light background without navigation, search or floating controls.',
    to: '/guide/getting-started',
  },
  {
    id: '2026-10-26-preserve-pending-settings-edits', date: '2026-10-26',
    title: 'Preserve New Edits',
    blurb: 'You can edit settings while a save request runs. The response keeps newer edits in your draft for the next save.',
    to: '/settings',
  },
  {
    id: '2026-10-26-keyboard-delete-controls', date: '2026-10-26',
    title: 'Keyboard Deletion Controls',
    blurb: 'The rejected-file deletion dialog keeps keyboard focus inside it. Escape cancels before deletion starts, and focus returns to the opening control.',
    to: '/bank',
  },
  {
    id: '2026-10-26-guide-reading-progress', date: '2026-10-26',
    title: 'Guide Reading Progress',
    blurb: 'A thin bar at the bottom shows your position in the current Guide chapter. It follows page size changes without adding animation.',
    to: '/guide/getting-started',
  },
  {
    id: '2026-10-26-guide-mobile-settings-search', date: '2026-10-26',
    title: 'Find Help Faster',
    blurb: 'Search Guide finds topics across core and active plugin chapters. Settings search now works on phones as well as desktops.',
    to: '/guide/getting-started',
  },
  {
    id: '2026-10-26-guide-content-revisions', date: '2026-10-26',
    title: 'Guide Revision Dates',
    blurb: 'Guide chapters show the latest Git content revision for their core and plugin guidance. Local Edits marks uncommitted changes instead of claiming a new published date.',
    to: '/guide/getting-started',
  },
  {
    id: '2026-10-26-credential-visibility-controls', date: '2026-10-26',
    title: 'Inspect Pending Credentials',
    blurb: 'Source credentials, the training access token and the plugin admin token now have Show and Hide controls. Stored source credentials stay hidden.',
  },
  {
    id: '2026-10-26-bank-load-recovery', date: '2026-10-26',
    title: 'Bank Load Recovery',
    blurb: 'A failed library request shows a persistent Retry control. It no longer claims that your library is empty. Bank and Settings loads reserve space for their content.',
    to: '/bank',
  },
  {
    id: '2026-10-26-bank-field-errors', date: '2026-10-26',
    title: 'Bank Field Errors',
    blurb: 'Bank creation marks invalid fields and links the error summary to them. Failed requests keep your entries.',
    to: '/bank',
  },
  {
    id: '2026-10-25-zero-glass-plainer-chrome', date: '2026-10-25',
    title: 'Plainer, easier-to-read panels',
    blurb: 'Bars, docks, toasts and dialogs now sit on solid backgrounds instead of blurred glass, so text stays crisp over busy images. The header title is plain orange, live indicators no longer pulse, and Guide chapters are numbered 1 to 6.',
  },
  {
    id: '2026-10-25-your-fastest-anima-run-preset', date: '2026-10-25',
    title: 'Anima characters train with your fastest recipe',
    blurb: 'The Anima · Character preset now carries your fastest local run: batch 2, the new Automagic4 optimizer, rank 32 with Conv 16, 1024 px and no person masking, with step counts sized for batch 2. Automagic4 is also in the optimizer list for every family.',
    to: '/datasets?section=training',
  },
  {
    id: '2026-10-25-workers-stay-loaded-in-bank-queue', date: '2026-10-25',
    title: 'A long bank queue loads each model once',
    blurb: 'While the queue works through your banks, the 🔖 Tags, ✨ Score and Faces passes keep their models loaded from one bank to the next instead of loading them again for every bank. The models are unloaded when the queue finishes, when you cancel it, and when ComfyUI or a training run needs the GPU.',
  },
  {
    id: '2026-10-25-wd14-gpu-finds-cuda', date: '2026-10-25',
    title: 'Tagging finds your GPU on its own',
    blurb: 'When the tagger\'s Python has no CUDA build, the 🔖 Tags pass now uses another ML environment on this machine that has one. If no environment can use the GPU, Settings ▸ Captioning and the Tags button say so before you start.',
  },
  {
    id: '2026-10-25-bank-shared-results', date: '2026-10-25',
    title: 'Nested banks no longer process the same picture twice',
    blurb: 'A character bank and its outfit banks now share each picture\'s scan, score, faces, tags, framing, medium, caption and watermark results. A pass computes only what no other bank has yet, and every bank that holds the picture shows the result. Each bank keeps its own keep/reject decisions and groups, and adding a folder that is already a bank opens that bank.',
  },
  {
    id: '2026-10-25-bank-skip-folders', date: '2026-10-25',
    title: 'The Bank skips reference, scratch and review folders',
    blurb: 'Bank passes no longer spend time on images in folders named reference, references, scratch, review or _review. They stay in the grid. Change the list in Settings ▸ Captioning ▸ Folders the Bank skips.',
    to: '/settings/captioning',
  },
  {
    id: '2026-10-25-external-folder-recaption', date: '2026-10-25',
    title: 'Caption a folder you built outside LDS',
    blurb: 'Datasets ▸ Caption folder writes Anima character booru tags (your trigger, then 1girl, solo and so on) for a folder of images LDS did not build. Captions go only to a separate output folder; the images are never copied, moved or captioned in place. Name the signature traits to keep out of the captions, or leave the field empty and the suggested list is applied and shown. Each tag appears once per line, and a summary file named after the output folder holds your trigger with the shared traits, ready to use as a default prompt.',
  },
  {
    id: '2026-10-25-anima-booru-signatures', date: '2026-10-25',
    title: 'Anima character captions as clean booru tags',
    blurb: 'Anima datasets now caption as short booru tag lines by default, with count tags first and no quality or rating tags. List the signature traits of a character (tattoos, armor, signature outfit) in Captions ▸ ⚙️ Options, or let Suggest find them, and they are kept out of every caption so they bind to the trigger. Prose stays one click away.',
  },
  {
    id: '2026-10-22-training-launch-once', date: '2026-10-23',
    title: 'One training launch per click sequence',
    blurb: 'The Train button stays busy through preparation and confirmation, so repeated clicks cannot submit overlapping launches. It becomes available again if preparation is cancelled or fails.',
  },
  {
    id: '2026-10-22-bank-read-only-source', date: '2026-10-22',
    title: 'Protect your image bank originals with read-only mode',
    blurb: 'Enable Read-only source when adding a bank or in an existing bank to block source file deletion and new imports. Triage, captions, edits to working copies and copying into datasets still work. Protection also covers other banks pointing at the same folder tree. Thanks to kennhardy for the suggestion (GitHub #72).',
    to: '/bank',
  },
  {
    id: '2026-10-22-zz1-profile-switch-unblocked', date: '2026-10-22',
    title: 'Switching profiles works while the app is busy',
    blurb: 'Switch Profile used to answer "Another request is still running" on almost every click, because any background check the app happened to be making counted as work to wait for. It now waits for those to finish instead of refusing, and the slow machine scan behind the setup badges no longer holds the switch at all.',
  },
  {
    id: '2026-10-21-zz2-anima-qwen-auto', date: '2026-10-21',
    title: 'Anima captions use Qwen3-VL',
    blurb: 'Auto on an Anima dataset calls the configured Qwen3-VL model in Ollama and skips JoyCaption. Other datasets keep JoyCaption, then the local vision model.',
    to: '/settings/captioning',
  },
  {
    id: '2026-10-21-zz1-text-embedding-cache', date: '2026-10-21',
    title: 'Turn the text cache on from Training',
    blurb: 'Text Embedding Cache sits on the training panel. Anima and Krea 2 start with it on, and the training job uses that choice. Turn it off when you want both the long and the short caption.',
    to: '/datasets?section=training',
  },
  {
    id: '2026-10-21-profile-lan-switch', date: '2026-10-21', title: 'Switch Profiles Remotely',
    blurb: 'LAN access defaults to on for new profiles. Older local-only profiles enable LAN access on switch. Each profile keeps its own access token.',
    to: '/guide/settings-reference?h=instance-profiles',
  },
  {
    id: '2026-10-21-dataset-folder-categories', date: '2026-10-21', title: 'Organize Dataset Folders',
    blurb: 'Choose Character, Style or Miscellaneous for new Dataset folders. A configured destination keeps them under LDS with an abbreviated name and stable number. Existing folders stay in place.',
    to: '/guide/settings-reference#new-media-destinations',
  },
  {
    id: '2026-10-20-zz-anima-character-captions', date: '2026-10-20', title: 'Refine Anima Captions',
    blurb: 'Anima character captions request visible scene details without invented names or filler. Prose stays supported. Training adds the character trigger, and ZIP export avoids repeated trigger prefixes.',
    to: '/guide/dataset-guide',
  },
  {
    id: '2026-10-20-z-atk-recipe', date: '2026-10-20', title: 'Match ATK Recipes',
    blurb: 'Set Automagic3 LR limits, layer exclusions, caption dropout and RAM caching. Preserve trigger punctuation and save these choices in training presets.',
    to: '/datasets?section=training',
  },
  {
    id: '2026-10-20-bank-mobile-spacing', date: '2026-10-20', title: 'Align Bank Controls',
    blurb: 'Portrait Bank actions fit into columns. Large counts stay together, and the progress bar aligns with Stop.',
    to: '/bank',
  },
  {
    id: '2026-10-19-zzzzzzzz-native-cpu-models', date: '2026-10-19', title: 'Restore CPU Capacity',
    blurb: 'LaMa inpainting and watermark localization use their native CPU thread defaults again. Score keeps its CUDA batches. Existing CPU thread limits still apply.',
    to: '/guide/using-the-app#make-score-use-a-gpu-python-you-already-have',
  },
  {
    id: '2026-10-19-zzzzzzz-quiet-probes', date: '2026-10-19', title: 'Keep Checks Quiet',
    blurb: 'Background capability checks now hide their helper consoles on Windows, preventing a console window from opening for each import probe.',
    to: '/settings/local-tools',
  },
  {
    id: '2026-10-19-zzzzzz-framing-overlap', date: '2026-10-19', title: 'Overlap Framing Requests',
    blurb: 'Dataset Framing overlaps bounded vision requests using the existing concurrency setting. Image preparation copies pixels after resizing. Stop waits for submitted calls, and changed images are skipped before saving.',
    to: '/guide/using-the-app#auto-crop-during-framing',
  },
  {
    id: '2026-10-19-zzzzz-source-readiness', date: '2026-10-19', title: 'Steady Source Controls',
    blurb: 'Image Sources keeps its action buttons in place when a job starts. Setup checks that the source ffmpeg binary runs before reporting success.',
    to: '/guide/using-the-app#image-sources',
  },
  {
    id: '2026-10-19-zzzz-score-hardware-tuning',
    date: '2026-10-19',
    title: 'Reduce Pass Overhead',
    blurb: 'Most pass workers limit CPU threading; Score batches CUDA inference, face passes skip unused heads, and embedding caches limit full rewrites. Scoring models and thresholds stay intact.',
    to: '/guide/using-the-app#make-score-use-a-gpu-python-you-already-have',
  },
  {
    id: '2026-10-19-zzz-dataset-crop-scope',
    date: '2026-10-19',
    title: 'Crop only the Dataset images you choose',
    blurb: 'Dataset Auto-Crop now uses Bank’s scope and grid selection controls. Rejected images stay out by default; choose a bin scope to include them. The confidence minimum still controls every crop.',
    to: '/guide/using-the-app#auto-crop-during-framing',
  },
  {
    id: '2026-10-19-zz-confidence-auto-crop', date: '2026-10-19', title: 'Apply Confident Crops',
    blurb: 'Auto-Crop finds and saves a subject crop in one click. Framing can also crop its batch when confidence meets the chosen minimum, with a 90% default. Lower or missing scores leave pixels unchanged.',
    to: '/bank',
  },
  {
    id: '2026-10-19-source-review', date: '2026-10-19', title: 'Inspect Source Images',
    blurb: 'Source images open in the shared viewer with zoom and navigation. Page previews, visible job destinations and safe credential updates make imports easier to review.',
    to: '/datasets?section=add',
  },
  {
    id: '2026-10-19-bank-review-viewport', date: '2026-10-19', title: 'Reach Review Controls',
    blurb: 'Keep, Reject and Skip remain reachable in Bank review. The control panel scrolls in short windows.',
    to: '/bank',
  },
  {
    id: '2026-10-19-auto-center-crop', date: '2026-10-19', title: 'Center the Subject',
    blurb: 'Auto-Center proposes a crop around the full subject in Bank and Dataset editors. Review and adjust the box before saving. It uses your configured local vision model.',
    to: '/bank',
  },
  {
    id: '2026-10-18-zz-queue-alignment', date: '2026-10-18',
    title: 'Read Aligned Queues',
    blurb: 'Bank Queue keeps jobs and status badges in shared columns. Long names wrap, and phone rows keep job controls visible.',
    to: '/bank',
  },
  {
    id: '2026-10-18-z-server-restart', date: '2026-10-18',
    title: 'Reconnect after a server restart',
    blurb: 'LDS waits for the restarted server before reconnecting. Fixed ports stay fixed, and Linux restarts reuse ports left by closed connections.',
    to: '/settings/server',
  },
  {
    id: '2026-10-18-z-plugin-tab-recovery', date: '2026-10-18',
    title: 'Recover a failed Bank tab',
    blurb: 'Bank reloads once when a plugin tab cannot load. An unsaved form blocks that reload. If the tab still fails, Reload Page stays available beside Images.',
    to: '/bank',
  },
  {
    id: '2026-10-18-undo-folder-group',
    date: '2026-10-18',
    title: 'Undo a wrong person group from the grouping dialog',
    blurb: 'Group by person now lists folders you marked as one person. Use Undo Group to put a folder back into the clustering scope without changing its images or Keep/Reject decisions.',
    to: '/bank',
  },
  {
    id: '2026-10-18-studio-moss-image', date: '2026-10-18',
    title: 'Create with MOSS-Image in Test Studio',
    blurb: 'Choose Base Model Only, then MOSS-Image. Existing model files are reused; missing files and the MOSS loaders can be prepared from the Studio.',
    to: '/studio',
  },
  {
    id: '2026-10-18-image-sources', date: '2026-10-18', title: 'Collect Original Images',
    blurb: 'Collect originals through gallery-dl, yt-dlp and your local GDLOPS extractors. Resume interrupted jobs and import compatible images with source tags into Bank or Dataset. Other media remains downloadable. Sources run only from your actions.',
    to: '/datasets?section=add',
  },
  {
    id: '2026-10-18-identity-learning',
    date: '2026-10-18',
    title: 'Teach identities with the names you confirm',
    blurb: 'Assign people and anime characters in Bank or Dataset, then use confirmed examples for local match suggestions. Bulk unassign, corrections and Undo preserve your decisions; character recognition across art styles still needs a labeled accuracy check.',
    to: '/bank',
  },
  {
    id: '2026-10-18-header-spacing', date: '2026-10-18', title: 'Clearer Mobile Headers',
    blurb: 'The active profile sits below the app title. Dataset controls use even gaps and equal action widths on phones. Long trigger words stay inside the copy button.',
    to: '/datasets',
  },
  {
    id: '2026-10-18-bank-tag-recovery',
    date: '2026-10-18',
    title: 'Recover tag filters after a failed read',
    blurb: 'Bank retries failed tag-vocabulary reads and offers Retry Tags if they still fail. Your current filters stay selected while the controls recover.',
    to: '/bank',
  },
  {
    id: '2026-10-17-studio-base-model-only', date: '2026-10-17',
    title: 'Generate in Test Studio without a LoRA',
    blurb: 'Choose Base Model Only, pick a model family and base, then enter your prompt. No trained dataset or LoRA selection is required.',
    to: '/studio',
  },
  {
    id: '2026-10-17-dataset-import-picked-images',
    date: '2026-10-17',
    title: 'Pick the images to import from a bank or another dataset',
    blurb: '"Import from a bank or a dataset" in Add images now shows the source\'s images: click the ones you want and only those are copied, with their captions. Your other datasets are offered as sources next to your banks, and a bank can still send its whole kept set.',
    to: '/datasets?section=add',
  },
  {
    id: '2026-10-16-storage-folder-selection',
    date: '2026-10-16',
    title: 'Keep Folder Selection',
    blurb: 'The host folder browser keeps a path you type while folders load and keeps the folder you open when storage information arrives late. Browse fills the destination field without saving or moving files.',
    to: '/settings/storage?focus=dataset-images-root',
  },
  {
    id: '2026-10-16-curation-training-selections',
    date: '2026-10-16',
    title: 'Better LoRA Selections',
    blurb: 'Similar, Diverse and Balanced now share Character, Concept and Style policies. Use several references, pin important images, limit duplicates and adjust target proportions. The report explains each shortlist. Review before Keep or Promote.',
    to: '/bank',
  },
  {
    id: '2026-10-16-bank-queued-controls',
    date: '2026-10-16',
    title: 'Queue Bank Passes',
    blurb: 'Bank passes can wait behind an active pass. Statistics load without probing scoring runtimes, and empty improvement requests stop before checking models.',
    to: '/bank',
  },
  {
    id: '2026-10-15-caption-txt-triggers',
    date: '2026-10-15',
    title: 'Triggers in TXT',
    blurb: 'Write TXT prepends your chosen trigger once to each caption file, including Style datasets. Review or enter an @artist tag in Trigger Word. Stored image captions stay intact.',
    to: '/datasets?section=captions&panel=tools',
  },
  {
    id: '2026-10-15-training-control-chips',
    date: '2026-10-15',
    title: 'Clearer Training Controls',
    blurb: 'Training uses amber checkbox chips, equal preset-action buttons and aligned launch, base and preview controls. Dropdowns share a consistent width and height. Narrow screens stack fields and wrap action rows.',
    to: '/datasets?section=training&panel=advanced',
  },
  {
    id: '2026-10-15-dataset-caption-alignment',
    date: '2026-10-15',
    title: 'Readable Image Captions',
    blurb: 'Image cards align their controls and caption boxes. Larger text, taller buttons and roomier caption editors make review easier. Narrow cards stack caption actions to keep labels readable.',
    to: '/datasets?section=images&panel=review',
  },
  {
    id: '2026-10-15-training-duplicate-review',
    date: '2026-10-15',
    title: 'Review Training Duplicates',
    blurb: 'Review Pairs opens the flagged copies side by side. Reject a copy or save Keep Both to resolve that pair in future training checks.',
    to: '/datasets?section=training&panel=launch',
  },
  {
    id: '2026-10-15-training-options-columns',
    date: '2026-10-15',
    title: 'Readable Training Settings',
    blurb: 'Advanced settings use two aligned columns on wide screens, with larger labels and help text. Phones retain one column, and preview prompts use the full width.',
    to: '/datasets?section=training&panel=advanced',
  },
  {
    id: '2026-10-15-whole-state-resume-cache-compat',
    date: '2026-10-15',
    title: 'Reliable Training Resume',
    blurb: 'Resume with current AI Toolkit cache formats. Full-state checkpoints preserve saved latent and text caches, including caption dropout and preservation variants.',
    to: '/cloud',
  },
  {
    id: '2026-10-15-caption-tags-spacing',
    date: '2026-10-15',
    title: 'Tidier Caption Tags',
    blurb: 'The caption-tag panel keeps Close beside its heading and separates the selection count from the title. Missing-caption guidance appears once with consistent spacing.',
    to: '/bank',
  },
  {
    id: '2026-10-15-bank-toolbar-background-stats',
    date: '2026-10-15',
    title: 'Faster Bank Controls',
    blurb: 'Bank controls appear while statistics load in the background. Counter rows keep their height, and background results no longer open Passes or move the toolbars.',
    to: '/bank',
  },
  {
    id: '2026-10-15-protected-duplicate-survivor',
    date: '2026-10-15',
    title: 'Keep A Copy',
    blurb: 'Duplicate resolution marks its survivor Keep. Launch All protects that copy before quality rejection, preserves your existing decisions, and includes the survivor in Undo.',
  },
  {
    id: '2026-10-15-bank-outer-scroll',
    date: '2026-10-15',
    title: 'Stable Bank Page',
    blurb: 'Desktop Bank panes account for page padding and the decision bar, removing extra background-page scrolling while filters and image results scroll independently.',
    to: '/bank',
  },
  {
    id: '2026-10-15-even-duplicate-actions',
    date: '2026-10-15',
    title: 'Consistent Group Buttons',
    blurb: 'Duplicate and same-shot groups use equally sized action buttons, with matching text size and spacing. Rows wrap into equal columns on smaller screens.',
    to: '/bank',
  },
  {
    id: '2026-10-15-directional-image-culling',
    date: '2026-10-15',
    title: 'Faster Culling Controls',
    blurb: 'Reject is left, Keep is right, with R/K shortcuts for selections. Full-screen Bank and Dataset culling adds Left to reject, Right to keep and Down to revisit the previous image.',
    to: '/bank',
  },
  {
    id: '2026-10-15-steady-bank-filters',
    date: '2026-10-15',
    title: 'Steady Bank Filters',
    blurb: 'Desktop Bank filters and image results scroll in separate panes. Narrowing the results keeps the filter controls in place, including when few images or none match.',
    to: '/bank',
  },
  {
    id: '2026-10-15-watermark-scan-opt-in',
    date: '2026-10-15',
    title: 'Choose Watermark Scans',
    blurb: 'Launch all starts with watermark scanning unchecked. Select Find watermarks when you want to include it in a run or queued job.',
    to: '/bank',
  },
  {
    id: '2026-10-15-bank-filter-contrast',
    date: '2026-10-15',
    title: 'Consistent Bank Controls',
    blurb: 'Bank filters and review controls share one amber accent with matching hover and focus highlights. Divider lines are removed, and empty results disable Review and Select All.',
    to: '/bank',
  },
  {
    id: '2026-10-15-queued-workspace-jobs',
    date: '2026-10-15',
    title: 'Bank Jobs Wait',
    blurb: 'Analysis passes and Launch all started inside a Bank now join the shared Bank Queue. Jobs keep their options, show their waiting position, and offer Retry or Remove if they fail.',
    to: '/bank',
  },
  {
    id: '2026-10-15-bank-queue-active-work',
    date: '2026-10-15',
    title: 'Visible Bank Work',
    blurb: 'A pass started inside a Bank now appears under Active Passes above the shared queue. Queued pipelines wait for that machine\'s active Bank work through every phase, including time between GPU steps. Stop running covers both direct passes and queued pipelines.',
    to: '/bank',
  },
  {
    id: '2026-10-15-bulk-bank-profile-moves',
    date: '2026-10-15',
    title: 'Move Banks Together',
    blurb: 'Choose Select Banks in the Bank list, then Move to Profile. Move up to 500 selected Banks with metadata and caches preserved while source images stay in place. Progress and per-Bank results stay visible; retry skips confirmed moves and reuses the same destination.',
    to: '/bank',
  },
  {
    id: '2026-10-15-bank-profile-moves',
    date: '2026-10-15',
    title: 'Move Between Profiles',
    blurb: 'Move a Bank from its workspace into another profile with decisions, captions, scores, groups, collections, edit history and analysis caches preserved. Source images stay in place. The destination is verified before the original Bank record is removed; an interrupted move retains recovery data.',
    to: '/bank',
  },
  {
    id: '2026-10-15-in-app-profiles',
    date: '2026-10-15',
    title: 'Switch Studio Profiles',
    blurb: 'Open Profiles from the Settings menu or mobile navigation. Create a profile or switch with a controlled restart after work finishes. Unsaved edits block switching. Normal startup opens the last selected profile; the desktop picker remains available for recovery.',
    to: '/settings/local-tools',
  },
  {
    id: '2026-10-15-named-instance-profiles',
    date: '2026-10-15',
    title: 'Separate Studio Profiles',
    blurb: 'Choose a named profile when starting Studio. Default keeps the current instance. New profiles have separate databases, settings, credentials and training files. Only one profile can run at a time. Finish work and close its server before switching.',
    to: '/settings/local-tools',
  },
  {
    id: '2026-10-15-dataset-folder-padding',
    date: '2026-10-15',
    title: 'Choose Dataset Storage',
    blurb: 'New dataset folders use five-digit IDs such as 00001, for manual creation and Bank promotion. Existing folders stay readable. Browse the host drives in Settings > Storage to change the shared destination. Bank promotion links directly to that setting.',
    to: '/settings/storage?focus=dataset-images-root',
  },
  {
    id: '2026-10-14-wider-settings-forms',
    date: '2026-10-14',
    title: 'Wider Settings Forms',
    blurb: 'Settings use more of the page width, with two field columns on larger screens and one on phones. Tables, explanations and diagnostics keep a full row.',
    to: '/settings/captioning',
  },
  {
    id: '2026-10-14-single-bank-import-exclusions',
    date: '2026-10-14',
    title: 'Choose Import Folders',
    blurb: 'Open Subfolders before importing to leave folders out while keeping one bank. Exclusions stay saved across rescans. Turn on Separate Banks when you want one bank per checked subfolder.',
    to: '/bank',
  },
  {
    id: '2026-10-14-forget-missing-child-folders',
    date: '2026-10-14',
    title: 'Clean Missing Rows',
    blurb: 'Forget missing can proceed when an unindexed child folder has vanished. Read errors affecting indexed folders and unavailable source storage still block cleanup.',
    to: '/bank',
  },
  {
    id: '2026-10-14-faster-bank-opening',
    date: '2026-10-14',
    title: 'Open Banks Faster',
    blurb: 'Saved images load before the source-folder check finishes. Bank statistics use fewer database queries, and changing filters cancels the previous grid request.',
    to: '/bank',
  },
  {
    id: '2026-10-14-bank-other-tags',
    date: '2026-10-14',
    title: 'Browse Uncategorized Tags',
    blurb: 'Open Other Tags below the Bank tag categories to browse and search every uncategorized tag. Select All picks every tag matching your search. Images match any selected Other Tag (OR), including tags beyond the former 400-tag cutoff.',
    to: '/bank',
  },
  {
    id: '2026-10-12-bank-review-progress-repairs',
    date: '2026-10-12',
    title: 'Bank Review Repairs',
    blurb: 'Bank Review restores the watermark-mask button. Running passes show their phase and explain what Stop keeps or finishes without a hover. The Edits panel shows where to crop, and direct rejected-file deletion recognizes its own Bank lock.',
    to: '/bank',
  },
  {
    id: '2026-10-12-bank-curation-filter-scope',
    date: '2026-10-12',
    title: 'Filtered Bank Picks',
    blurb: 'Pick diverse and Balanced pick now respect resolution, framing, origin, WD14 tags and rejection reason. Hidden folders also stay outside the selection. Similar and text search use the same filters.',
    to: '/bank',
  },
  {
    id: '2026-10-13-qwen21-community-training-preset',
    date: '2026-10-13',
    title: 'Start Qwen-Image 2.1 character training from a community recipe',
    blurb: 'Character datasets now offer a Qwen-Image 2.1 LoKr preset under Advanced options → Presets. It applies the reported full-rank factor-4, Automagic3 and multi-resolution settings, with a 2,000-3,000-step target and previews every 250 steps. The Guide links the reports and explains where results vary.',
    to: '/datasets?section=training',
  },
  {
    id: '2026-10-11-review-controls-clear-home-indicator',
    date: '2026-10-11',
    title: 'Review buttons stay above the home indicator',
    blurb: 'On a phone, ▶ Review keeps Back, rotate, Crop, Reject, Skip and Keep fully on screen, clear of the home indicator. The picture shrinks so those buttons stay in view.',
    to: '/bank',
  },
  {
    id: '2026-10-11-z-lmstudio-framing',
    date: '2026-10-11',
    title: 'Classify framing reads close-ups again with LM Studio',
    blurb: 'With LM Studio as the local LLM provider, Classify framing labelled every image as bust. LDS now sends the image before the question, as it does with Ollama, so close-ups come back as face again. Thanks to vitokorn for reporting this.',
  },
  {
    id: '2026-10-11-runs-page-local-training',
    date: '2026-10-11',
    title: 'Follow local training on the Runs page again',
    blurb: 'The Runs page showed HTTP 404 instead of your runs. It now shows your local training in progress and your saved runs. Thanks to somedude1001 for reporting this.',
    to: '/cloud',
  },
  {
    id: '2026-10-11-hide-folders-inside-a-bank',
    date: '2026-10-11',
    title: 'Hide folders inside a bank',
    blurb: 'Open a bank and choose Exclude folder, next to Open folder and Move folder. Uncheck a nested folder and its images leave the grid, the counts, and curation until you check it again. The files stay on disk.',
    to: '/bank',
  },
  {
    id: '2026-10-11-group-comparison-collections',
    date: '2026-10-11',
    title: 'Compare & Collect',
    blurb: 'Compare Bank groups together, keep several useful candidates, and save named collections without moving source files. Merge, split, and undo membership changes, then promote only the available kept members.',
    to: '/bank',
  },
  {
    id: '2026-10-11-fluid-image-review',
    date: '2026-10-11',
    title: 'Review with fewer pauses',
    blurb: 'Bank and Dataset preload nearby images and use the same Reject, Skip, Keep order. Dataset keeps the decisions visible on phones and moves on when a save is accepted, before the full refresh. Failed saves stay visible, and holding a shortcut cannot decide unseen images.',
    to: '/datasets',
  },
  {
    id: '2026-10-09-shift-click-range-select',
    date: '2026-10-09',
    title: 'Shift-click to select a run of images',
    blurb: 'In the Bank and the Dataset grid, click one image, then Shift-click another: everything between them is selected, the way a file manager does it. Ctrl-click still picks one at a time.',
    to: '/bank',
  },
  {
    id: '2026-10-09-bank-launch-all-honest-progress',
    date: '2026-10-09',
    title: 'Launch all no longer looks frozen or falsely green',
    blurb: 'A Bank step with no image count now shows a moving bar instead of nothing. A scan no longer says the folder moved when only some files were deleted from it, and a step that stops early shows red instead of done.',
    to: '/bank',
  },
  {
    id: '2026-10-09-bank-tile-selection-mark-visible',
    date: '2026-10-09',
    title: 'See the checkmark on selected Bank images',
    blurb: 'The badges at the top of a Bank thumbnail covered the selection checkmark. They now move aside while the image is selected.',
    to: '/bank',
  },
  {
    id: '2026-10-09-bank-stop-before-helper-starts',
    date: '2026-10-09',
    title: 'Stop works while a pass is still getting ready',
    blurb: 'Pressing Stop while a Bank pass was still reading its images left it on "Stopping" while it kept working. It now stops as soon as it starts. Faces, Score and Watermark all had this.',
    to: '/bank',
  },
  {
    id: '2026-10-08-zzz-bank-passes-drop-essays',
    date: '2026-10-08',
    title: 'The Bank passes panel is the controls',
    blurb: 'Semantic engine, Score, and Edits no longer sit under paragraphs. The radios, pass buttons, counts, and warnings stay.',
    to: '/bank',
  },
  {
    id: '2026-10-08-tag-menus-keep-every-pick',
    date: '2026-10-08',
    title: 'Tick more than one tag in a category',
    blurb: 'Hair colour, clothing, setting and the other tag menus each keep every value you tick. Two hair colours show pictures with either. A hair colour and a top still have to both match. Search still finds a tag the menus do not list.',
    to: '/bank',
  },
  {
    id: '2026-10-05-zzz-training-stays-local',
    date: '2026-10-05',
    title: 'Training stays on this machine',
    blurb: 'Runs and Train no longer rent a GPU or publish a dataset. Start a local training run, then open Runs to watch it and pick a checkpoint.',
    to: '/cloud',
  },
  {
    id: '2026-10-05-no-web-import',
    date: '2026-10-05',
    title: 'Imports stay on this machine',
    blurb: 'Bank and Dataset no longer download images or clips from a web address. Add files from a folder on this computer, or upload them from the device you are using.',
    to: '/datasets?section=add&panel=import',
  },
  {
    id: '2026-10-05-no-external-plugins',
    date: '2026-10-05',
    title: 'Only the plugins that ship with the app',
    blurb: 'Plugins adds nothing from a ZIP. The ten plugins installed with this app are the ones that can run. A downloaded archive cannot add a scraper, a publisher, or another tool.',
    to: '/plugins',
  },
  {
    id: '2026-10-04-bank-launch-reject-opt-in',
    date: '2026-10-04',
    title: 'Choose When to Reject',
    blurb: 'Bank Launch starts with Auto-reject unchecked. Select it when you want flagged images or duplicate groups rejected. The same default applies when launching one bank or queueing banks together.',
    to: '/bank',
  },
  {
    id: '2026-10-04-tagging-device-copy',
    date: '2026-10-04',
    title: 'GPU Tagging',
    blurb: 'The Tags pass supports GPU or CPU inference. Launch All and Setup now describe both options. Select Tagging Device in Settings > Captioning: Auto uses CUDA when available, GPU only refuses CPU fallback, and CPU leaves the GPU free.',
    to: '/settings/captioning',
  },
  {
    id: '2026-10-04-mobile-bank-rows',
    date: '2026-10-04',
    title: 'Organized Bank Controls',
    blurb: 'On mobile, Name and Folder share equal space. Browse and Subfolders share the left half below them, with Create Bank filling the right. Search, list controls and card actions fill equal-width rows. Previous and Next share a full row, with extra footer space above the phone safe area. The bank total and stale-count notice stay out of the mobile toolbar.',
    to: '/bank',
  },
  {
    id: '2026-10-03-offline-workflows',
    date: '2026-10-03',
    title: 'Offline Workflows',
    blurb: 'Online publishing, scraping, Civitai browsing and in-app update APIs are disconnected. The curated plugins use local tools and private-network APIs. Runtime workers use prepared models; Setup downloads remain an explicit action.',
    to: '/plugins',
  },
  {
    id: '2026-10-03-flat-workspace-sections',
    date: '2026-10-03',
    title: 'Flatter Workspaces',
    blurb: 'Workspace groups use headings, spacing and dividers instead of repeated card frames. Bank, Dataset, Studio, Settings, Setup and plugin tools share this layout. Controls, previews and warnings retain clear boundaries.',
    to: '/bank',
  },
  {
    id: '2026-10-02-compact-workspaces',
    date: '2026-10-02',
    title: 'More workspace, less repeated text',
    blurb: 'Creation forms, toolbars and settings use less nesting and spacing. Related controls share heights and type sizes. Bank creation keeps Browse, Subfolders and Create together, with equal-width Images and Video choices.',
    to: '/bank',
  },
  {
    id: '2026-10-01-zzzzzzzzzzzz-whole-bank-groups',
    date: '2026-10-01',
    title: 'A bank group stays whole across pages',
    blurb: 'Banks that share a name stay one card. The member count and the kept-image total cover every bank in the group, including banks past the first page. Promote quotes that same complete group.',
    to: '/bank',
  },
  {
    id: '2026-10-01-zzzzzzzzzzz-plugin-screen-failed',
    date: '2026-10-01',
    title: 'A plugin screen that failed to load says so',
    blurb: 'If a plugin’s script, stylesheet, or descriptor did not load, its card shows the failure and a reload. A plugin that loaded still reads Active now.',
    to: '/plugins',
  },
  {
    id: '2026-10-01-zzzzzzzzzz-zip-says-why',
    date: '2026-10-01',
    title: 'A blocked plugin ZIP explains what to fix',
    blurb: 'When a ZIP cannot be installed, the confirmation lists each compatibility message, such as a plugin to install first or an API version this app does not provide. Install stays off until the archive fits.',
    to: '/plugins',
  },
  {
    id: '2026-10-01-zzzzzzzzz-install-guide',
    date: '2026-10-01',
    title: 'The install guide matches how you add a plugin',
    blurb: 'The installation guide now follows the Plugins page. Features that ship with the app are already installed, a ZIP you trust is added there, and one restart applies it.',
    to: '/plugins',
  },
  {
    id: '2026-10-01-zzzzzzzz-no-civitai-publish',
    date: '2026-10-01',
    title: 'Checkpoints stay on this machine',
    blurb: 'This install does not publish a checkpoint to Civitai. The prompt browser and the scraper still use the Civitai API key you already saved.',
    to: '/datasets',
  },
  {
    id: '2026-10-01-zzzzzzz-honest-bank-cards',
    date: '2026-10-01',
    title: 'Bank cards and the queue say what happened',
    blurb: 'Cancelling a queued bank checks whether it is already running before it asks. A caption pass that finished short, or a pass the machine refused, shows on the card. On a phone, the bottom-left of a tile still selects the image. A JoyCaption ready check expires within an hour, and sooner when that install changes.',
    to: '/bank',
  },
  {
    id: '2026-10-01-zzzzzz-bank-rail',
    date: '2026-10-01',
    title: 'The bank rail stays on the controls',
    blurb: 'The filter rail no longer prints the explanations under the chips. Chip counts, medium limits, and the shared threshold scope stay in Help. The controls on that rail share one height.',
    to: '/bank',
  },
  {
    id: '2026-10-01-zzzzz-bank-pages',
    date: '2026-10-01',
    title: 'Page through the bank list',
    blurb: 'The bank list uses pages of 24, 48, or 96. Search and sort return to the first page. Select Visible takes the page you are on, and Select all matching takes every bank in the search, up to 500.',
    to: '/bank',
  },
  {
    id: '2026-10-01-zzzz-dataset-pages',
    date: '2026-10-01',
    title: 'Browse the dataset library by page',
    blurb: 'The dataset library uses compact tiles in columns that follow the window, and pages of 24, 48, or 96. Changing the search, the kind, or the tile size returns to the first page.',
    to: '/datasets',
  },
  {
    id: '2026-10-01-zzz-status-without-ellipsis',
    date: '2026-10-01',
    title: 'Status text says the action',
    blurb: 'Loading, saving, and buttons that open a dialog no longer end in a trailing ellipsis. The words stay, so a row stays easy to scan.',
  },
  {
    id: '2026-10-01-consistent-type-and-controls',
    date: '2026-10-01',
    title: 'Consistent text and control sizes',
    blurb: 'Labels, buttons and fields now share one type scale and one height per row, so a toolbar lines up and small text stays readable.',
  },
  {
    id: '2026-10-01-plugins-on-this-install',
    date: '2026-10-01',
    title: 'Installed plugins stay on one page',
    blurb: 'The catalog and the purchases tab are gone. Plugins that ship with the app stay installed. Turn one off, remove a plugin you added, or install a ZIP you trust from the Plugins page.',
    to: '/plugins',
  },
  {
    id: '2026-10-01-direct-install',
    date: '2026-10-01',
    title: 'Docker support removed',
    blurb: 'Container images, compose files, and the container launchers are gone. Install on the machine that runs the app. Remote ComfyUI backends in Settings stay available.',
  },
  {
    id: '2026-10-01-zz-honest-caption-verdict', date: '2026-10-01',
    title: 'See When a Launch-all Left Captions Short',
    blurb: 'A bank whose Launch-all captions were partly written by the fallback engine, or that left images uncaptioned because another app held the model, no longer shows a clean finish. Its card says how many, for example "⚠ 3 not captioned · 862 by fallback", and the report marks the Caption step instead of ticking it. Queued banks also start one after another without the pause between them.',
    to: '/bank',
  },
  {
    id: '2026-10-01-z-bank-queue-and-tiles', date: '2026-10-01',
    title: 'Tidy the Bank Queue Without Stopping the Running Bank',
    blurb: 'The Launch-all queue now has Clear waiting, which empties the line and leaves the running bank going, and a separate Stop running. Both ask first, and the whole row lights up so you can see which bank an ✕ removes. Bank tiles now say why an image was rejected in words, give every flag its own short label, show at most three badges plus "+n", show who wrote the caption, and have finger-sized buttons on a phone. ↺ Undecide and Clear selection replace Skip and CLR, matching the dataset grid.',
    to: '/bank',
  },
  {
    id: '2026-10-01-ignore-comfyui', date: '2026-10-01',
    title: 'Leave an Offline ComfyUI Alone',
    blurb: 'If your ComfyUI lives on a machine that is often off, turn on Ignore ComfyUI in Settings ▸ Local tools. LDS stops contacting it and keeps the address for later, so captioning no longer waits on it and the logs stay quiet. Turn it off again to generate.',
    to: '/settings/local-tools',
  },
  {
    id: '2026-09-30-bank-queue-stop', date: '2026-09-30',
    title: 'Stop Queued Runs',
    blurb: 'Stop now cancels a running Image Bank pipeline from the queue. Pending runs can still be removed without stopping a separate pass on the same bank.',
  },
  {
    id: '2026-09-29-zzzzzzz-one-type-scale', date: '2026-09-29',
    title: 'One Set of Text Sizes Across the App',
    blurb: 'Small labels, badges and tile chips now share one size instead of four near-identical ones, every page title matches, and the Bank opens with its first images near the top of the screen: the last Launch-all report and the Curate tools fold to one line and remember how you left them.',
  },
  {
    id: '2026-09-29-zzzzzz-even-control-rows', date: '2026-09-29',
    title: 'Buttons in a Row Now Line Up',
    blurb: 'On a desktop, the buttons, dropdowns and fields that share a row now stand at one height: Train the LoRA, Generate, the caption and watermark tools, the Gallery filters and the Settings fields. Icons sit beside their labels instead of above them, and engine cards in a row match in height.',
  },
  {
    id: '2026-09-29-zzzzz-phone-fields-and-copy', date: '2026-09-29',
    title: 'Steadier on an iPhone',
    blurb: 'Tapping a field no longer zooms the page in on an iPhone. Copy buttons now work when you open the app from your phone over your home network, and every code block in the Guide has its own Copy button. Links to a section stop landing under the top bar, the Guide and Settings menus stay in view while you scroll, and the datasets list says when it is loading or could not load instead of claiming you have none.',
  },
  {
    id: '2026-09-29-zzzz-nothing-phones-home', date: '2026-09-29',
    title: 'Nothing Leaves Your Machine Unless You Ask',
    blurb: 'The app no longer checks GitHub for updates on its own; press Check for updates when you want to know. Fonts now load from the app itself, and the plugin store is switched off. Bundled plugins keep working.',
  },
  {
    id: '2026-09-29-zzz-bank-phone-header', date: '2026-09-29',
    title: 'More of Your Bank on a Phone Screen',
    blurb: 'On a phone the Bank\'s top bar is half its old height. Its buttons keep one line and scroll sideways, and the image and pass counters now sit at the top of ⚙ Passes.',
  },
  {
    id: '2026-09-29-zzz-bank-why-and-clear-all-back', date: '2026-09-29',
    title: 'See Why Images Were Rejected, and Clear Every Filter at Once',
    blurb: 'Pick ✕ Rejected in the Bank\'s filters and the ✕ Why chips are back: one per reason, each with its count, so you can check exactly what a pass took before 🗑 Delete rejected. The filters now name what is narrowing the grid on their first line, with ✕ Clear all beside it, and on a phone ☰ Filters shows how many are on.',
  },
  {
    id: '2026-09-29-zz-bank-tag-filter-back', date: '2026-09-29',
    title: 'Filter a Tagged Bank by Tags Again',
    blurb: 'After 🔖 Tags, the Bank\'s filters offer hair, clothing, setting and other tag dropdowns plus every other tag as a chip. The filters panel is wider, and its buttons keep one line and one height.',
  },
  {
    id: '2026-09-29-z-style-groups-browser', date: '2026-09-29',
    title: 'Browse Every Style Group',
    blurb: 'Browse all, next to the Bank\'s style strip, shows every style group as a grid of previews, sorted by size or aesthetic. The installed iPhone app now keeps the filters panel clear of the rounded corners and the home bar.',
  },
  {
    id: '2026-09-29-video-plugin-startup',
    date: '2026-09-29',
    title: 'H3 plugins start correctly again',
    blurb: 'Plugins using H3 can start again after the latest model update. A startup error no longer prevents enabled plugins from appearing.',
  },
  {
    id: '2026-09-29-keep-dataset-comparison',
    date: '2026-09-29',
    title: 'Keep comparing as you browse dataset images',
    blurb: 'Original and reference comparison stay selected when you move between dataset images with the arrows. Each image shows its own comparison; images without a matching original stay in single-image view until a comparison is available again.',
  },
  {
    id: '2026-09-29-faster-score-pass', date: '2026-09-29',
    title: 'Score Runs About 3× Faster',
    blurb: '✨ Score prepares images on several CPU cores while the GPU works, and no longer slows down as a big bank fills its cache. Large photos up to your image size limit now score instead of failing as "too large", and one unreadable image no longer throws away the whole bank\'s style groups.',
  },
  {
    id: '2026-09-28-bank-edit-history',
    date: '2026-09-29',
    title: 'Undo an upscale without losing your crop',
    blurb: 'Bank now keeps the steps of new crops and upscales. Undo the last edit on one image or a selection, and compare before / after in Review. Earlier edits stay intact; versions discarded before this update cannot be recovered. Suggested by nofaceman on Discord.',
    to: '/bank',
  },
  {
    id: '2026-09-28-zzzz-kmeans-style-groups', date: '2026-09-28',
    title: 'Split Big Banks Into Style Groups',
    blurb: 'Set a number of style groups and ✨ Score splits the bank into that many sets of look-alike images, even when every image resembles its neighbours.',
    to: '/settings/captioning',
  },
  {
    id: '2026-09-28-zzz-wide-datasets-page', date: '2026-09-28',
    title: 'Wider Datasets Page',
    blurb: 'The Datasets list now uses the same wide layout as Bank, so more dataset cards fit on screen at once.',
    to: '/datasets',
  },
  {
    id: '2026-09-28-zz-desktop-workspace-readability', date: '2026-09-28',
    title: 'Readable Dataset Workspace',
    blurb: 'Dataset workspaces use the full desktop header width, with larger headings, controls, and guidance. The workspace narrows with the browser window.',
    to: '/datasets',
  },
  {
    id: '2026-09-28-z-bulk-bank-management',
    date: '2026-09-28',
    title: 'Manage Banks Together',
    blurb: 'Select banks to edit names and grouping together, or review and delete a batch. Source images stay in place; LDS-managed imported copies go to Trash. Failed items stay available for retry.',
    to: '/bank',
  },
  {
    id: '2026-09-28-nested-video-weights', date: '2026-09-28',
    title: 'Find Nested Weights',
    blurb: 'Video setup recognizes installed weights inside model subfolders and extra ComfyUI roots. Explicit relative paths still select the requested subfolder, including case-insensitive names.',
    to: '/setup',
  },
  {
    id: '2026-09-28-local-engine-dispatch', date: '2026-09-28',
    title: 'Use Local Engines',
    blurb: 'Dataset generation accepts enabled local plugin engines after their preparation checks. API engines remain excluded, and an unavailable engine cannot silently switch to Klein.',
    to: '/datasets?section=add&panel=generate',
  },
  {
    id: '2026-09-28-segmented-model-downloads',
    date: '2026-09-28',
    title: 'Download large models with parallel connections',
    blurb: 'Model preparation can now download large files through four parallel connections when the host supports it. Interrupted segments retry automatically, with a single-connection fallback and the same file checks before replacing an installed model.',
  },
  {
    id: '2026-09-28-processing-stage-counters',
    date: '2026-09-28',
    title: 'Follow each stage of image processing',
    blurb: 'Concept captions, text detection and face analysis now show progress while they run, including reused face measurements. Text and watermark cleanup show separate preparation, processing and saving counters, so a prepared batch no longer looks finished.',
  },
  {
    id: '2026-09-28-training-progress-dataset-kind',
    date: '2026-09-28',
    title: 'Keep image and video training status separate',
    blurb: 'An image dataset no longer appears to be training when a video dataset with the same number is running.',
  },
  {
    id: '2026-09-28-joycaption-live-progress',
    date: '2026-09-28',
    title: 'Follow JoyCaption progress as images finish',
    blurb: 'Image Bank and dataset caption counters now advance while JoyCaption is working, instead of staying at zero until the whole batch finishes.',
  },
  {
    id: '2026-09-27-python-picker-close',
    date: '2026-09-27',
    title: 'Close the Python picker without making a selection',
    blurb: 'The Python picker in Setup and Bank now keeps its close button visible above the scrolling list. You can also press Escape or click outside to dismiss it. Thanks to kennhardy for reporting this.',
    to: '/setup?step=quality',
  },
  {
    id: '2026-09-27-mobile-touch-controls', date: '2026-09-27',
    title: 'Use Touch Controls',
    blurb: 'Crop handles and grid controls have larger touch areas. The mobile menu supports Escape and focus recovery. Settings can reveal newly typed secrets and explain manual copying when clipboard access is unavailable.',
    to: '/datasets?section=images',
  },
  {
    id: '2026-09-27-mobile-import-recovery', date: '2026-09-27',
    title: 'Recover Photo Imports',
    blurb: 'Pending originals stay in this browser until each file finishes. Reload and choose Resume after an interruption. Server receipts prevent repeated requests from importing the same upload twice. Pause or cancel from the progress panel.',
    to: '/datasets?section=add&panel=import',
  },
  {
    id: '2026-09-27-mobile-image-formats', date: '2026-09-27',
    title: 'Check Phone Formats',
    blurb: 'Photo imports identify unsupported files before upload. HEIC and HEIF files need JPEG or PNG copies first. Supported photos in the same selection can continue.',
    to: '/datasets?section=add&panel=import',
  },
  {
    id: '2026-09-27-mobile-folder-browser', date: '2026-09-27',
    title: 'Browse Host Drives',
    blurb: 'Dataset folder imports now use an in-app browser. Choose a drive visible to the LDS host, filter folders or paste a path without opening a desktop dialog.',
    to: '/datasets?section=export&panel=import',
  },
  {
    id: '2026-09-27-mobile-dataset-guidance', date: '2026-09-27',
    title: 'Follow Dataset Progress',
    blurb: 'All three dataset kinds have a next-step guide and mobile progress view. Imported photos need no generation reference. Imports come first in Add Images, with generation in its own disclosure. Head cropping is now opt-in.',
    to: '/datasets',
  },
  {
    id: '2026-09-27-mobile-caption-drafts', date: '2026-09-27',
    title: 'Keep Caption Drafts',
    blurb: 'The expanded Bank and Dataset editor recovers local drafts after reload. Closing an edited caption offers Save, Discard or Keep Editing. If the saved caption changed, review it before restoring the old draft.',
    to: '/datasets?section=captions',
  },
  {
    id: '2026-09-23-zzzzzzzz-plugin-engine-settings-save',
    date: '2026-09-23',
    title: 'Save your enabled image engines from plugin settings',
    blurb: 'Engine checkboxes now show your saved selection and save alongside API keys and model choices without an ownership error. Changing a plugin\'s engines preserves your other engine selections.',
  },
  {
    id: '2026-09-23-zzzzzzz-studio-node-repair',
    date: '2026-09-23',
    title: 'Resolve missing ComfyUI nodes from your test setup',
    blurb: 'Studio and model settings now offer installation-specific repair steps, direct ComfyUI links and a fresh node check. Missing nodes stay visible even when all model files are present, and your prompt and checkpoint choices survive the repair.',
    to: '/studio',
  },
  {
    id: '2026-09-23-video-reference-text-writer',
    date: '2026-09-23',
    title: 'Auto and Enrich reach your chosen motion writer',
    blurb: 'Reference prompts can now continue from JoyCaption to Ollama without a server error. Text generation also keeps the selected local provider when settings change during a request.',
    to: '/studio',
  },
  {
    id: '2026-09-23-zzzzzz-studio-model-downloads',
    date: '2026-09-23',
    title: 'Download missing test models without leaving Studio',
    blurb: 'Missing Qwen-Image 2.1, FLUX.1 or Anima files now come with download buttons, file sizes and progress. LDS installs them in the correct folders and refreshes the model list while keeping your prompt and checkpoints.',
    to: '/studio',
  },
  {
    id: '2026-09-23-generation-preset-library',
    date: '2026-09-23',
    title: 'Keep every named LoRA preset',
    blurb: 'Klein and Krea settings let you save and duplicate more than twelve named presets. Every preset stays available in generation selectors instead of being silently dropped.',
    to: '/settings/engines',
  },
  {
    id: '2026-09-23-zzzzz-test-every-image-family',
    date: '2026-09-23',
    title: 'Test and compare every image LoRA family',
    blurb: 'Generate test images with FLUX.1, Anima and Qwen-Image 2.1 alongside Z-Image, SDXL, Krea 2 and FLUX.2 Klein. Compare checkpoints or blend compatible LoRAs with family-specific models, defaults and negative prompts where supported.',
    to: '/studio',
  },
  {
    id: '2026-09-23-zzzzz-joycaption-video-enrich',
    date: '2026-09-23',
    title: 'Use Auto and Enrich with JoyCaption again',
    blurb: 'Using JoyCaption to read a reference image no longer makes Auto or Enrich fail with a server error. If the image reader fails or times out, the Video plugin can show the reason.',
  },
  {
    id: '2026-09-23-zzzz-mobile-plugin-navigation',
    date: '2026-09-23',
    title: 'Reach every plugin from your phone',
    blurb: 'The mobile navigation menu now scrolls within the screen, so Plugins, Settings and other entries stay reachable even with many plugins enabled.',
    to: '/plugins',
  },
  {
    id: '2026-09-23-zzz-qwen-image-21-training',
    date: '2026-09-23',
    title: 'Train Qwen-Image 2.1 LoRAs',
    blurb: 'Choose Qwen-Image 2.1 for image-and-caption datasets, with its own training recipe and checkpoint folder. Train locally with an up-to-date AI Toolkit, or use Cloud Training with its dedicated pod image. Image-edit pairs and RGBA datasets are not available for this family.',
    to: '/datasets',
  },
  {
    id: '2026-09-23-zz-plugin-update-all', date: '2026-09-23',
    title: 'Update all your plugins with one restart',
    blurb: 'Use Update all to review available updates together, including connected private catalogs. Confirm once to download, prepare and restart automatically when your launcher supports it. Disabled plugins stay disabled. A retained cloud pod no longer blocks a restart that keeps its plugin enabled.',
    to: '/plugins?filter=updates',
  },
  {
    id: '2026-09-23-studio-resume-feedback',
    date: '2026-09-23',
    title: 'A clear answer when Resume cannot start',
    blurb: 'Canvas and Studio now show why a run could not resume and keep its saved settings ready to retry. Generation checks use a small ComfyUI status request and distinguish a slow server from an unreachable one.',
  },
  {
    id: '2026-09-22-zzzzzzz-plugin-restart-session',
    date: '2026-09-22',
    title: 'Apply plugin changes without a session-token interruption',
    blurb: 'Keeping another local app or LDS instance open no longer disrupts your session. Apply and restart automatically recovers the correct session token without asking you to refresh the page.',
    to: '/plugins',
  },
  {
    id: '2026-09-22-zzzzzzz-fast-tool-detection',
    date: '2026-09-22',
    title: 'Find ComfyUI and ai-toolkit sooner after a restart',
    blurb: 'LDS checks your configured ComfyUI server and ai-toolkit folder immediately, while optional tools finish their checks in the background. Training and Studio become visible as soon as their tools are found, and checking ComfyUI no longer downloads its entire generation history.',
  },
  {
    id: '2026-09-22-zzzzzzz-english-diagnostics',
    date: '2026-09-22',
    title: 'Read consistent English diagnostics throughout LDS',
    blurb: 'Remaining French messages are now in English, including scraping and training diagnostics and public plugin messages.',
  },
  {
    id: '2026-09-22-zzzzzz-private-lds-plugin-updates',
    date: '2026-09-22',
    title: 'Receive updates for your private LDS plugins',
    blurb: 'Trusted private catalogs can now update previously installed LDS plugins alongside the public catalog. Keep using your usual launcher.',
    to: '/plugins',
  },
  {
    id: '2026-09-22-zzzzzz-checkpoint-graph-refresh',
    date: '2026-09-22',
    title: 'Find your saved LoRAs without waiting for training setup',
    blurb: 'Checkpoints load using the dataset’s saved family, base and variant while training tools are still being detected. Refresh checkpoints also reloads the visible graph, and an older response can no longer hide newer results.',
    to: '/datasets?section=checkpoints',
  },
  {
    id: '2026-09-22-zzzzz-plugin-restart-without-comfyui',
    date: '2026-09-22',
    title: 'Apply plugin changes even when ComfyUI is offline',
    blurb: 'ComfyUI connection and queue checks now show a warning while LDS restarts. Tasks still running in LDS remain protected.',
    to: '/plugins',
  },
  {
    id: '2026-09-22-private-plugin-updates',
    date: '2026-09-22',
    title: 'Update private plugins alongside your public plugins',
    blurb: 'Configured private catalogs can offer signed updates for their approved plugins while the public catalog remains available. Install from a ZIP is also available at the top of Plugins.',
    to: '/plugins',
  },
  {
    id: '2026-09-22-zzzz-plugin-update-button',
    date: '2026-09-22',
    title: 'Spot plugin updates immediately',
    blurb: 'An orange Update button now sits beside the available version at the top of each plugin card. Review the change before confirming installation.',
    to: '/plugins',
  },
  {
    id: '2026-09-22-zzz-plugin-columns',
    date: '2026-09-22',
    title: 'See more plugins at a glance',
    blurb: 'The plugin catalog uses up to four columns on wide screens and adapts to three, two or one as the window gets narrower.',
    to: '/plugins',
  },
  {
    id: '2026-09-22-zzz-local-llm-model-lists',
    date: '2026-09-22',
    title: 'Choose a detected Ollama or LM Studio model',
    blurb: 'Settings now lists the models seen by each local server instead of asking you to type a name. Refresh after downloading a model. Your existing choice is preserved if the server is offline, and LM Studio still offers automatic selection.',
    to: '/settings/local-tools?focus=ollama-vision-model',
  },
  {
    id: '2026-09-22-zz-unified-plugins',
    date: '2026-09-22',
    title: 'Discover and manage plugins in one place',
    blurb: 'Browse all plugins, filter installed tools or available updates, and open, configure or turn plugins on and off from the same cards. Plugins installed outside the store stay in the list, even when the catalog is offline.',
    to: '/plugins',
  },
  {
    id: '2026-09-22-zz-processing-network-timeouts',
    date: '2026-09-22',
    title: 'Give repairs and slow hardware more time',
    blurb: 'Settings → Local tools → Time limits now controls the five-minute Klein repair limit, Bank upscaling waits, and processing and network timeout multipliers. All defaults stay the same. Longer repair limits also reach the generation worker.',
    to: '/settings/local-tools?focus=klein-repair-timeout',
  },
  {
    id: '2026-09-22-z-plugin-manager-cards',
    date: '2026-09-22',
    title: 'Find your way around installed plugins',
    blurb: 'Each plugin has its own card with a clear name, status and grouped actions. Expand details when you need them. Store cards keep plugin names above their previews and retry screenshots when the catalog refreshes.',
    to: '/plugins?tab=installed',
  },
  {
    id: '2026-09-22-working-plugin-tool-installs',
    date: '2026-09-22',
    title: 'Prepare plugin tools without a dependency error',
    blurb: 'Fixed the “Constraints cannot have extras” error when preparing plugin tools. LDS keeps its required dependency versions while installing the selected tools. Retry the failed component from the plugin settings.',
  },
  {
    id: '2026-09-22-video-lora-collapse',
    date: '2026-09-22',
    title: 'Fold the video LoRA list whenever you need more room',
    blurb: 'Use Collapse to close the LoRA list without changing your selection. The selected LoRA and its strength stay visible; Change opens the list again.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-22-long-local-generation',
    date: '2026-09-22',
    title: 'Queue local generations for an unattended run',
    blurb: 'Klein and Krea can now queue up to 1,000 unfinished images per dataset by default, with a configurable limit in Settings → Local tools → ComfyUI. The shot multiplier now goes up to 20. Images still run one at a time, and API runs keep their separate limit. Thanks to lucasofff for requesting longer overnight runs.',
    to: '/settings/local-tools',
  },
  {
    id: '2026-09-22-comfyui-generation-time-limit',
    date: '2026-09-22',
    title: 'Give slow ComfyUI generations more time',
    blurb: 'Settings → Local tools → ComfyUI now lets you increase the 15-minute generation time limit, or set it to 0 for unlimited waiting. Stop controls and worker health checks stay active. Thanks to unteins for reporting the interruption on slow machines.',
    to: '/settings/local-tools',
  },
  {
    id: '2026-09-22-install-selected-plugins',
    date: '2026-09-22',
    title: 'Install several plugins with one restart',
    blurb: 'Select the plugins you want in the Store, review their shared plan and confirm once. LDS verifies the whole selection before preparing it, then applies all changes in one restart. Thanks to _nofaceman for reporting the repeated restarts in Docker.',
    to: '/plugins',
  },
  {
    id: '2026-09-21-docker-v2-plugins',
    date: '2026-09-21',
    title: 'Install V2 plugins in Docker',
    blurb: 'Docker images now include the public plugin Store configuration. GPU installs can apply plugin changes by restarting only LDS, and update instructions follow your Docker setup. The Docker updater also follows the maintained V2 branch. Thanks to _nofaceman for reporting the missing catalog.',
  },
  {
    id: '2026-09-20-v2-local-fork',
    date: '2026-09-20',
    title: 'Local Tools, Migrated',
    blurb: 'Video, Canvas, image improvement and the other local tools now load through the plugin system. The fork keeps local training, owned-machine routing, existing Help and your saved settings. Its reviewed plugins update with the application.',
    to: '/plugins',
  },
  {
    id: '2026-09-20-plugin-install-review-focus',
      date: '2026-09-20',
      title: 'Plugin installation review stays in view',
      blurb: 'Installing a plugin from lower in the catalog now brings its review panel into view and moves keyboard focus there, so the confirmation step is easy to find. Thanks to @strichinina for reporting and diagnosing this in #70.',
    },
  {
    id: '2026-09-16-video-weights-in-subfolders',
    date: '2026-09-16',
    title: 'The Video Studio finds its models when you keep them in folders',
    blurb:
      'Anyone holding several model families keeps them in folders rather than one flat pile, '
      + 'and ComfyUI loads them from there quite happily. The Video Studio only looked at the top '
      + 'of each model folder, so a base model one directory down read as missing · and it offered '
      + 'to download a 19 GB file that was already on the disk. It now looks the same way ComfyUI '
      + 'does, subfolders included.',
    to: '/settings/engines',
  },

  {
    id: '2026-09-14-bank-score-retry-errors',
      date: '2026-09-14',
      title: 'Bank scoring recovers from failed images',
      blurb: 'Run Score again to retry failed images while keeping successful cached work. '
        + 'A failing aesthetic or NSFW scorer now preserves the CLIP index and the other scores. '
        + 'Failed images are reported clearly, and an empty semantic index no longer looks like '
        + 'an incomplete installation. Reported by perv0839 (Discord).',
      to: '/bank',
    },
  {
    id: '2026-09-14-v2-choose-your-plugins',
      date: '2026-09-14',
      title: 'Start with the LDS core and add the plugins you need',
      blurb: 'V2 separates the core setup from optional features. Start importing and organising '
        + 'datasets, then choose plugins from the Store. Each plugin brings its own screens, '
        + 'settings and preparation steps, including required ComfyUI custom nodes. '
        + 'Plugin updates are listed with their plugin; this feed covers the LDS core.',
      to: '/plugins',
    },
  {
    id: '2026-09-15-bank-python-calculation-check',
      date: '2026-09-15',
      title: 'Recover Bank scoring when a detected GPU Python fails',
      blurb: 'Manage Score and SigLIP 2 Python from Bank ▸ Passes even when CUDA is detected. '
        + 'See the Python actually used, explicitly select the managed environment after a repair, '
        + 'and test a small calculation before starting a long pass. CUDA detection no longer '
        + 'claims that calculations are verified. Reported by perv0839 (Discord).',
      to: '/bank',
    },
  {
    id: '2026-09-15-git-update-banner',
      date: '2026-09-15',
      title: 'Git updates: one consistent answer',
      blurb: 'The banner, navigation badge and Settings now check the same update source. Git installations follow their configured branch, and checking an up-to-date branch clears an outdated banner.',
      to: '/settings/maintenance',
    },
  {
    id: '2026-09-15-studio-lower-step-counts',
      date: '2026-09-15',
      title: 'Image Studio: try fewer steps with compact controls',
      blurb: 'Try 1-5 sampling steps alongside the existing presets. Three choices stay visible; use − and + to browse lower or higher values. Your selected step counts stay listed, including in comparison and blend runs.',
      to: '/studio',
    },
  {
    id: '2026-09-19-caption-lab-dataset-prompt',
      date: '2026-09-19',
      title: 'Caption Lab uses your dataset’s caption prompt',
      blurb: 'The Lab now starts with your saved caption method and uses the same character, style or concept base prompt as the dataset pass, including appearance rules and extra instructions. Expand “Prompt sent” to inspect each result’s instructions. Concept previews show the initial caption; the batch’s later refinement and omission passes are indicated separately. Thanks to adamslowe for reporting the mismatch (#68).',
      to: '/datasets?section=captions&panel=lab',
    },
  {
    id: '2026-09-19-installed-plugin-compatibility',
      date: '2026-09-19',
      title: 'Keep your installed plugins when updating V2',
      blurb: 'The public V2 now supports the shared interfaces used by newer installed plugins, including Video reference frames. Existing plugin installations and their saved data stay in place.',
    },
  {
    id: '2026-09-19-plugin-installation-unlock',
      date: '2026-09-19',
      title: 'A clear way to unlock plugin installation',
      blurb: 'The plugin store now explains restricted installation and guides you through local access or an admin token for another computer. Locked install buttons lead to the unlock form, and an incorrect token gets a clear explanation. Thanks to lucasofff for reporting the confusing grey buttons.',
      to: '/plugins',
    },
  {
    id: '2026-09-16-models-across-drives',
    date: '2026-09-16',
    title: 'Models spread across drives are found where they are, and never copied',
    blurb:
      'A collection too big for one disk is usually held together by links · a models folder '
      + 'pointing somewhere else, or a single family folder sent to another drive. Pick a file '
      + 'that way and the picker offered it, then the engine card called it unreachable and '
      + 'quietly hardlinked the weights into an lds-pinned/ folder to reach them · free on one '
      + 'drive, a real multi-GB copy across two. Now the file is recognised where it already '
      + 'sits, so the pin simply works. A file genuinely outside your model folders is named as '
      + 'such, with the folder to register; nothing is copied or moved on your behalf. Any '
      + 'lds-pinned/ folder left from before is safe to delete.',
    to: '/settings/engines',
  },
  {
    id: '2026-09-12-split-names-the-folder',
    date: '2026-09-12',
    title: 'One bank per subfolder now names each bank after the folder, with no parent prefix',
    blurb:
      'A split used to name every bank “parent / folder”, which filled the card with a word you '
      + 'already knew and kept two folders of the same subject apart. Now the bank is simply called '
      + 'the folder · so the same name under two different roots shares one card, combined counts '
      + 'and one queue action. The loose-files bank still carries its parent, so unrelated ones '
      + 'never merge. Rename any bank with ✎ to group or ungroup it by hand.',
    to: '/bank',
  },
  {
    id: '2026-09-12-one-folder-one-bank',
    date: '2026-09-12',
    title: 'Add a folder you already banked and it refreshes that bank, instead of making a second one',
    blurb:
      'Adding the same folder twice used to build two banks over the same images, and every score '
      + 'and keep/reject decision lived in only one of them. Now the folder you already banked is '
      + 'recognised · junction, symlink or a different spelling · and refreshed instead, picking up '
      + 'whatever appeared since. Splitting a parent per subfolder does the same, so the folders you '
      + 'added one at a time come back as themselves rather than as empty twins. Video banks too.',
    to: '/bank',
  },
  {
    id: '2026-09-07-training-speed-levers',
    date: '2026-09-07',
    title: 'Trade memory back for time: batch size, quantisation backend, checkpointing and compile',
    blurb:
      'Local training was tuned to FIT · a 12B model in 24 GB · and four of those choices were '
      + 'frozen where you could not reach them. Advanced options gains a Speed group: train 2 or 4 '
      + 'images per step, switch gradient checkpointing off, pick the quantisation backend (the '
      + 'default saves memory but cannot go faster; convrot8 quantises the activations too and does '
      + 'the maths in int8), and try compiling the model. Defaults are unchanged, and each control '
      + 'says what it costs.',
    to: '/datasets?section=training',
  },
  {
    // Same-day ids sort the feed (date, then id): 'zzzzz' keeps this one above
    // the day's earlier entries, so the badge counts it (2026-09-06).
    id: '2026-09-06-zzzzz-comfyui-interrupt-second-press',
    date: '2026-09-06',
    title: 'Cancel stops the render, and 🧹 Free memory has a second press instead of a wall',
    blurb:
      'Cancelling a clip ComfyUI is already rendering now asks ComfyUI to stop it, '
      + 'instead of waiting for the render to end on its own · a render that pages '
      + 'can take a minute or two to notice. Free memory still refuses while a render '
      + 'of LDS’s own is on the card, but it says so and the same button pressed again '
      + 'within a minute interrupts that render (it is dropped) and frees the memory. '
      + 'A training and a job that is not LDS’s keep their protection.',
    to: '/canvas',
  },
  {
    id: '2026-09-06-zzzz-video-prompt-survives-reload',
    date: '2026-09-06',
    title: 'The motion you typed survives a page reload',
    blurb:
      'In the video studio, the Motion field comes back as you left it after a '
      + 'refresh or a trip to another page, in every mode. It is kept in this '
      + 'browser as you type; clearing the field clears it.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-05-zzz-video-reuse-reliability',
    date: '2026-09-05',
    title: 'Keep your clip settings when you reuse or finish a video',
    blurb: 'Reuse keeps the canvas shape of text-to-video clips, and Smooth and Neural rendering preserve the selected accelerator. Last-frame extraction also recovers cleanly if an export is interrupted.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-05-zzz-small-screen-video-controls',
    date: '2026-09-05',
    title: 'Reach video graph actions on a small screen',
    blurb: 'Checkpoint menus stay inside the screen and offer comfortable touch targets. Long render-option labels wrap so you can read the whole setting.',
    to: '/datasets',
  },
  {
    id: '2026-09-05-zzz-comfyui-input-check',
    date: '2026-09-05',
    title: 'Know when ComfyUI cannot see the image you selected',
    blurb: 'A mismatched input folder is caught before a render starts, with an explanation of which folder needs checking instead of an unexplained generation error.',
  },
  {
    id: '2026-09-05-zzz-cancelled-reads',
    date: '2026-09-05',
    title: 'Closing a picker no longer looks like a lost connection',
    blurb: 'A cancelled read no longer triggers the offline banner or a connection-error notification.',
  },
  {
    id: '2026-09-05-zz-setup-scan-startup',
    date: '2026-09-05',
    title: 'Spend less time waiting for the Setup scan',
    blurb: 'Setup checks your installed tools sooner after an app restart. Opening it reuses the current machine scan; Re-scan still checks again when you need it.',
    to: '/setup',
  },
  {
    id: '2026-09-05-setup-adopts-comfyui-input-folder',
    date: '2026-09-05',
    title: "Setup points you at the input folder ComfyUI really reads",
    blurb: "If your ComfyUI keeps its input folder somewhere else (Comfy Desktop's shared folder, a --input-directory launch), the Setup wizard's ComfyUI card now says so and offers that folder in one click, instead of leaving the fix inside an Advanced fold of Settings. Reported on GitHub (#64).",
    to: '/setup?step=comfyui',
  },
  {
    id: '2026-09-04-zzzzzzzz-workspace-header-refresh',
    date: '2026-09-04',
    title: 'Find your workspace at a glance',
    blurb: 'The header now separates workspace navigation from machine readings and tools, with matching icons, a clearer active tab and more readable resource values. Gallery no longer carries a Beta badge.',
  },
  {
    id: '2026-09-04-zzzzz-no-setup-detour-after-a-dropped-request',
    date: '2026-09-04',
    title: 'Coming back to the app no longer lands you on Setup when a request dropped on the way',
    blurb:
      'Opening the app again on a phone · after a video had rendered, say · '
      + 'sometimes showed the Setup wizard as if the machine had never been '
      + 'configured. It had: the first two requests of the page load had been '
      + 'dropped by a link that was reconnecting, and “I could not ask” was '
      + 'being read as “never set up”. A dropped request is now retried once '
      + 'and otherwise ignored; only the server’s own answer can open the '
      + 'wizard, and an install it has already seen working is never bounced.',
  },
  {
    id: '2026-09-04-per-picture-prompts-in-one-pass',
    date: '2026-09-04',
    title: 'Writing a prompt per picture no longer reloads the video model between each one',
    blurb:
      '✨ Written per picture asked the vision model once per picture · and every '
      + 'one of those asks makes ComfyUI let go of its models, so the next clip '
      + 'reloaded MiniMax H3, tens of gigabytes, once per picture. A twelve-frame '
      + 'strip paid that eleven times over for nothing. The prompts are now all '
      + 'written in a single hold of the GPU, before the first clip is queued: '
      + 'the model comes back once. Same screen, same fallbacks, same notices · '
      + 'the batch is simply not spending its time swapping weights any more.',
    to: '/studio',
  },
  {
    // Same-day ids sort the feed (date, then id): an id below the day's
    // others never reaches the top, and the badge counts nothing new.
    id: '2026-09-03-what-each-capability-unlocks',
    date: '2026-09-03',
    title: 'Capabilities: every row says what it unlocks · and the Video lane’s three doors are counted',
    blurb:
      'Settings ▸ Overview (and the wizard’s last screen) put one line under '
      + 'each capability saying what it does · "Test Studio (images)" is where '
      + 'test images are generated with a LoRA, "Video Test Studio" tests one '
      + 'in motion. Three rows join the count: ✨ DLSS 5 neural rendering, '
      + '↗ Smooth (frame interpolation) and the 🔴 Live lane · each its own '
      + 'install, each shown not-ready with its door instead of hiding behind '
      + 'a green video row.',
    to: '/settings/overview',
  },
  {
    id: '2026-09-03-video-test-studio-prompts-per-picture',
    date: '2026-09-03',
    title: 'A batch of pictures, one prompt each',
    blurb:
      'With several start frames in the strip, the Video Test Studio now asks '
      + 'which prompt the batch runs: the same motion for every picture (as '
      + 'before, the comparison that says something about the LoRA), or one '
      + 'written by ✨ per picture · your motion enriched with each frame, or '
      + 'a proposal from the frame alone · written before anything is queued.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-03-video-test-studio-continue-from-last-frame',
    date: '2026-09-03',
    title: 'Continue a clip from its last frame · and get one video',
    blurb:
      'A ⏭ Continue button on every finished clip of the Video Test Studio: '
      + 'its last frame becomes the next start frame, you write the next '
      + 'motion, and the render lands joined behind the clip it continues · '
      + 'one video, that clip then the new one, the cut frame dropped and the '
      + 'sound kept in step (a smoothed clip has none: its side is padded with '
      + 'silence, the new part keeps its own). Continue the result again and '
      + 'the chain grows.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-03-video-accelerations',
    date: '2026-09-03',
    title: 'Pick your video acceleration among the arena’s top three',
    blurb:
      'The Video Test Studio’s Turbo box is now a choice: larryvrh’s Turbo v4 '
      + '(as before), Plaguekind’s Parasyte Turbo or silveroxides’ DARE-TIES '
      + 'merge · the first three rows of the MiniMax-H3 acceleration arena, '
      + 'statistical ties at six steps. Each runs with the settings the arena '
      + 'verified; Setup downloads the two new LoRAs, and a clip remembers '
      + 'which one made it.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-03-video-run-graph-and-previews',
    date: '2026-09-03',
    title: 'A video set draws its runs as a graph, with the training samples on each save',
    blurb:
      'The Checkpoints & LoRAs section of a video set now opens on the same run graph '
      + 'an image dataset has: one card per run, this PC or a rented pod, a pill per '
      + 'save, and a curve from the exact step a continuation resumed from. A save that '
      + 'training rendered a sample for shows its still · click it to play the clip, '
      + 'one prompt after another · and every verb (download, deploy, continue, delete) '
      + 'is one click away on the pill, the same as in the list below.',
    to: '/datasets',
  },
  {
    id: '2026-09-03-video-smooth-rate',
    date: '2026-09-03',
    title: 'Smooth asks which rate you want',
    blurb:
      'The ↗ Smooth button of the Video Test Studio opens a small window before '
      + 'it runs: 48, 72 or 96 fps for a 24 fps clip · ×2, ×3 or ×4, because the '
      + 'interpolator works by whole factors · with the frame count and the '
      + 'relative cost of each. It used to go straight to 48.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-03-video-quick-prompts',
    date: '2026-09-03',
    title: 'Pick a video prompt instead of writing one',
    blurb:
      'A ⚡ row of preset chips now sits under the Video Test Studio’s Motion '
      + 'field: Scenarios, Multi-Shot, Timeline, Camera, Audio, Voice and Visual '
      + 'Style, written in H3’s own prompt format. They stack rather than '
      + 'replace · take a scenario, add a camera move, add an audio bed, and each '
      + 'one lands on its own line under what you already wrote. In a text-only '
      + 'clip the presets drop their reference to a start frame, because there '
      + 'is not one.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-03-video-live-channel',
    date: '2026-09-03',
    title: 'Live: your video LoRA as a channel that never stops (experimental)',
    blurb:
      'A third tab in the Test Studio. Write a few scenes, pick the LoRA, '
      + 'press Start: clips render back to back and land in a stream you watch '
      + 'in the tab or in VLC on any machine of your network. Playback is '
      + 'retimed to what your card actually sustains · the rail says how many '
      + 'seconds a clip renders in, how many it plays for, and whether the '
      + 'channel is keeping up. Shape borrowed from FastH3 Live, an open-source '
      + 'endless AI channel on the same engine; the pipeline is your own.',
    to: '/studio?lane=live',
  },
  {
    id: '2026-09-03-compare-export',
    date: '2026-09-03',
    title: 'Save a before/after comparison as one video',
    blurb:
      'The ⇔ comparison has an ⬇ Export button: the original and its neural '
      + 'render are encoded into ONE mp4, side by side and labelled, so a '
      + 'before/after can be shown to somebody who does not have the app · on a '
      + 'rendered clip of a training set and on a render in the Test Studio '
      + 'alike. The exported file starts with no metadata at all, because a '
      + 'clip out of the studio carries the whole generation workflow · prompts '
      + 'and folder paths included · in a tag nothing displays.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-03-video-studio-render-time',
    date: '2026-09-03',
    title: 'Every clip in the Video Test Studio says how long it took to render',
    blurb:
      'The card of a finished clip now reads "rendered in 24 s" · or "5 min '
      + '48 s" · the time from the moment the queue took the job to the moment '
      + 'the clip landed, model loading included. It is the number that tells '
      + 'a good run from a machine that is swapping: the same clip, same card, '
      + 'same evening, took five minutes with one launch flag and twenty-five '
      + 'seconds with another.',
  },
  {
    id: '2026-09-02-video-studio-start-frame-batch',
    date: '2026-09-02',
    title: 'Test a video LoRA on several start frames in one click',
    blurb:
      'The Test Studio’s start frame is now a strip: pick several pictures '
      + '(several files at once, or tiles from a bank, the Gallery or a training '
      + 'set) and Generate queues one clip per frame on the same seed and the '
      + 'same prompt · ✨ Enrich rewrites it once, for the first clip · so the '
      + 'clips differ by their picture and nothing else. Each frame has its ✕, '
      + 'the button says how many clips a click queues, and dropping a file '
      + 'onto the picker works again.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-02-video-studio-fast-disk',
    date: '2026-09-02',
    title: 'Video clips in seconds instead of minutes on machines whose RAM cannot hold the H3 weights',
    blurb:
      'The Video Test Studio loads about 43 GB of weights, and ComfyUI keeps a '
      + 'copy of everything it offloads in system RAM · on a 48 GB machine a '
      + '56-frame clip took five to six minutes, nearly all of it swapping '
      + 'models. ComfyUI started from the Setup screen now runs with '
      + '--fast-disk, which reads the weights from disk instead: the same clip '
      + 'takes 20 to 30 seconds. When ComfyUI was started some other way, the '
      + 'Studio says so and names the flag to add · or the one to drop, when a '
      + 'launcher still switches the dynamic loader off.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-02-video-neural-render',
    date: '2026-09-02',
    title: 'Re-render video clips with DLSS 5 Neural Rendering',
    blurb:
      'A Neural render button on the clips of a video dataset and on the finished '
      + 'clips of the Test Studio runs the NVIDIA DLSS 5 model over them: skin, hair '
      + 'and fabric gain structure the source only implied. In a dataset the render '
      + 'replaces the clip and the original is kept (Restore); in the studio it is a '
      + 'new clip to compare. A ⇔ Compare button plays the original and the render '
      + 'side by side, in step, with a 1:1 zoom. Strength, passes and a 2× working size '
      + 'push the effect well past the model\'s default. Windows + NVIDIA only; Setup '
      + 'installs the bridge, you bring the model file.',
    to: '/datasets',
  },
  {
    id: '2026-09-02-video-studio-preview-size',
    date: '2026-09-02',
    title: 'A Preview size slider in the Video Test Studio’s start frame picker',
    blurb:
      'The Bank and Gallery tabs showed their pictures at one small size, '
      + 'and a face in a tile that small is a smudge. A 🔍 slider '
      + 'above the grid now enlarges the tiles more than three times over · one size for '
      + 'the three tabs, remembered by your browser · so the frame is chosen '
      + 'by eye, not by file name.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-02-video-studio-active-state-painted',
    date: '2026-09-02',
    title: 'The Video Test Studio shows which tab, mode, LoRA and lane are active',
    blurb:
      'The start frame tabs, the image/text toggle, the chosen LoRA and '
      + 'presets, the selected take and the Images/Video switch were styled '
      + 'with a colour the theme never defined, so their active state never '
      + 'showed. They take the app’s amber now, like every other picker.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-02-video-studio-dataset-clip-posters',
    date: '2026-09-02',
    title: 'Dataset clip in the Video Test Studio shows its clips as pictures · and works',
    blurb:
      'The start frame picker’s Dataset clip tab listed the clips of a '
      + 'training set as a column of file names that a set of any size '
      + 'squashed into unreadable slivers. It is a grid of posters now, the '
      + 'same frame the training set’s own page shows for each clip, with '
      + 'the file name under it · pick the shot by eye, and the picked frame '
      + 'appears beside “Ready” instead of a blank icon.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-09-02-comparison-prompt-batch',
    date: '2026-09-02',
    title: 'The multi-LoRA comparison can replay a batch of prompts too',
    blurb:
      'Ticking several prompts to replay them in one run worked in the Test '
      + 'Studio and on the canvas, and did nothing at all on the comparison '
      + 'screen · its launch simply never carried them. It does now, so saved '
      + 'prompts, 🎬 scenes and 🌐 Civitai picks all build a batch there as '
      + 'well: one image set per prompt, across every LoRA you are comparing, '
      + 'same seed and settings. The cost counter multiplies by the batch '
      + 'before you launch instead of surprising you afterwards.',
    to: '/studio',
  },
  {
    id: '2026-09-02-free-memory-button',
    date: '2026-09-02',
    title: 'A 🧹 button beside the machine-load numbers gives the RAM back',
    blurb:
      'ComfyUI keeps every model of the day cached in RAM after it leaves the '
      + 'card (measured: 34 GB on an idle ComfyUI), and the vision model stays '
      + 'warm for captioning · neither returns it by itself. 🧹 next to the '
      + 'CPU · GPU · VRAM · RAM readout (top bar and Canvas toolbar) unloads '
      + 'both and re-reads the machine; the toast says what actually came back. '
      + 'Refused while something is rendering or training, and a model another '
      + 'tool loaded is never touched.',
    to: '/canvas',
  },
  {
    id: '2026-09-02-civitai-prompts-in-the-batch',
    date: '2026-09-02',
    title: 'Tick several Civitai prompts straight into the batch',
    blurb:
      'In the 🌐 Civitai browser every prompt-bearing card now has a ☐ Batch '
      + 'box: tick as many as you like without leaving the browser, and the '
      + 'next Run test replays them all · one pass per prompt, same checkpoints, '
      + 'same settings, same seed, alongside the saved prompts you ticked. The '
      + 'count shows under the prompt field and on the 🌐 button; ⤵ Use prompt '
      + 'still drops a single one into the field. On the Test Studio and the '
      + 'board’s 🎨 Generate alike.',
    to: '/studio',
  },
  {
    id: '2026-09-02-video-checkpoints-and-loras',
    date: '2026-09-02',
    title: 'A video set gets its Checkpoints & LoRAs section · deploy, clear, step by step',
    blurb:
      'Every save a video training brought back now has its own section in the '
      + 'video workspace, listed by step so both experts of a Wan 2.2 pair travel '
      + 'together. Each step offers what an image dataset’s does: ⬇ download, '
      + '📦 deploy into ComfyUI’s loras folder (the Video Test Studio lists it as '
      + 'deployed right away), ⏏ undeploy, and 🗑 delete · to the app’s Trash, '
      + 'recoverable. A Studio section opens the Video tab of the Test Studio '
      + 'next door.',
    to: '/datasets',
  },
  {
    id: '2026-09-02-fence-one-click-one-answer',
    date: '2026-09-02',
    title: 'A click that waited for a busy local model runs once · and the notice names your server',
    blurb:
      'When another tool held your local model, LDS waited and replayed the click '
      + 'the moment it was free · and kept that replay armed after you had already '
      + 'clicked again, so ✨ Enhance could write two answers into the field, or '
      + 'report one failure twice. One click is one answer now, on every surface '
      + 'the fence guards · and an answer that arrives after you moved on (a new '
      + 'frame, another mode or length, a newer click) is set aside, never '
      + 'written into the field you are now looking at; the ✨ writers say so '
      + 'with a note. And the notice names the server you actually run: on LM '
      + 'Studio it no longer sends you to look in Ollama.',
  },
  {
    id: '2026-09-02-krea-rebalance-and-enhancer-retired',
    date: '2026-09-02',
    title: 'Krea grids start on a bare ComfyUI · the rebalance and the enhancer are gone',
    blurb:
      'The Krea Studio graph now uses core ComfyUI nodes only: nothing to install, '
      + 'and no more "custom node missing" at launch on a fresh setup. The NSFW / '
      + 'texture rebalance toggle is retired · measured at a fixed seed, x4 did not '
      + 'refine skin, it re-decided the whole picture (94% of pixels moved) · and so '
      + 'is the experimental Krea2T Enhancer, which nobody used. Cells rendered with '
      + 'either keep their record in the database; a resume renders them without.',
    to: '/studio',
  },
  {
    id: '2026-09-02-krea-hires-fix-and-finishing',
    date: '2026-09-02',
    title: 'A second pass for Krea, and a finishing touch after Upscale & improve',
    blurb:
      'Krea can now sample small and re-sample an upscaled latent · the model draws '
      + 'the detail instead of interpolating it. Set the default in Settings ▸ Image '
      + 'engines ▸ Krea 2, or pick it per run from the Studio\'s Sampling section. '
      + 'And ✨ Upscale & improve gets a finishing pass the app runs itself: put the '
      + 'source\'s colours back after a Klein pass, sharpen the finest detail, add a '
      + 'touch of film grain · nothing to install, all off until you turn them on. '
      + 'Sharpen and grain are also per run, in the Studio\'s Engine section.',
    to: '/settings/engines',
  },
  {
    id: '2026-09-01-video-dataset-workspace',
    date: '2026-09-01',
    title: 'Your video training sets finally have a screen of their own',
    blurb:
      'A video set used to be a card at the bottom of the library: a list of file '
      + 'names, one caption box each, and nothing else. Opening one now opens a full '
      + 'workspace · a grid of every clip with the rush and timecode it came from, a '
      + 'player you can step through with the arrow keys, a search, and caption tools '
      + 'that rewrite the .txt files in bulk. Same shape as an image dataset, because '
      + 'it is the same job.',
    to: '/datasets',
  },
  {
    id: '2026-09-01-remove-a-clip-from-a-video-set',
    date: '2026-09-01',
    title: 'Drop a bad clip without re-cutting the whole set',
    blurb:
      'The three-frame clip of somebody’s hand is only visible after the encode, and '
      + 'until now the only way out was deleting the dataset and promoting it again. '
      + 'Remove it from the set instead: its .mp4 and .txt go, and the bank keeps the '
      + 'shot, its bounds and every decision · so you can re-cut and promote it again '
      + 'with no triage to redo.',
    to: '/datasets',
  },
  {
    id: '2026-09-02-sliders-locked-against-mistaps',
    date: '2026-09-02',
    title: 'Dials no longer move when you scroll past them on a phone',
    blurb:
      'A slider claims the touch that merely crosses it, so scrolling the '
      + 'render rail with a thumb dragged whichever dial was under it · '
      + 'silently, and the next clip rendered on a length nobody chose. Every '
      + 'slider in the app now hands vertical swipes back to the page, and the '
      + 'Video Test Studio’s dials (steps, length, resolution, LoRA '
      + 'strength) carry the padlock the image side already had: locked by '
      + 'default, one tap to open, and each remembers whether you left it open.',
    to: '/studio',
  },
  {
    id: '2026-09-02-start-frame-clip-tab-fixed',
    date: '2026-09-02',
    title: 'Picking a start frame from a training clip no longer takes the page down',
    blurb:
      'In the Video Test Studio, opening the “Dataset clip” tab and choosing a '
      + 'training set blanked the screen: the clip list was read from the wrong '
      + 'field and a count arrived where the clips were meant to be. It lists '
      + 'them properly now, and says so plainly when a set holds none.',
    to: '/datasets',
  },
  {
    id: '2026-09-01-motion-auto-instructed',
    date: '2026-09-01',
    title: '✨ Auto obeys what you type, and you choose the model behind it',
    blurb:
      'Type what should happen · "make her jump twice", "slower" · and ✨ Auto '
      + 'follows it while keeping the people your start frame actually shows; '
      + 'leave the field empty and it proposes freely. ✨ Enrich picks the same '
      + 'two modes by itself. The ⚙ beside them opens the model window: the '
      + 'motion writer is its own setting, so tuning it never re-points your '
      + 'image passes.',
  },
  {
    id: '2026-09-01-motion-auto-and-enrich',
    date: '2026-09-01',
    title: 'The Motion field writes itself, in H3’s own words and paced to your clip',
    blurb:
      '✨ Auto reads your start frame and proposes the movement; ✨ Enrich '
      + 'rewrites what you wrote with more of the detail a sampler can use · '
      + 'both leave the text yours to edit. And a toggle enriches at launch, '
      + 'recording on the clip the prompt that actually ran. All three write '
      + 'the official three-field prompt the model was trained on, paced to '
      + 'the length you set (a 1 s clip and a 15 s one are no longer given the '
      + 'same beat), and · when there is a start frame · name it so the subject '
      + 'stays who it is; a prompt you typed yourself gets that first-frame line '
      + 'at launch, once. They go through the local model you already run for '
      + 'the image passes, or another one if you pick it under ⚙.',
  },
  {
    id: '2026-09-01-bank-improve-carries-the-dials',
    date: '2026-09-01',
    title: 'The bank’s ✨ improve shows the dials it obeys, instead of naming them',
    blurb:
      'Improving a whole bank ran on the same instruction, LoRA preset, '
      + 'strengths and output size as a dataset improve · and its launch window '
      + 'listed them as things to go and change in Settings. They are in the '
      + 'window now, exactly as in the dataset one, whenever Klein is the engine.',
    to: '/bank',
  },
  {
    id: '2026-09-01-saved-prompts-browser',
    date: '2026-09-01',
    title: 'Your saved prompts, big enough to recognise and searchable',
    blurb:
      'The list of prompts you have launched a test with was a wall of 32-pixel '
      + 'thumbnails showing the first thirty characters · and test prompts run '
      + 'to hundreds of characters that all start the same way, so most cards '
      + 'read alike and the picture that told them apart was too small to see. '
      + 'The strip now keeps the last few at a size you can actually read, and '
      + '📚 Browse all opens the whole history: search it by any words you '
      + 'remember, read each prompt in full, tick them for a batch, delete the '
      + 'ones you are done with. Same panel on the dataset Test Studio and on '
      + '“Generate from the board”.',
    to: '/studio',
  },
  {
    id: '2026-09-01-improve-panel-lora-strengths',
    date: '2026-09-01',
    title: 'Tune a preset’s LoRAs from the picture they apply to',
    blurb:
      'The ✨ Upscale & improve window named which LoRA preset it chains and '
      + 'then said nothing about what was in it, so the one number you actually '
      + 'change · how hard a LoRA pulls · still meant a trip to Settings. The '
      + 'window now lists the preset’s LoRAs with a slider each, saved as you '
      + 'drag. Building the presets themselves (adding, removing, reordering) '
      + 'stays in Settings ▸ Engines: those change what a preset IS, for every '
      + 'surface that runs Klein.',
    to: '/gallery',
  },
  {
    id: '2026-09-01-improve-result-zoom',
    date: '2026-09-01',
    title: 'Zoom into the improved picture without leaving the window',
    blurb:
      'An upscale is judged on detail that fit-to-window hides. The result now '
      + 'takes the wheel, a pinch on a touchscreen and a double-tap to fit '
      + 'again · the same gestures the image viewer has always had, and never '
      + 'past the picture’s own pixels.',
    to: '/gallery',
  },
  {
    id: '2026-09-01-gallery-refreshes-itself',
    date: '2026-09-01',
    title: 'The Gallery shows a new render without a page reload',
    blurb:
      'Generate or improve something with the Gallery open and the image only '
      + 'appeared after refreshing the page by hand. The feed now watches the '
      + 'shared generation queue and slips whatever finished in at the top · '
      + 'keeping your scroll, your selection and an open image exactly where '
      + 'they were.',
    to: '/gallery',
  },
  {
    id: '2026-09-01-video-studio-smooth-vfi',
    date: '2026-09-01',
    title: 'Smooth a test clip to twice its frame rate',
    blurb:
      'Every finished clip gains a ↗ Smooth button: RIFE frame interpolation, '
      + 'the same recipe the image generator runs (rife49, ×2, ensemble), so a '
      + 'clip smoothed here is the clip smoothed there. It makes a NEW clip at '
      + 'double the rate and the same duration · the original stays, because '
      + 'comparing the two is the point.',
  },
  {
    id: '2026-09-01-reuse-brings-the-start-frame-back',
    date: '2026-09-01',
    title: '↻ Reuse gives the start frame back, and any LoRA can be imported',
    blurb:
      'Reusing an image-to-video clip restored every dial · model, steps, '
      + 'length, seed · and left the start frame empty, so Generate stayed '
      + 'blocked. It comes back now. And the LoRA picker gained an import: give '
      + 'it a path on this machine or choose the file, and it lands in '
      + 'ComfyUI’s folder ready to test · no more moving files by hand.',
  },
  {
    id: '2026-09-01-video-studio-length-to-15s',
    date: '2026-09-01',
    title: 'Clips up to 15 seconds, on a slider instead of a 21-row list',
    blurb:
      'The length list stopped at 209 frames (8.7s) because it was reading the '
      + 'TRAINING catalogue · the model renders to 15s and the server always '
      + 'accepted it. Every legal length from 0.88s to 15.04s is now on one '
      + 'slider that snaps to what the VAE accepts, with the seconds and the '
      + 'frame count above it and both ends of the range in view.',
  },
  {
    id: '2026-09-01-video-studio-steps-dial',
    date: '2026-09-01',
    title: 'The sampling steps are a dial now, not a decision made for you',
    blurb:
      'The Video Test Studio ran 6 steps with Turbo and 20 without, and nothing '
      + 'on screen let you move that · the one number that plainly trades time '
      + 'for fidelity. There is now a Sampling steps slider (4 to 40) that says '
      + 'what auto resolves to, and an explicit count wins over Turbo’s own. '
      + '↻ Reuse replays the count a clip really ran.',
  },
  {
    id: '2026-09-01-canvas-lanes-move-and-resize',
    date: '2026-09-01',
    title: 'Move a dataset’s block on the Canvas, and give it the room it needs',
    blurb:
      'Pin a run’s images and the contact sheet hangs below the tree · but the '
      + 'board never counted it, so it landed on top of the next dataset. Each '
      + 'lane now has its own two grips: drag its title strip to move the whole '
      + 'block, drag its bottom edge to set how much room it keeps, and the '
      + 'datasets below move with it. The edge turns amber when a lane draws '
      + 'past its own room · double-click it to fit. ✦ Tidy up still hands '
      + 'everything back to the automatic layout.',
    to: '/canvas',
  },
  {
    id: '2026-09-01-start-frame-from-the-gallery',
    date: '2026-09-01',
    title: 'Animate an image straight from the Gallery',
    blurb:
      'The Video Test Studio’s start frame took an upload, a Bank image or '
      + 'a dataset clip · but not the picture this app had just generated, which '
      + 'meant exporting it to disk to feed it back in. The Gallery is now a '
      + 'fourth source: pick any generated image and it is staged at full size.',
    to: '/datasets',
  },
  {
    id: '2026-09-01-video-prep-in-one-button',
    date: '2026-09-01',
    title: '▶ Run everything now really runs everything',
    blurb:
      'The chain stopped after thumbnails while its own tooltip promised more. '
      + 'It now offers every preparation pass · measure, embeddings, duplicates '
      + 'and camera · in a launch window where you tick what you want, in the '
      + 'order each one needs the previous. Describe shots stays its own button: '
      + 'its wording changes what the captions say.',
  },
  {
    id: '2026-09-01-slice-long-shots',
    date: '2026-09-01',
    title: 'Long shots can give several training clips instead of one',
    blurb:
      'A 15-second shot built at 209 frames used to train on its first 8.7 '
      + 'seconds and the rest was never used. Tick “Slice shots longer than one '
      + 'clip” when building a set and it gives whole clips end to end instead · '
      + 'up to 8 per shot. Each slice carries its shot’s caption, so the window '
      + 'says it plainly.',
  },
  {
    id: '2026-09-01-max-shot-length-cut',
    date: '2026-09-01',
    title: 'A maximum shot length, next to the minimum',
    blurb:
      'The Quality cuts had a floor and no ceiling, so the shots your target '
      + 'will truncate were invisible. Set a maximum and they are flagged '
      + '“Longer than a clip” · filter them, cut them by hand, or slice them at '
      + 'build time. It flags and sorts; it never rejects anything.',
  },
  {
    id: '2026-09-01-clip-length-suggestion',
    date: '2026-09-01',
    title: 'The clip-length picker tells you what each length costs',
    blurb:
      'Building a set now says how long your kept shots actually run and how '
      + 'many of them each length keeps whole · “141 frames keeps 87% of them”. '
      + 'It never changes your choice, it just stops the default from being a '
      + 'guess.',
  },
  {
    id: '2026-09-01-recut-keeps-what-did-not-move',
    date: '2026-09-01',
    title: 'Changing the shot threshold no longer throws away your triage',
    blurb:
      'A re-cut used to replace every shot of a file · decisions, captions and '
      + 'measurements with them · so trying a different threshold cost an '
      + 'afternoon of work. Now a shot whose bounds do not change keeps its row: '
      + 'its Keep/Reject, its caption and its scores stay. Only genuinely new or '
      + 'merged shots start clean, and the result line says how many were kept.',
  },
  {
    id: '2026-09-01-video-bank-wears-the-bank-shell',
    date: '2026-09-01',
    title: 'The video bank now looks and works like the image bank',
    blurb:
      'Same shell, same gestures: filters live in a rail beside the shot grid '
      + '(a drawer on a phone), the analysis passes open on demand from the ⚙ '
      + 'button, the two decisive actions · ▶ run the pipeline and 🎬 build a '
      + 'training set · sit in the top bar next to the same stats strip, and '
      + 'every chip and button is the one the image bank already taught you. '
      + 'Nothing moved in what the passes do · only where you reach them.',
  },
  {
    id: '2026-09-01-video-captions-follow-what-you-installed',
    date: '2026-09-01',
    title: 'Video captions now run on what your machine has · Ollama and LM Studio included',
    blurb:
      'No torch Python? If Ollama or LM Studio is running, 🗣 Describe shots '
      + 'captions through it · the same local server and vision model your image '
      + 'passes already use · instead of showing a dead ✗. LDS\u2019s own '
      + 'transformers worker stays the default when available (it feeds the '
      + 'model real frame timestamps and measures captions in the encoder\u2019s '
      + 'own tokens), the launch window says which engine will run, and every '
      + 'caption records which engine wrote it.',
  },
  {
    id: '2026-09-01-captions-never-swap-the-scene',
    date: '2026-09-01',
    title: 'NSFW captions can no longer be quietly swapped for an invented scene',
    blurb:
      'A measured failure, not a theory: asked politely, caption models do not '
      + 'soften explicit footage · they replace it with a harmless invented one. '
      + 'The Plain wording now forbids sanitizing, softening or replacing the '
      + 'scene outright, and the standard wording gains the neutral half: '
      + 'describe the scene that is shown, never a substitute for it.',
  },
  {
    id: '2026-09-01-video-captions-fit-the-encoder',
    date: '2026-09-01',
    title: 'Video captions that fit the model · measured in its own tokens',
    blurb:
      '🗣 Describe shots now ends each caption with a short structured tail '
      + '(Subject, Motion, Setting, Style) and, when umT5\'s tokenizer is on your '
      + 'machine, counts the caption in the Wan encoder\'s own tokens instead of '
      + 'guessing from words. Building a training set uses both: a prompt that '
      + 'would overrun the encoder window (512 tokens on Wan, which cuts in '
      + 'silence) is written in its short form instead of being truncated '
      + 'mid-sentence, and the export tells you how many.',
  },
  {
    id: '2026-09-01-video-captions-work-under-transformers-5',
    date: '2026-09-01',
    title: 'Describe shots works again on machines whose Python carries transformers 5',
    blurb:
      'Every shot of a caption pass was failing there · with no reason shown '
      + 'anywhere. The pass now runs on transformers 4 and 5 alike, and when a '
      + 'shot is refused the reason lands in the log instead of vanishing.',
  },
  {
    id: '2026-08-31-watermark-zones-whole-mark',
    date: '2026-08-31',
    title: 'Watermark zones that cover the whole mark · thumbnails included',
    blurb:
      'A logo is usually an emblem above a line of text, and the detector was '
      + 'boxing only the text: the clean erased the words and re-rendered the '
      + 'emblem as a ghost. Zones now reach the whole mark, so a clean has '
      + 'nothing left to put back. And small stock thumbnails · the 474px '
      + 'previews with the brand stamped across them · no longer come back '
      + '“watermarked, position unknown”: the word gets a zone you can crop, '
      + 'mask or clean like any other.',
    to: '/datasets',
  },
  {
    id: '2026-08-31-klein-clean-prompt-and-size',
    date: '2026-08-31',
    title: 'See · and change · what the Klein watermark clean actually does',
    blurb:
      'Cleaning a watermark with Klein had one option: which model. The prompt it '
      + 'sends was a constant in the code, so a mark that survived left you nothing '
      + 'to turn. Pick Klein on the Bank panel or the dataset Clean bar and you now '
      + 'see the exact instruction being sent · “remove watermark” · in an editable '
      + 'box with a Reset to default beside it, plus the processing size (1 to 4 MP, '
      + 'default 2: higher regenerates finer detail and costs more VRAM and time, and '
      + 'a photo already smaller is never enlarged) and whether the cleaned file keeps '
      + 'your original dimensions or is written at the render size, which changes the '
      + 'file dimensions. One stored choice, so setting it on either surface arms both '
      + '· and every clean now logs the prompt it used, so you can tell afterwards '
      + 'what ran.',
    to: '/datasets',
  },
  {
    id: '2026-08-31-video-test-studio',
    date: '2026-08-31',
    title: 'Play your video LoRA back, without leaving the app (beta)',
    blurb:
      'Training a video LoRA gave you a file and a loss curve, and judging it '
      + 'meant wiring a graph in ComfyUI by hand. The Test Studio now has a '
      + 'Video tab: pick a LoRA you trained (it is copied into ComfyUI for you '
      + 'the first time), give it a start frame · uploaded, from a bank, or the '
      + 'first frame of a clip in a training set · or none at all for '
      + 'text-to-video, describe the motion, and get a clip. ⚡ Turbo renders in '
      + 'minutes instead of tens of minutes, sparse attention and the latent '
      + 'upscale trade a little fidelity for speed, and every clip keeps the '
      + 'settings that made it so Reuse can rerun the same seed with one dial '
      + 'moved. New here? Setup ▸ 🎬 Video Test Studio downloads the engine '
      + '(about 39.5 GB); the clip itself needs no ComfyUI add-on at all, and '
      + 'the three optional accelerators are named and linked for you to '
      + 'install on the ComfyUI side. Marked beta while the first clips come '
      + 'back from real machines.',
    to: '/studio?lane=video',
  },
  {
    id: '2026-08-31-vision-model-in-the-scan-window',
    date: '2026-08-31',
    title: 'Watermark scans on the vision route: pick · or pull · the model right there',
    blurb:
      'When Find watermarks runs on your local LLM, the scan window now names the '
      + 'exact model that will judge your images, lists the ones installed in Ollama '
      + 'or LM Studio to switch in one click, and pulls a new one without leaving the '
      + 'window · a finished pull is selected for the next scan. Stored, so the bank, '
      + 'the dataset and Settings ▸ Local tools all read the same choice.',
    to: '/datasets',
  },
  {
    id: '2026-08-31-klein-cleans-the-whole-photo',
    date: '2026-08-31',
    title: 'Klein now cleans watermarks it could never reach before',
    blurb:
      'Pick Klein on 🧽 Clean and it now erases the zones it found, then hands the '
      + 'whole photo to the model with one instruction · remove the watermarks · '
      + 'instead of repainting a crop around each box. So it clears the marks the '
      + 'scan missed as well: a stock photo tiled with a logo, the case that used '
      + 'to be hopeless because there was no clean area to copy from, comes back '
      + 'clear, and so does a mark on the subject or one boxed in the wrong place. '
      + 'The trade is that the picture is re-rendered rather than patched, so '
      + 'details shift outside the marks too, and a mark nobody detected can '
      + 'survive · look at the result, and ↩ Restore original brings your file '
      + 'back. LaMa is unchanged, and so is ✦ Repair: a repair you aim at a drawn '
      + 'box still leaves everything outside it untouched.',
    to: '/datasets?section=curation&panel=watermarks',
  },
  {
    id: '2026-08-31-deep-zone-hunt',
    date: '2026-08-31',
    title: 'Watermark zones: the detector now finds the small and repeated marks',
    blurb:
      'The zone hunt sweeps each flagged image at up to three scales (full '
      + 'frame plus tiles), so a logo stamped seven times across a large photo '
      + 'comes back with all seven zones instead of four · and a stock-style '
      + 'tiled watermark now shows the dozen zones it pinned instead of none. '
      + 'Every zone is double-checked before it is kept, so rocks and icicles '
      + 'stop being boxed as logos. Slower per flagged image (a few seconds), '
      + 'unchanged on clean ones.',
    to: '/datasets',
  },
  {
    id: '2026-08-31-not-duplicates',
    date: '2026-08-31',
    title: 'Tell the bank a group is NOT duplicates · once, and for good',
    blurb:
      'A burst, a tripod series, two crops a threshold called one picture: the '
      + 'duplicate panel could only be answered by rejecting a photo you wanted '
      + 'to keep, and Skip wrote nothing so the group came back on every run. '
      + '≠ Not duplicates (N in ⤢ Compare) keeps every copy, rejects nothing, '
      + 'and stops proposing the group. It is remembered as the pairs you ruled '
      + 'on, so it survives the renumbering each pass does · and a group that '
      + 'later gains a new copy asks you again, because that copy is a new '
      + 'question. One line above the list puts them all back.',
    to: '/bank',
  },
  {
    id: '2026-08-30-every-watermark-zone-survives',
    date: '2026-08-30',
    title: 'Multi-logo watermarks: every zone survives the scan',
    blurb:
      'An image stamped with several logos used to come out of Find watermarks '
      + 'with a single box · Clean repainted one logo and left the rest. The '
      + 'detector now keeps every zone it finds (Review shows them all, Clean '
      + 'repaints them all), on datasets and banks alike. Single-mark images '
      + 'behave exactly as before, so border marks stay croppable.',
    to: '/datasets',
  },
  {
    id: '2026-08-30-watermark-scan-honesty',
    date: '2026-08-30',
    title: 'Watermark scans stop hiding their misses',
    blurb:
      'Three fixes from one real test session. A vision scan whose model never '
      + 'answered used to show a green "0 found (of 0)" · it now says plainly '
      + 'that nothing was scanned and names the server to check. Marks tiled '
      + 'across the WHOLE image no longer shrink to one corner box: the image '
      + 'is flagged for 🔍 Review instead, where you can judge it honestly. And '
      + 'when nothing crosses the detector threshold, the toast tells you the '
      + 'highest score it saw · so "lower the threshold" stops being a guess.',
    to: '/datasets',
  },
  {
    id: '2026-08-30-compare-duplicate-copies',
    date: '2026-08-30',
    title: 'See which duplicate you are keeping, before you keep it',
    blurb:
      'Duplicate and "same shot" groups get a ⤢ Compare button that opens their '
      + 'copies full screen · side by side, or one at a time in the same frame '
      + 'so ← → flips between them and the difference lands on the same pixels. '
      + 'Resolution, sharpness, score and weight sit under each copy with the '
      + "group's best value lit, byte-identical copies are marked as such, and "
      + 'K keeps the one you are looking at while R throws out just that one. '
      + 'Keep best and keep first are still one click away · now you can check '
      + 'them first.',
    to: '/bank',
  },
  {
    // DIVERGENCE 4 — upstream's entry leads on a 🗑 that deletes one harvested
    // run. That button lives on the rented-pod checkpoint groups, which this
    // build does not carry, so the claim is reworded off it rather than shipped
    // as an advert for a control the card has no room for. The Beta chip and the
    // foldable section are both real here. The id is upstream's and unchanged.
    id: '2026-08-30-delete-video-runs',
    date: '2026-08-30',
    title: 'The video training block says it is Beta · and the section folds away',
    blurb:
      'The training block now wears a Beta chip · the rail is proven end to '
      + 'end, but it is days old, and the label says exactly that rather than '
      + 'letting you assume a settled feature. The whole Video training sets '
      + 'section also folds away now, like the two dataset sections above it.',
    to: '/datasets',
  },
  {
    id: '2026-08-30-watermark-engine-choice',
    date: '2026-08-30',
    title: 'Choose which engine finds your watermarks',
    blurb:
      'Both Find-watermarks windows now carry a Detection engine selector: the '
      + 'dedicated detector (SigLIP2 + Grounding DINO, ~10x faster, scored '
      + 'threshold) or your local vision model · with a line naming exactly '
      + 'what the next scan will run. The choice was always honoured by the '
      + "backend; now there's a control for it, stored once for both surfaces. "
      + 'Pair it with "Try on a sample first" to judge the two engines on the '
      + 'same images.',
    to: '/datasets',
  },
  {
    id: '2026-08-30-caption-budget-and-audio',
    date: '2026-08-30',
    title: 'The video export counts your words, and tells the truth about sound',
    blurb:
      'Two silent failures now speak up at Build the dataset. If captions run '
      + 'past the target model’s own published prompt budget (Wan caps at '
      + '200 words, 100 for I2V), the export says how many and how long the '
      + 'longest is · because the trainer would cut them mid-sentence without '
      + 'a word. And for targets that keep their audio (MiniMax H3), each '
      + 'clip’s prompt gains a measured Audio line when the numbers prove one '
      + '· a missing track, or near-total silence. Audible audio gets no '
      + 'invented description: only what was measured gets written.',
    to: '/video-bank',
  },
  {
    id: '2026-08-30-klein-clean-compare',
    date: '2026-08-30',
    title: 'Try your Klein models before the clean commits',
    blurb:
      'Watermark clean, Klein engine: a new ⚖ Compare models window runs each '
      + 'of your Klein checkpoints on the same flagged image · same zones, same '
      + 'seed · so the only difference between the results is the model. Pick '
      + "the winner: on a dataset it becomes the dataset's Klein model, on a "
      + 'bank it applies to that run. The original image is never touched.',
    to: '/datasets',
  },
  {
    id: '2026-08-30-video-training-block',
    date: '2026-08-30',
    title: 'A video set’s training settings sit above the button that spends them',
    blurb:
      'The video dataset card asks for the run once · Steps, and i2v where the '
      + 'target has it · with ▶ Train directly underneath, so nothing starts on '
      + 'a number that was off screen. The card also stops reporting where a '
      + 'target was proven: it now says only what you can act on, which is '
      + 'whether anyone has finished a run with it at all.',
    to: '/video-bank',
  },
  {
    id: '2026-08-30-sota-video-captions',
    date: '2026-08-30',
    title: 'Video captions grow up: a full paragraph, built like the measurements say',
    blurb:
      'Describe shots now writes 150-200 words per shot instead of a sentence '
      + 'or two · the length the published ablations converge on, where the '
      + 'whole gain lands on MOTION, exactly what a video LoRA learns. It '
      + 'watches 16 frames instead of 8 so that motion is actually visible, '
      + 'and the token budget follows. The camera line is no longer asked of '
      + 'the caption model (none describes it reliably · that is measured): '
      + 'the 🎥 Camera pass’s own classifier writes it into the exported '
      + 'prompt, in words it can prove, labeled the way MiniMax H3’s own '
      + 'prompts label their blocks. Expect the pass to take longer per shot '
      + '· it is reading twice the frames and writing four times the words.',
    to: '/video-bank',
  },
  {
    id: '2026-08-30-pass-info-dots',
    date: '2026-08-30',
    title: 'Every video pass button now explains itself',
    blurb:
      'A small ⓘ sits beside each pass of the video bank · Safe zone, Defects, '
      + 'AI check and the rest. It opens the guide’s own explanation right '
      + 'there, in a window, without leaving the page or losing your scroll: '
      + 'what the pass does, what it flags, and what to do with the result. '
      + 'Same text as the guide, so it can never drift out of date.',
    to: '/video-bank',
  },
  {
    id: '2026-08-30-describe-shots-window',
    date: '2026-08-30',
    title: 'Describe shots now asks its questions before it runs',
    blurb:
      'The video bank’s 🗣 Describe button opens a launch window instead of '
      + 'firing blind. Pick the wording there · Standard, or Plain, which '
      + 'names explicit content instead of describing around it (measured on '
      + 'real adult footage: the prompt matters more than the model). Pick '
      + 'the model too: the proven 4B default, or Qwen3-VL 8B for better '
      + 'motion writing · each saying whether it is already on your machine '
      + 'or downloads first. And choose what it covers: only the shots still '
      + 'missing a caption, or a rewrite of the whole bank in the new wording '
      + '· captions you edited by hand are never touched unless you '
      + 'explicitly say so.',
    to: '/video-bank',
  },
  {
    id: '2026-08-30-video-triage-exits',
    date: '2026-08-30',
    title: 'Un-decide video shots, and always reach the ✕',
    blurb:
      'Two dead ends gone from the video bank. Selected shots can now go '
      + '↩ back to triage · until now a mis-kept shot could only switch to the '
      + 'other verdict, never to “undecided”. And the shot player’s header '
      + 'stays pinned while you scroll, so the ✕ is always on screen · on a '
      + 'phone, where Esc does not exist, it was possible to scroll the only '
      + 'way out off the top of the page.',
    to: '/video-bank',
  },
  {
    id: '2026-08-30-lmstudio-download',
    date: '2026-08-30',
    title: 'Download LM Studio models without leaving the app',
    blurb:
      'The LM Studio card in Settings ▸ Local tools (and the Setup step) now '
      + 'downloads models · give it a model id like qwen/qwen3-vl-4b, or paste a '
      + 'huggingface.co model URL, and watch the progress. The download runs '
      + 'inside LM Studio itself, so reloading the page or restarting LDS does '
      + 'not stop it. The same parity Ollama has always had with its pull.',
    to: '/settings/local-tools',
  },
  {
    id: '2026-08-30-lmstudio-loads-itself',
    date: '2026-08-30',
    title: 'LM Studio models now load themselves',
    blurb:
      'No more opening LM Studio just to load the model: LDS loads it for you · '
      + 'automatically the first time captioning or framing needs it, or from the '
      + 'new ⏬ Load button in Setup and Settings ▸ Local tools. A model LDS '
      + 'loads is also one it can unload later to hand the GPU to ComfyUI; one '
      + 'YOU loaded is never touched.',
    to: '/settings/local-tools',
  },
  {
    id: '2026-08-30-promote-window-knows-the-numbers',
    date: '2026-08-30',
    title: 'The video promote window now tells you what the numbers mean',
    blurb:
      'Building a first video training set means guessing a target, a size and '
      + 'a clip count · so the window stops making you guess. Each target '
      + 'carries a one-line hint (which one is proven on a local GPU, which '
      + 'has only been proven elsewhere, which needs reference photos). The '
      + 'size menu says which '
      + 'sizes train exactly as cut and which of the model’s stated sizes get '
      + 'rescaled a little. And a line under the clip count tells you where '
      + 'your dataset sits: a dozen clips proves the pipeline, strong LoRAs '
      + 'are typically trained on 50-200. All of it measured, none of it '
      + 'blocking · every field stays yours to set.',
    to: '/video-bank',
  },
  {
    id: '2026-08-30-start-lm-studio',
    date: '2026-08-30',
    title: 'Start LM Studio without leaving the app',
    blurb:
      'A stopped LM Studio server now has a ▶ Start button, in Settings ▸ Local '
      + 'tools and on the Setup step · the one Ollama has always had. Whatever '
      + 'model you had loaded stays loaded, and the server comes up on the port '
      + 'your settings name, not whichever one it used last. The button only '
      + 'appears once LM Studio has been opened at least once on this machine.',
    to: '/settings/local-tools',
  },
  {
    id: '2026-08-30-lm-studio-provider',
    date: '2026-08-30',
    title: 'Use LM Studio instead of Ollama, if that is what you run',
    blurb:
      'Captioning, framing, head-crop, Describe and Enhance can now run on '
      + 'LM Studio. The Setup wizard asks which one you run, and Settings ▸ Local '
      + 'tools switches it any time · the whole '
      + 'app follows · both the Dataset and the Bank pickers, and the GPU '
      + 'arbitration that keeps a vision model and ComfyUI from fighting over '
      + 'the card. Ollama stays the default and nothing changes unless you '
      + 'switch. LM Studio only serves a model you have loaded, so the app says '
      + 'so plainly when none is.',
    to: '/settings/local-tools',
  },
  {
    id: '2026-08-30-setup-without-ollama',
    date: '2026-08-30',
    title: 'Setup no longer stops at Ollama',
    blurb:
      'Ollama is optional, and the wizard finally treats it that way. With '
      + 'JoyCaption installed, captioning already works without it · JoyCaption '
      + 'writes the same captions the vision model would, prose or booru tags '
      + 'depending on what you train · so the step is a recommendation, not a '
      + 'gate. With neither installed you get an explicit "Continue without '
      + 'Ollama" that lists exactly what turns off first: auto-framing, '
      + 'head-crop, Describe & Enhance, the bank’s natural-language filter. '
      + 'Start Ollama later and everything switches back on by itself.',
    to: '/setup',
  },
  {
    id: '2026-08-30-h3-ref2va-training',
    date: '2026-08-30',
    title: 'Train MiniMax H3 Ref2V LoRAs · identity from reference images',
    blurb:
      'The Ref2V flavour of H3 generates from reference images of a subject, '
      + 'and now you can train for it: pick the MiniMax H3 Ref2V target when '
      + 'promoting clips, attach 1-4 reference images on the dataset card, and '
      + 'train it on your own GPU with the same recipe H3 uses. The app '
      + 'refuses to launch without references on purpose · without them the '
      + 'trainer silently learns nothing of the identity, which is a paid run '
      + 'wasted. Local training needs an ai-toolkit from 2026-08-13 or newer; '
      + 'the app checks yours and says so instead of failing mid-run.',
    to: '/datasets',
  },
  {
    id: '2026-08-30-video-trigger-word',
    date: '2026-08-30',
    title: 'Video datasets get a trigger word',
    blurb:
      'Set it once when promoting clips, and it is prepended to every clip’s '
      + 'caption file at export · exactly once, in one place. Your captions '
      + 'stay clean on screen, editing one never loses the trigger, and a '
      + 'caption that already starts with it is left alone: a doubled trigger '
      + 'measurably hurts prompt adherence, so the app makes doubling '
      + 'impossible. Optional · a style set legitimately has none.',
    to: '/video-bank',
  },
  {
    id: '2026-08-30-h3-i2v-training',
    date: '2026-08-30',
    title: 'Train MiniMax H3 LoRAs for image-to-video',
    blurb:
      'If you animate still images, train the way you generate: one checkbox '
      + 'on the video training panels switches an H3 run to first-frame '
      + 'conditioning, so the LoRA learns under the same setup your i2v '
      + 'generations use. Works on any ai-toolkit '
      + 'that trains H3 at all.',
    to: '/datasets',
  },
  {
    id: '2026-08-30-h3-stills-training',
    date: '2026-08-30',
    title: 'Train an H3 video LoRA from your image datasets · no clips needed',
    blurb:
      'MiniMax H3 trains on still images too, and your image datasets already '
      + 'have everything that needs: curated pictures, edited captions, a '
      + 'trigger. One button in the Video training sets section turns an image '
      + 'dataset into a ready-to-train stills set · people have trained H3 '
      + 'character LoRAs this way on 12 GB cards. The promotion window also '
      + 'now counts clips coming from 48+ fps sources, which are often '
      + 'slow-motion footage that teaches floaty movement.',
    to: '/datasets',
  },
  {
    id: '2026-08-30-video-steps-sized-to-the-dataset',
    date: '2026-08-30',
    title: 'Video training steps now start from your dataset, not a constant',
    blurb:
      'A 12-clip set and a 176-clip set used to get the same step count. The '
      + 'Steps field on a video dataset now starts from a suggestion sized to '
      + 'the clips it actually holds · about 28 steps per clip, taken from '
      + 'measured runs, never below the old default and never past what the '
      + 'measurements support. ▶ Train carries that field on screen, so no run '
      + 'starts on a number you never saw. Type over it freely: what you enter '
      + 'is what trains.',
    to: '/datasets',
  },
  {
    id: '2026-08-30-h3-trains-the-way-h3-is-trained',
    date: '2026-08-30',
    title: 'MiniMax H3 video LoRAs now train the way the model expects',
    blurb:
      'H3 ships guidance-distilled, and training a LoRA on it without accounting '
      + 'for that quietly degrades the result. ai-toolkit answered with a '
      + 'contrastive guidance loss and a small training adapter, and made the '
      + 'pair its default for H3 · video training here now uses both, wherever '
      + 'the ai-toolkit it is driving can actually run them: your installed copy '
      + 'is read for the capability, so an older checkout quietly skips the '
      + 'recipe instead of failing on it. '
      + 'Alongside it, a clip now defaults to 39 frames instead of 107 · the '
      + 'length the trainer itself trains at, and about a third of the work per '
      + 'step · with every other length still on the menu, 22 included.',
    to: '/datasets',
  },
  {
    id: '2026-08-29-video-licence-asked-not-posted',
    date: '2026-08-29',
    title: 'A restrictive video licence now asks, instead of sitting on the card',
    blurb:
      'Some video models come with a licence that reaches further than people '
      + 'expect. MiniMax H3’s grants no rights at all in the EU, the UK, South '
      + 'Korea or the USA, and the restriction covers what you generate, not '
      + 'just the model · and until now that note only sat on the card, where it '
      + 'could be scrolled past. The first ▶ Train on such a target now asks, '
      + 'once per model and remembered in this browser, before anything is '
      + 'downloaded or spent. The note also names the way out as well as the '
      + 'wall: MiniMax grants the excluded territories authorisation on '
      + 'request. And the card is straighter about what has been proven · H3 '
      + 'has been trained end to end, but not yet on a local GPU, and it says '
      + 'so rather than borrowing a proof from another machine.',
    to: '/datasets',
  },
  {
    id: '2026-08-29-krea-preset-sampler',
    date: '2026-08-29',
    title: 'A second way to sample Krea renders, built for its 8-step setting',
    blurb:
      'Krea 2 Turbo runs at eight steps, where the sampler has to make every '
      + 'one of them count. The Studio’s Sampler menu now offers five presets '
      + 'that change how those steps are taken · more texture and finer detail '
      + 'as you go up the scale, at no extra generation time. Pick “neutral” '
      + 'to render exactly as before, so you can judge the others against it at '
      + 'the same seed. It is optional: install it from the Krea card on the '
      + 'Setup screen, and everything works as it always did if you do not.',
    to: '/studio',
  },
  {
    id: '2026-08-29-caption-lab-on-a-bank',
    date: '2026-08-29',
    title: 'Try caption models on a bank before captioning thousands of images',
    blurb:
      'The 🧪 Caption Lab now runs on an image bank too: open the 🏷️ Caption '
      + 'window, press Caption Lab, pick one image, and line up to four configs · '
      + 'engine, vision model, vocabulary register and length · side by side. '
      + 'Nothing is written until you choose, and the winning config loads straight '
      + 'into the dials the next pass will use. A bank caption can also be edited by '
      + 'hand for the first time, and what you write is protected from a later '
      + 're-caption exactly as it is on a dataset.',
    to: '/bank',
  },
  {
    id: '2026-08-29-queue-hold-has-an-answer',
    date: '2026-08-29',
    title: 'A queue held by another app now has a way out',
    blurb:
      'When something outside LDS is holding a model on your graphics card, '
      + 'generations wait rather than evict it · and that wait could last as '
      + 'long as the other app did. The queue dock now tells you how long it '
      + 'has been waiting and offers Run anyway, which starts generating next '
      + 'to the other model instead (nothing of yours is unloaded, it can be '
      + 'slower, and the guard returns after fifteen minutes). An Ollama URL '
      + 'the app cannot use no longer stops image generation at all.',
  },
  // DIVERGENCE 4 — upstream's '2026-08-29-one-run-number' entry is NOT carried.
  // Its whole subject is a run wearing two ids, and the second one is the CLOUD
  // run id: there is no rented-GPU lane here, the Runs page filters cloud rows
  // out, and a local run's record id has always been the only number it has. The
  // code change IS adopted (record_id threads through the dormant cloud payloads
  // and RunIdChip takes recordId/cloudId, which keeps the next sync's surface
  // small) — it simply produces nothing a user of this fork can see, and a
  // What's-new entry announcing a cloud fix on a build with no cloud runs is the
  // "claims the fork cannot honour" case FORK_NOTES warns about. Restore it if
  // the rented-GPU lane is ever adopted.
  {
    id: '2026-08-29-improve-settings-window',
    date: '2026-08-29',
    title: '✨ Improve now opens its settings in a window · and shows you the result',
    blurb:
      'Press ✨ Improve via Klein anywhere · dataset, Gallery, Canvas, a '
      + 'checkpoint gallery · and a window opens with the instruction '
      + '(editable in place), model, LoRA preset and output size, then a '
      + 'Generate button. Stay and the finished picture appears right there; '
      + 'leave early and it lands where it always did, with a toast saying '
      + 'where. The image viewers keep their action bars short · the batch '
      + 'toolbar keeps its inline note, since a batch should show its '
      + 'instruction before launching a lot.',
  },
  {
    id: '2026-08-29-run-details-from-checkpoints',
    date: '2026-08-29',
    title: 'Run details and run-vs-run compare, right on the checkpoint cards',
    blurb:
      'Every run card in a dataset’s checkpoints now has ⚙ Details '
      + '· the full recipe that trained it (rank, learning rate, optimizer, '
      + 'resolution, notes) · and ⇄ Compare: pick two runs to see exactly '
      + 'what changed between them, including the frozen dataset (images '
      + 'added, removed or re-captioned) and the machine. Same panels as the '
      + 'Lineage graph, one click closer.',
    to: '/datasets?section=training',
  },
  {
    id: '2026-08-29-dataset-made-with',
    date: '2026-08-29',
    title: 'Generated dataset images now remember what made them',
    blurb:
      'Every image a dataset generates · variations, ✨ improve, 📷 camera '
      + 'views, small-image rescues · is stamped with what actually ran: '
      + 'engine, base model, chained LoRAs, steps, seed. A folded ⚙ Made '
      + 'with block in the image actions panel shows it, in the same words '
      + 'as the Gallery viewer. Older images and imports simply show '
      + 'nothing · the stamp never guesses.',
    to: '/datasets?section=images',
  },
  {
    id: '2026-08-29-studio-viewer-facts',
    date: '2026-08-29',
    title: 'The Test Studio viewer now tells you everything about a render',
    blurb:
      'Open an image in the Test Studio · or in a comparison of two training '
      + 'runs · and you get the same full viewer as the Gallery: prompt, '
      + 'seed, checkpoint, extra LoRAs, base model, sampler, and the same '
      + 'verbs (download, improve, repair, camera angles), with the 👍/👎 '
      + 'vote kept right there. Comparing two runs no longer shows less '
      + 'about an image than the Gallery knows about the very same file.',
    to: '/studio',
  },
  {
    id: '2026-08-29-same-verbs-every-viewer',
    date: '2026-08-29',
    title: 'Every generated-image viewer now offers the same verbs',
    blurb:
      'Open a render anywhere · the Gallery, the ◉ Canvas, a checkpoint '
      + 'gallery · and the same footer is there: ⬇ Download, ✨ Improve, '
      + '✦ Repair and 📷 Camera angles. The Canvas used to lack the camera '
      + 'button and only the Canvas had Repair; now the viewer itself owns '
      + 'its verbs, so a picture has the same powers wherever you meet it.',
    to: '/gallery',
  },
  {
    id: '2026-08-28-krea-base-pick-saves',
    date: '2026-08-28',
    title: 'The Krea 2 base-model pick actually saves now',
    blurb:
      'Picking a Krea 2 base model from the variation catalog looked saved '
      + 'but quietly forgot the choice on the next reload · the save request '
      + 'was shaped wrong and the server ignored it politely. Fixed; your '
      + 'pick now survives, and the camera panel’s new Model row uses '
      + 'the same repaired path.',
    to: '/datasets?section=images',
  },
  {
    id: '2026-08-28-enhance-model-choice',
    date: '2026-08-28',
    title: 'Pick which Ollama model runs ✨ Enhance',
    blurb:
      'A ⚙️ next to ✨ Enhance · in the Test Studio and in the Canvas run '
      + 'panel alike · lets you pick which pulled Ollama model enriches your '
      + 'test prompt, instead of always the captioning model. The pick is '
      + 'remembered and applies to both surfaces at once; leave it on the '
      + 'default and nothing changes. A vanilla model can refuse NSFW '
      + 'prompts · the abliterated captioning default stays the safe choice '
      + 'there.',
    to: '/studio',
  },
  {
    id: '2026-08-28-studio-trigger-toggle',
    date: '2026-08-28',
    title: 'Test a prompt without the trigger word',
    blurb:
      'A new "Trigger word" checkbox next to the Studio test prompt (also in '
      + 'Compare and the canvas panel) controls whether the dataset\'s trigger '
      + 'is prefixed to what you type. Untick it to send the prompt exactly as '
      + 'written · handy when a render keeps typing the trigger back into '
      + 'speech bubbles or signs, or for pure style and scene tests. Ticked '
      + 'stays the default, the choice is remembered in this browser, and '
      + 'images generated without it say "no trigger" in their details.',
    to: '/studio',
  },
  {
    id: '2026-08-28-improve-passes-chain',
    date: '2026-08-28',
    title: 'Improve an improved picture again',
    blurb:
      '✨ Upscale & improve no longer refuses a picture it already improved: '
      + 'run Klein detail and then SeedVR2 resolution on the same image, or '
      + 'simply go a second round. The chain works everywhere the sparkle '
      + 'does · the gallery, the dataset lightbox and the ◉ Canvas board · '
      + 'and each result lands next to its source. Still refused: a picture '
      + 'that is still rendering, and Regenerate on an improve result (that '
      + 'pass has no prompt of its own to re-run).',
    to: '/bank',
  },
  {
    id: '2026-08-28-watermark-scan-window',
    date: '2026-08-28',
    title: 'Find watermarks gets the Find-text launch window',
    blurb:
      '🚩 Find watermarks now opens the same kind of window as 🔤 Find text, '
      + 'on both surfaces (the dataset button used to fire straight from the '
      + 'click): try a sample first · deterministic, so a re-run re-judges '
      + 'the same images · tune the detector threshold where its effect is '
      + 'judged (one stored value, both surfaces), and watch the flagged '
      + 'pages appear below the dials with their boxes drawn on them while '
      + 'the scan runs.',
    to: '/bank',
  },
  {
    id: '2026-08-28-header-machine-load',
    date: '2026-08-28',
    title: 'A resource monitor on every page · now with GPU temperature',
    blurb:
      'The 📊 machine-load readout is no longer Canvas-only: click 📊 in the '
      + 'header and every page · the Test Studio above all · shows live '
      + 'CPU · GPU · VRAM · RAM numbers, now joined by the GPU temperature, '
      + 'so you can watch a generation or a training work without keeping '
      + 'Task Manager or a ComfyUI monitor open. It polls only while the tab '
      + 'is visible, folds away with ▾, and remembers your choice. '
      + 'Suggested by Sam Exit (Discord).',
  },
  {
    id: '2026-08-28-clean-text-or-watermarks',
    date: '2026-08-28',
    title: 'Clean text and watermarks separately',
    blurb:
      'Once 🔤 Find text has flagged something, the repaint level grows a '
      + '“What to clean” switch · Both, 🔤 Text, 🚩 Marks · next to the '
      + 'LaMa/Klein toggle, on the bank panel and the dataset Clean row '
      + 'alike, and the button’s count follows the choice. The split is by '
      + 'page: a page carrying both counts as text and is repainted whole, '
      + 'so one page is never split between two runs.',
    to: '/bank',
  },
  {
    id: '2026-08-28-find-text-results-in-window',
    date: '2026-08-28',
    title: 'Find text shows its result in the launch window',
    blurb:
      'Launching 🔤 Find text no longer closes the window: the flagged '
      + 'pages appear right below the dials with every zone drawn on them, '
      + 'filling in live while the scan runs, and each tile opens the '
      + 'full-size page. Try a sample, judge the zones where you launched '
      + 'them, adjust, re-run: the whole loop happens in one window, on '
      + 'both surfaces.',
    to: '/bank',
  },
  {
    id: '2026-08-28-review-plan-truth',
    date: '2026-08-28',
    title: 'Watermark review says which clean it is actually about to run',
    blurb:
      'The plan line under a zone used to read “one composite LaMa '
      + 'pass” whatever was really going to happen. On a page 🔤 Find '
      + 'text has flagged, the outline-safe filler goes first and the '
      + 'inpaint engine only ever sees the leftovers · so the line now '
      + 'says that, and on a page the text pass has NOT seen it tells '
      + 'you the one step that gets you the bubble-safe fill.',
    to: '/datasets',
  },
  {
    id: '2026-08-28-similar-add-more',
    date: '2026-08-28',
    title: 'Similar to selected: ask for the next batch without starting over',
    blurb:
      'After “Select 60 most similar” your selection holds 60 '
      + 'images · and the one-reference rule used to lock the panel '
      + 'shut right when you wanted more. It now remembers the last '
      + 'ranking: reopen Similar to selected and “Add N more” '
      + 'extends the SAME ranking by the next closest images · no '
      + 'unselecting, no hunting the reference down again.',
    to: '/bank',
  },
  {
    id: '2026-08-28-text-fill-outline-safe',
    date: '2026-08-28',
    title: 'Text cleaning stops breaking speech bubbles',
    blurb:
      'Repainting a 🔤 text zone used to hand the WHOLE rectangle to the '
      + 'repaint model, which kept eating balloon outlines and cartouche '
      + 'borders. Zones found by Find text now go through an outline-safe '
      + 'filler first: the letters are emptied with the bubble’s own '
      + 'background (instant, on the CPU), anything drawn across the zone '
      + 'edge · the outline, the art · is untouched by '
      + 'construction, and the repaint model only ever sees the leftover '
      + 'lettering on busy art. Both surfaces; ↩ Undo then Clean again '
      + 'upgrades pages you already cleaned.',
    to: '/bank',
  },
  {
    id: '2026-08-27-civitai-prompt-browser',
    date: '2026-08-27',
    title: 'Borrow a prompt from Civitai’s top images',
    blurb:
      'A new 🌐 Civitai button next to the test-prompt field (Test Studio, '
      + 'multi-LoRA comparison and the canvas alike) browses the most-reacted '
      + 'images of the day, week or month · each one shown right next to the '
      + 'prompt it was generated with, when the poster published it. One click '
      + 'copies it or drops it into your prompt field. Reading prompts uses '
      + 'the free Civitai API key from Settings → Scraping & sources.',
    to: '/studio',
  },
  {
    id: '2026-08-27-find-text-sample',
    date: '2026-08-27',
    title: 'Find text: try a sample, tune the sensitivity, then commit',
    blurb:
      'The 🔤 Find text launch window now carries two dials · on BOTH '
      + 'surfaces. “Try on a sample first” reads only the first N pages · '
      + 'judge the zones in the flagged review, then launch the rest, or '
      + 're-read the SAME sample after moving the new Sensitivity slider '
      + '(lower catches fainter lettering, at the cost of false zones · one '
      + 'stored value, moved from either side). No more committing a '
      + '9 000-page bank to find out.',
    to: '/bank',
  },
  {
    id: '2026-08-27-find-text-clean',
    date: '2026-08-27',
    title: 'Erase burned-in text · speech bubbles, subtitles, captions',
    blurb:
      'A comic page carries its dialogue, a screencap its subtitle · and a '
      + 'LoRA learns the lettering along with the subject. 🔤 Find text reads '
      + 'the text (Latin or CJK alike) and turns each block into a mask zone, '
      + 'so the same 🧽 Repaint that clears watermarks erases it · one funnel, '
      + 'one ↩ Undo, and ✂ Auto-crop never touches a bubble. On banks and '
      + 'datasets both, CPU-only, powered by the same small offline OCR the '
      + 'Video bank already uses. Very stylised sound-effect lettering can '
      + 'still escape the reader · the mask editor covers those.',
    to: '/bank',
  },
  {
    id: '2026-08-27-scene-custom-prompt',
    date: '2026-08-27',
    title: 'Scenes take a custom prompt of their own',
    blurb:
      'In the Test Studio\'s 🎬 Scenes panel, every picked scene now carries an '
      + 'optional ✏️ text field. Whatever you type there is appended to that '
      + 'scene\'s caption at launch · swap an outfit, set the time of day, add '
      + 'your trigger word · without touching the caption itself or the other '
      + 'scenes. Leave it empty and the caption runs exactly as before.',
    to: '/studio',
  },
  {
    id: '2026-08-26-klein-enhancement-repair-row',
    date: '2026-08-26',
    title: 'The Klein enhancement LoRA can finally be repaired from Setup',
    blurb:
      'The detail LoRA behind ✨ Upscale & improve installed itself on demand '
      + 'but appeared nowhere on Setup · so a broken or deleted file could '
      + 'only be fixed by triggering an improve and hoping. It now has its own '
      + 'row in the Install screen\'s repair menu, like every other weight. '
      + 'Found by a new internal guard that walks every install the app can '
      + 'run and fails when one is offered on no screen · so the next engine '
      + 'cannot ship half-visible the way three lanes did before it.',
    to: '/setup',
  },
  {
    id: '2026-08-26-camera-angles-dataset',
    date: '2026-08-26',
    title: 'Camera angles inside a dataset · with the angle already captioned',
    blurb:
      'Open any kept image of a dataset and press 📷 Camera angles: the views '
      + 'arrive as pending candidates in the ordinary keep/reject cycle, and '
      + 'each one is born knowing its own caption fragment · "seen from '
      + 'behind, low camera angle" · which the captioner then completes and '
      + 're-injects on every later pass. That phrase is the point: an angle '
      + 'left undescribed binds to the trigger word, and the angle is the one '
      + 'fact a vision model cannot reliably see while the app knows it '
      + 'exactly, because you asked for it. Imports and ✨ results are valid '
      + 'sources; camera views are not re-shot from camera views. The Bank '
      + 'deliberately does not carry the button · it is the reservoir of real '
      + 'photos; promote to a dataset first, and the views are born as '
      + 'candidates, never filed as real.',
    to: '/datasets?section=images',
    image: 'docs/screenshots/release/camera-angles-picker.png',
  },
  {
    id: '2026-08-26-camera-setup-card',
    date: '2026-08-26',
    title: 'Install 📷 Camera angles from Setup, before the first click',
    blurb:
      'The camera weights used to install only when you pressed 📷 with them '
      + 'missing. Setup now shows the lane properly: a one-click install card '
      + 'on the Install screen (~21.6 GB, shared parts skipped when another '
      + 'engine already brought them), a row per weight in the repair menu so '
      + 'a broken download can be fixed alone, and Camera angles is counted on '
      + 'the readiness screen · a machine without it reads "not ready, here is '
      + 'the install", never a shorter list that certifies completeness by '
      + 'leaving it out.',
    to: '/setup',
  },
  {
    id: '2026-08-26-gallery-download-files',
    date: '2026-08-26',
    title: 'Download a Gallery selection as plain files · no ZIP to unpack',
    blurb:
      'Select images in the Gallery and press ⬇ Files: each one saves to your '
      + 'Downloads as its own file, under the same lineage name the ZIP would '
      + 'have used · dataset, run, step and seed. Built for the places an '
      + 'archive is a chore: grabbing three pictures, a phone, or a training '
      + 'tool watching a folder. Files save one at a time (your browser may ask '
      + 'once to allow multiple downloads), a picture whose file was cleaned '
      + 'off the disk is skipped and counted rather than stopping the rest, '
      + 'and leaving Select mode stops the run. The camera picker also lost '
      + 'its 12-view cap: pick as many angles as you want · the button states '
      + 'the cost, and long runs warn instead of being blocked.',
    to: '/gallery',
  },
  {
    id: '2026-08-26-camera-angles',
    date: '2026-08-26',
    title: 'Walk around your subject: re-shoot any picture from another camera position',
    blurb:
      'Open a picture in the Gallery and press 📷 Camera angles: pick where the '
      + 'camera stands on the dial, how high it is and how close, and the app '
      + 'renders that scene from there · the subject stays put and the '
      + 'background moves with the camera, so what was behind them comes into '
      + 'view. This is not the "profile view" shot the catalog already had: '
      + 'that one turns the person and leaves the room where it was. Eight '
      + 'sides of a subject at eye level is one gesture and about two minutes. '
      + 'First use downloads the weights from Setup ▸ ComfyUI. The Gallery '
      + 'carries a Beta chip while this settles: distance is a hint the model '
      + 'mostly honours, and whatever the original photo never showed is '
      + 'plausible rather than real.',
    to: '/gallery',
  },
  {
    id: '2026-08-26-klein-in-the-test-studio',
    date: '2026-08-26',
    title: 'Test Studio can finally generate with your FLUX.2 Klein LoRAs',
    blurb:
      'Klein LoRAs trained and deployed, but the Test Studio had no Klein '
      + 'generation lane, so clicking Generate from the board answered "no '
      + 'Z-Image model available" about a family you never picked. Klein now '
      + 'has a lane of its own: fixed-seed checkpoint and strength grids, the '
      + 'same as Krea and Z-Image, built on your configured Klein model, text '
      + 'encoder and VAE. Guidance is pinned where a distilled model wants it, '
      + 'so a swept CFG cannot burn a cell and make a good checkpoint look bad. '
      + 'FLUX.1 and Anima still have no lane, and now say so plainly instead of '
      + 'blaming Z-Image. Reported by lunchingfriar.',
    to: '/studio',
  },
  {
    id: '2026-08-26-klein-loras-report-as-deployed',
    date: '2026-08-26',
    title: 'Klein, FLUX.1 and Anima LoRAs finally report as deployed',
    blurb:
      'Deploying a FLUX.2 Klein LoRA worked, and then nothing believed it: the '
      + 'button never flipped to Deployed, Generate said the checkpoint was not '
      + 'deployed yet, and "deploy then generate" went green and instantly red. '
      + 'The file was written to the Klein folder and looked for in the Z-Image '
      + 'one, because the studio only knew three families while the app deploys '
      + 'six. Klein, FLUX.1 and Anima now read their own folders, and they also '
      + 'appear in the Test Studio family picker, where they were missing for '
      + 'the same reason. Reported by lunchingfriar.',
    to: '/canvas',
  },
  {
    id: '2026-08-25-icons-reach-the-bank',
    date: '2026-08-25',
    title: 'The Bank and the board now match the rest of the app',
    blurb:
      'The icon sweep had reached the shell, the settings and the dataset '
      + 'grid, but the Bank had been left on emoji: its quality chips, pass '
      + 'buttons, panel headings and watermark dialogs, plus the Canvas '
      + 'toolbar, the library group headers and the sort menus. They now read '
      + 'the same as everywhere else, at the same size, on every machine. Same '
      + 'buttons in the same places · only the glyph changed.',
    to: '/bank',
  },
  {
    id: '2026-08-25-selection-stops-tinting',
    date: '2026-08-25',
    title: 'Selecting an image no longer puts a colour film over it',
    blurb:
      'A selected image in the Bank used to be covered by a coloured overlay · '
      + 'which is a problem when the thing you are deciding on is the colour of '
      + 'the photo. Selection is now marked the way an editor marks a contact '
      + 'sheet: a pencil stroke in the corner and a ring around the frame, with '
      + 'the picture left alone. Same mark in the dataset grid, so the gesture '
      + 'reads the same on both.',
  },
  {
    id: '2026-08-25-review-resumes-where-you-clicked',
    date: '2026-08-25',
    title: 'Review picks up where you left off',
    blurb:
      'Starting ▶ Review from a tile halfway down a bank used to review that '
      + 'one shot and then jump back to image #1, so the only way to resume a '
      + 'triage was to decide on everything in between. It now continues from '
      + 'the shot you clicked, and the counter says where you actually are · '
      + '← still steps back over what you passed. Reported by nofaceman.',
    to: '/bank',
  },
  {
    id: '2026-08-25-safelight-icons',
    date: '2026-08-25',
    title: 'Real icons everywhere, instead of emoji',
    blurb:
      'Buttons, the navigation, the settings and workspace rails, the review '
      + 'lightboxes and the tile badges now use one drawn icon set instead of '
      + 'emoji. They look the same on every machine · emoji were rendered by '
      + 'your operating system, so the app never looked twice alike · and they '
      + 'stay legible at small sizes. Nothing moved: same buttons, same words, '
      + 'same places.',
  },
  {
    id: '2026-08-25-safelight-look',
    date: '2026-08-25',
    title: 'A new look: neutral darkroom greys, one amber accent',
    blurb:
      'The whole app moves to "Safelight": neutral, opaque greys inspired by '
      + 'photo-editing darkrooms · so the interface never tints the images you '
      + 'are judging · with a single amber accent replacing the old purple '
      + 'gradient, and a crisper typeface (Archivo). Same layout, same '
      + 'controls, calmer room.',
    image: 'docs/screenshots/release/2026-08-25-safelight.png',
  },
  {
    id: '2026-08-25-comfyui-submit-patience',
    date: '2026-08-25',
    title: 'Far fewer false "paused ComfyUI job" banners',
    blurb:
      'Sending a job to a busy ComfyUI used to give up after 10 seconds · and '
      + 'because the app could no longer tell whether the job had been accepted, '
      + 'it raised the paused-job banner that asks you to restart ComfyUI, often '
      + 'again on the very next try (reported by charlesangus on GitHub). The app '
      + 'now waits up to two minutes for a busy server to answer, and a ComfyUI '
      + 'that is simply not running fails the job cleanly so you can just retry · '
      + 'the banner is reserved for jobs whose outcome is genuinely unknown.',
    to: '/datasets',
  },
  {
    id: '2026-08-25-repair-lanpaint',
    date: '2026-08-25',
    title: '✦ Repair stops smearing · a real inpainting sampler under the mask',
    blurb:
      'Masked Repair used to condition Klein like an inpaint-trained model, which '
      + 'it is not, and the painted area came back a smeary mess (reported by '
      + 'charlesangus on GitHub). It now runs on LanPaint, a training-free '
      + 'inpainting sampler; the mask grows a few pixels so edges rebuild '
      + 'cleanly, and a localized repair travels as a native-resolution crop '
      + 'instead of a scaled-down full frame. One small install in Setup · the '
      + 'new "LanPaint sampler" row · then restart ComfyUI.',
    to: '/setup',
  },
  {
    id: '2026-08-24-crop-clears-dataset-framing',
    date: '2026-08-24',
    title: 'Crop a shot, and Composition forgets the old framing',
    blurb:
      'Cropping a body shot into a face used to leave Composition still counting '
      + 'it as a body. A crop now clears that shot type · the same way the Bank '
      + 'already does · so the image drops out of the mix until 📐 Classify framing '
      + 're-reads just the ones you cut. Untouched images stay as they were.',
    to: '/datasets?section=add',
  },
  {
    id: '2026-08-24-gallery-page',
    date: '2026-08-24',
    title: 'A Gallery of everything you ever generated',
    blurb:
      '🖼 Gallery in the top bar is one feed of every image the app made · Test '
      + 'Studio cells, Canvas previews, comparison runs and ✨ improvements · '
      + 'across every dataset, newest first, with filters (dataset, renders vs '
      + 'improved, 👍 liked). The viewer walks the feed with ‹ › or the arrow '
      + 'keys, shows everything a picture was made from, and carries the '
      + 'actions you already know: ⬇ Download under its lineage name, ✨ '
      + 'Upscale & improve (result lands at the top of the feed), and a Select '
      + 'mode to 🗑 delete misses or ⬇ ZIP a pick. The feed loads itself as '
      + 'you scroll towards its end. Built for the phone as much as the '
      + 'desktop.',
    to: '/gallery',
  },
  {
    id: '2026-08-24-settings-groups-everywhere',
    date: '2026-08-24',
    title: 'The rest of Settings gets the same organised layout',
    blurb:
      'Local tools, Captioning & quality, Training and Storage now open on the '
      + 'same clickable summary of collapsible groups Image engines got · '
      + 'training on another machine gets its own group away from concept '
      + 'face masking, the movable folders stand apart from the cleanup '
      + 'tools, and which groups you keep open is remembered per section. '
      + 'Every Settings link and search result still lands on its field: a '
      + 'collapsed group opens itself on the way. Scraping, Server and '
      + 'Maintenance keep their one or two cards flat · a summary there '
      + 'would just be noise.',
    to: '/settings/local-tools',
  },
  {
    id: '2026-08-24-use-these-improve-settings',
    date: '2026-08-24',
    title: 'Like a ✨ result? Make the next improves run the same way',
    blurb:
      'Open any Upscale & improve result (Gallery, checkpoint gallery, or '
      + 'pinned on the Canvas) and press ↩ Use these improve settings: the '
      + 'instruction, LoRA preset, strength, steps, output size and Klein '
      + 'model this image was made with become the app-wide improve settings '
      + 'again. New improvements record all of it from now on; older images '
      + 'restore what they carry (instruction + preset), and the toast names '
      + 'exactly which halves happened · a preset renamed or deleted since '
      + 'is said out loud instead of silently dropped. SeedVR2 results have '
      + 'no settings to restore and show no button.',
    to: '/gallery',
  },
  {
    id: '2026-08-24-engines-settings-groups',
    date: '2026-08-24',
    title: 'Image engines settings, organised into groups',
    blurb:
      'The section had grown into a wall of cards · which engines to offer '
      + 'sat next to Klein pins next to the improve prompt. It now opens on '
      + 'a clickable summary of six groups (Engines · Klein · Krea 2 · '
      + 'Generation LoRA presets · SeedVR2 · Prompts & improve tuning), each '
      + 'collapsible and remembered across visits. Every Settings link and '
      + 'search result still lands on its field · a collapsed group opens '
      + 'itself on the way.',
    to: '/settings/engines',
  },
  {
    id: '2026-08-24-improve-output-size-in-note',
    date: '2026-08-24',
    title: 'Pick the improve output size right under the ✨ button',
    blurb:
      'The ✨ Upscale & improve note now carries the Output size (MP) box · '
      + 'the same 0.5-8 MP value Settings edits (klein.improve_megapixels), '
      + 'changeable without leaving your images. App-wide, like the '
      + 'instruction and the LoRA preset beside it.',
    to: '/datasets?section=images',
  },
  {
    id: '2026-08-24-improve-lora-preset',
    date: '2026-08-24',
    title: 'Upscale & improve can now chain your LoRA presets',
    blurb:
      'The ✨ pass ran with its instruction and nothing else · your generation '
      + 'LoRA presets (Settings ▸ Engines) never applied to it. The improve '
      + 'note now has a LoRA preset picker next to the instruction editor: '
      + 'pick one and every Klein improve chains it after the consistency '
      + 'LoRA · the single pass, the 🔄 re-run and the batch alike, in every '
      + 'dataset (it is app-wide, like the instruction, and the panel says '
      + 'so). SeedVR2 stays a pure restoration. A renamed or deleted preset '
      + 'quietly runs as None, never a blocked pass · and the result records '
      + 'which LoRAs actually ran in its details.',
    to: '/datasets?section=images',
  },
  {
    id: '2026-08-24-bank-forgets-missing-images',
    date: '2026-08-24',
    title: 'A bank can now let go of images that are really gone',
    blurb:
      'The "no longer in the folder" warning used to have one remedy · Move '
      + 'folder · which did not help when the files were really deleted (a '
      + 'downloader that cleans up after itself, a by-hand tidy): the ghost rows '
      + 'failed to load for ever and kept counting against the bank\'s ceiling. '
      + 'The warning now also offers 🧹 Forget missing: after a fresh check and '
      + 'a confirmation with the exact count, the bank drops just those rows. '
      + 'Files on disk are never touched, and a disconnected drive is refused '
      + 'outright · it can never erase your triage.',
    to: '/bank',
  },
  {
    id: '2026-08-23-the-app-opens-lighter',
    date: '2026-08-23',
    title: 'The app opens on a bundle seven times lighter',
    blurb:
      'Every screen used to ship in one 3.4 MB file your browser had to fetch and parse '
      + 'before anything painted. Each page now loads its own, much smaller piece the first '
      + 'time you visit it · the initial load carries 0.5 MB · and this 🎁 panel keeps only '
      + 'recent news up front, with a "Show older updates" button that fetches the 500-entry '
      + 'history on demand. If a tab is open across an "Update & restart", the first click '
      + 'after the update reloads once by itself instead of dying on files that moved.',
  },
{
    id: '2026-08-23-studio-guest-checkpoints',
    date: '2026-08-23',
    title: 'Test their LoRA next to yours, same prompt and seed',
    blurb:
      'The Test Studio could only tick epochs you trained here, so a character LoRA from another trainer had nowhere to sit in the grid. Compare with other LoRAs (under Checkpoints to test) adds files from your ComfyUI loras folder as their own rows · not stacked on yours · with the same prompt, seed and strengths. Tick any of yours and any of theirs; the counts do not have to match. Their trigger is not injected, so the comparison is the prompt you typed. (Contributed by @OneCodingDude.)',
    to: '/studio',
  },
{
    id: '2026-08-23-setup-model-check-reads-the-pickers-truth',
    date: '2026-08-23',
    title: 'The Setup model check now reads exactly what the pickers read',
    blurb:
      'Setup had its own way of scanning your model folders · one level deep, with its own '
      + 'family rules · while the pickers and the generate path had long moved to the full '
      + 'recursive scan. So a model filed two folders down generated fine but showed ✗ in '
      + 'Setup, and a Z-Image build in a hyphenated Z-Image folder showed ✓ in Setup while '
      + 'the Test Studio picker could not see it. One scan now feeds all three · what Setup '
      + 'checks is what the pickers offer is what Generate loads · and the hyphen spelling '
      + 'is recognised everywhere.',
    to: '/setup',
  },
{
    id: '2026-08-23-runpod-pod',
    date: '2026-08-23',
    title: 'Run the whole studio on a rented RunPod GPU',
    blurb:
      'Point a RunPod pod at the GPU image and reach the studio, the Image Bank and ComfyUI generation '
      + 'from any browser, with your datasets on a network volume that survives restarts. Nothing '
      + 'TRAINS on the pod: ai-toolkit is not in the image, and this build has no rented-GPU lane to '
      + 'fall back on · train on your own machine, or point the pod at it. Set LDS_PUBLIC=1, because a '
      + 'pod hostname is public. The guide is honest about what has not been measured on real hardware '
      + 'yet, and turns a proxy 404 into the exact log line that explains it. Along the way the studio '
      + 'learned to create its data folder instead of only checking it, which fixes any install pointing '
      + 'LDS_DATA_DIR at a location that does not exist yet. (Contributed by @Cyberschorsch.)',
  },
{
    id: '2026-08-23-public-bind-token',
    date: '2026-08-23',
    title: 'Reaching the studio over the internet now always asks for a token',
    blurb:
      'Running the studio on a public address · a rented GPU box, a tunnel · used to be open to anyone '
      + 'who found the URL, because the token gate is off by default for trusted home networks. Set '
      + 'LDS_PUBLIC=1 and the gate is forced on, a token is generated for you, and Settings shows it '
      + 'instead of a switch that does nothing. (Contributed by @Cyberschorsch.)',
    to: '/settings/server',
  },
{
    id: '2026-08-23-preview-steps-and-cfg',
    date: '2026-08-23',
    title: 'Set how your training previews are rendered · steps and CFG',
    blurb:
      'Advanced options now carries a Preview quality pair: how many steps a preview image '
      + 'gets, and at what guidance. Until now both were fixed by the base you picked, which '
      + 'is right for the models the studio ships and wrong the moment you train on something '
      + 'else · a distilled model wants 8 steps and an undistilled one wants 25, and at the '
      + 'wrong number your previews come back either as unfinished sketches or slower than the '
      + 'training they interrupt. Leave the boxes empty and nothing changes: they show the '
      + 'default your base resolves to. They also work when continuing a run, full-state resume '
      + 'included, because they only touch the picture and never the weights. '
      + 'Suggested by charlesangus (GitHub #46).',
    to: '/datasets',
  },
{
    id: '2026-08-23-drop-in-extensions',
    date: '2026-08-23',
    title: 'Drop a local extension in, and it loads at boot',
    blurb:
      'A new backend/extensions/ folder loads optional local packages at start: each one '
      + 'registers its own API routes and can mount its own UI script, and the app lists what '
      + 'loaded. Nothing changes on a normal install · the folder does not exist, and it can '
      + 'never reach a release bundle (three separate locks, each pinned by its own test). An '
      + 'extension is code you place on your own machine, trusted like the app itself; it loads '
      + 'behind the access-token gate, a broken one is skipped instead of taking the app down, '
      + 'and LDS_EXTENSIONS=0 turns the whole mechanism off. The contract is documented in '
      + 'docs/guide/extensions.md.',
  },
{
    id: '2026-08-23-bank-datasets-and-studio-fit-a-phone',
    date: '2026-08-23',
    title: 'The Bank, the Datasets and the Test Studio now fit a phone',
    blurb:
      'The same measuring pass that fixed the Canvas has been run over the three pages you '
      + 'actually live in, at five real screen sizes, and what it found is fixed. Every button, '
      + 'chip and menu item on those pages is finger-sized below desktop widths. The Bank header '
      + 'gives the screen back on a phone: the counters and the action row scroll on one line '
      + 'instead of stacking, and a phone held sideways gets a one-row header. The passes panel '
      + 'no longer opens itself on a phone (it was 1 500 px tall there) and, below desktop '
      + 'widths, folds everything that is not a pass button so the passes stay one tap away. '
      + 'In a dataset, the two chip rails no longer touch, and the in-section shortcuts fold on '
      + 'a phone held sideways · the section buttons still reach every panel. Nothing changes on '
      + 'a desktop.',
    to: '/bank',
  },
{
    id: '2026-08-22-typed-captions-survive-a-forced-pass',
    date: '2026-08-22',
    title: 'A forced re-caption no longer overwrites what you typed',
    blurb:
      'The caption editor has promised since the day it shipped that a hand-written caption '
      + 'survives a forced 🔄 Re-caption. The Bank kept that promise; the dataset overwrote '
      + 'everything on every forced batch, your own words included. Both surfaces spare them '
      + 'now · and a caption you type WHILE an image is still being captioned wins over the '
      + 'answer that comes back for it. Naming images explicitly stays the way to re-caption '
      + 'them anyway, which is what the identity-leak panel does.',
    to: '/datasets?section=captions',
  },
{
    id: '2026-08-22-scene-prompts-from-a-dataset',
    date: '2026-08-22',
    title: 'Replay your own dataset’s captions as scenes, not just a bank’s',
    blurb:
      '🎬 Scenes could run a BANK’s captions in order · which meant the sequence you most '
      + 'wanted to replay, the one in the dataset you captioned and curated yourself, was the '
      + 'one place it would not read from. The section under the prompt (Test Studio and the '
      + 'board’s 🎨 Generate) now starts with two buttons, 🗃 Bank and 📁 Dataset: pick either, '
      + 'load its captions in order · each card showing the image it came from · tick the ones '
      + 'you want, and every ticked scene becomes one pass of the same run. Everything else is '
      + 'unchanged, deliberately: same checkpoints, same settings, same seed, and an image with '
      + 'no caption is still skipped and counted rather than guessed. A dataset reads its KEPT '
      + 'and pending images only · the ones you rejected stay out, because you already answered '
      + 'that question. And the captions ride without the trigger word, exactly as they are '
      + 'stored, so the run prepends the trigger of the LoRA you are actually testing: scenes '
      + 'written for one character replay against another.',
    to: '/studio',
  },
{
    id: '2026-08-22-local-engine-identity-prompt-named-for-both',
    date: '2026-08-22',
    title: 'The identity prompt says it is Krea 2’s as well as Klein’s',
    blurb:
      'Settings ▸ Image engines has one box holding the instruction that keeps a subject’s '
      + 'face identical while the shot is restaged. Klein and Krea 2 Edit have always BOTH read '
      + 'that one text · they share a single prompt assembly · but the box was labelled for '
      + 'Klein alone, so Krea 2 users reasonably concluded it was not theirs and left it alone. '
      + 'The card, the box and its Help topic now name both engines. Nothing about what is sent '
      + 'changed; only the words did, and the words were the whole problem.',
    to: '/settings/engines',
  },
{
    id: '2026-08-22-generation-queue',
    date: '2026-08-22',
    title: 'Line your work up instead of waiting on it',
    blurb:
      'Starting a generation no longer switches off the others. Fire an ✨ Upscale & improve '
      + 'batch, then launch a ⚡ Generate, then retry a tile · they queue behind each other and '
      + 'run in turn, instead of greying out the whole workspace until the first one finished. '
      + 'A new dock in the bottom-left corner shows that queue for the first time: what the GPU '
      + 'is working on right now, what is waiting behind it and where each job came from · the '
      + 'dataset, the Test Studio, the Canvas or the Bank. You can send one job to the front, or '
      + 'cancel it, without stopping the batch it belongs to. The dock stays out of sight while '
      + 'the queue is empty. Suggested by charlesangus (GitHub #44).',
    // The picture missed its train: the mechanism, the screenshot and this entry
    // all shipped in v2026.08.22, but nobody wrote the line joining them, and
    // release notes select ids that are NEW in a tag — so this pairing exists to
    // satisfy the both-directions contract, not to appear in a past release.
    // Rule 5 in the header is the fix going forward: wire the field before the tag.
    image: 'docs/screenshots/release/generation-queue-dock.png',
  },
{
    id: '2026-08-22-dataset-watermark-scan-runs-again',
    date: '2026-08-22',
    title: '🧽 Find watermarks runs again on a dataset',
    blurb:
      'The dataset scan stopped on its very first image when it ran through the detector: it '
      + 'was reading one field fewer than the scan hands back, while the Bank read them all. '
      + 'Fixed · and pinned by a test that reads BOTH surfaces, so the two cannot drift apart '
      + 'again without something going red.',
  },
{
    id: '2026-08-22-bank-stops-filing-distant-faces-too-small',
    date: '2026-08-22',
    title: 'The Bank stops filing distant faces as “too small”',
    blurb:
      'A head in a full-body shot reaches the face model a few pixels wide however large the '
      + 'file is, because the detector fits the whole frame into its window before it looks. '
      + 'The dataset scorer already rescued those by looking again at a crop around the head; '
      + 'the Bank did not, and left them unscored. Same rescue on both surfaces now, with the '
      + 'same numbers, held together by one test.',
  },
{
    id: '2026-08-22-a-base-model-filed-deeper-than-one-folder-is-found',
    date: '2026-08-22',
    title: 'A Krea or Klein base model filed two folders deep is found, like ComfyUI finds it',
    blurb:
      'If you named a “Base model file” that sat more than one folder deep · a folder inside '
      + 'your Krea folder · the app looked only one level down, did not find it, and refused to '
      + 'run with “not on disk” about a file that was right there (and before that guard '
      + 'existed, it quietly generated with a different Krea build instead). The Test Studio '
      + 'already saw those files; Generate did not. Both now look as deep as you have filed '
      + 'things, in the same folders and the same order ComfyUI itself searches · so what the '
      + 'Studio lists is what Generate can load, and a name you type resolves wherever it sits. '
      + 'When two files share a name, the shallower one wins, and a `.git` folder is skipped '
      + 'exactly as ComfyUI skips it.',
    to: '/settings/engines',
  },
{
    id: '2026-08-20-viewer-pinch-zoom',
    date: '2026-08-20',
    title: 'Zoom into a render to see whether it actually got the detail right',
    blurb:
      'Folding the details away gave the picture the window on a tablet and a desktop, and '
      + 'barely moved on a phone held upright · measured, 35 % of the screen became 39 %. The '
      + 'panel was never the limit there: a 4:3 render on a 412-px screen already has the whole '
      + 'width, so seeing more means magnifying, not folding. The image viewer now zooms. Pinch '
      + 'it, double-tap it, or roll the wheel on a desktop, then drag to move around; a second '
      + 'double-tap, Esc, or the ⤾ chip that appears puts it straight back. It zooms around your '
      + 'fingers, so pinching on a face makes that face bigger instead of the middle of the '
      + 'picture, and it stops exactly where the file does · one screen pixel per stored pixel, '
      + 'never magnified guesswork you could mistake for detail. The picture can never be '
      + 'dragged off the screen either: it always covers the window, so there is no way to end '
      + 'up looking at black with no way back. Every render opens at fit, including the next one '
      + 'you flip to.',
  },
{
    id: '2026-08-20-scene-prompts-from-a-bank',
    date: '2026-08-20',
    title: 'Run a bank’s captions in order, as one batch',
    blurb:
      'The 🎲 shortcut draws ONE caption at random · the right tool for a bag of images, the wrong one when the ORDER is the point: a storyboard, a shoot, a chapter read page by page. Both generation panels (the Test Studio and the board’s 🎨 Generate) now have 🎬 Scenes from a bank under the prompt: pick a bank, load its captions in bank order · each shown with the image it came from · tick the ones you want, and every ticked scene becomes one pass of the same run, in order, alongside anything you ticked in the prompt history. Same checkpoints, same settings, same seed, so the scenes stay comparable. An image with no caption is skipped and counted rather than guessed, and the button and the counter say how many passes before you click.',
    to: '/canvas',
  },
{
    id: '2026-08-20-lightbox-hide-the-details',
    date: '2026-08-20',
    title: 'Put the details away and give the render the screen',
    blurb:
      'The image viewer shows you what a render was made from · seed, settings, prompt · and '
      + 'that panel is the point of it. It is also not what you want on screen while you are '
      + 'actually looking at the picture: measured on a phone the render was drawn at 35 % of '
      + 'the screen, and on a tablet held sideways the same 35 %, with the panel taking the rest. '
      + 'There is a new ⤢ button beside the ✕ that folds the whole panel away · and tapping the '
      + 'picture does it too, the gesture every photo viewer already has. The picture then takes '
      + 'the entire window, frame and padding included: 90 % of a tablet held sideways, 84 % of a '
      + 'desktop window. Tap again, or press ⓘ, and everything comes back exactly where it was · '
      + 'including while you flip from one render to the next, so comparing two crops does not '
      + 'mean re-hiding the panel each time.',
  },
{
    id: '2026-08-20-group-the-grid-by-shot-type',
    date: '2026-08-20',
    title: 'Compare like with like: group the grid by shot type',
    blurb:
      'The grid shows your images in the order they arrived, which means a face shot, then a back shot, then two bodies, then another face · and every question you actually ask at that point is about ONE kind at a time: do I have too many of these, not enough of those, and which of these near-identical ones do I keep? The Sort menu above the grid has two new entries. Shot type puts every face shot in one run, then the busts, then the bodies, then the backs, in the same order the Composition bar counts them; images the 📐 Classify framing pass never reached gather at the end rather than in the middle. Shot type, then face similarity ↓ is the same grouping with the closest to your reference at the head of each run, so you walk down a kind and the ones to cut are waiting at its end. Like every sort here it only reorders: the filters still decide which images are shown, the counts do not move, and select-all and the ⟨ ⟩ arrows follow what is on screen. (Asked for by .samexit on Discord.)',
    to: '/datasets?section=images&panel=review',
  },
{
    id: '2026-08-20-edit-a-custom-shot',
    date: '2026-08-20',
    title: 'Edit a custom shot instead of retyping it',
    blurb:
      'A shot card you wrote is a whole sentence · outfit, pose, setting, light · and until now the only way to change one word of it was to delete the card and type the other forty again. Worse, the card that came back was a different card: it landed at the end of the row, unselected, so a typo cost you your place in a selection you had spent minutes building. Every card you authored now has an ✏️ next to its ✕, in the ✨ Custom group and in the 📥 Imported one alike, so saving a card for good with ⇪ Keep no longer takes its pencil away. Press it and the words come back into the ✨ Custom shot box below, with the framing you picked; change what you want and Save puts the card back exactly where it was, still selected. Cancel leaves it untouched. Two things do not carry over, both on purpose: the ✓×N tally on the card, because those images were generated from the words you just replaced, and a name you wrote yourself in an imported catalog, which is kept exactly as you typed it while the auto-named cards follow their prompt. (Asked for by .samexit on Discord, twice: the second time to say that ⇪ Keep was hiding the button.)',
    to: '/datasets?section=add&panel=generate',
  },
{
    id: '2026-08-20-coverage-chips-show-their-images',
    date: '2026-08-20',
    title: 'Click a coverage chip to see exactly those images',
    blurb:
      'The 🔍 Coverage panel could tell you that three captions mention a profile. It could not tell you WHICH three, so acting on it meant scrolling a grid of two hundred looking for them · the panel was easy to read and hard to use. Every chip with a count is now a button: click frontal 35, or nude 7, or backlit 1, and the grid opens showing exactly those images, with 🔍 profile · camera view in the filter bar and clear all beside it. It composes with everything already there, so filter to the profiles and Sort ▸ Shot type puts what is left in order. The images you get are the ones the number counted and no others: rejected and failed pictures are outside the panel, so they stay outside its filter. A chip showing zero stays a plain chip, because there is nothing to show you and the answer to that gap is generating, not filtering. Still advice only: it changes what you are looking at, never what your images are. (Asked for by .samexit on Discord.)',
    to: '/datasets?section=add&panel=generate',
  },
{
    id: '2026-08-20-caption-appearance-policy',
    date: '2026-08-20',
    title: 'Choose whether hair, makeup, facial hair and glasses bind to the trigger',
    blurb:
      'What a caption does not name binds to the trigger, and Extra instructions could not '
      + 'change that: hair was always forbidden, makeup was never asked for, and mascara still '
      + 'baked in. Captions ⚙️ Options on a character dataset now has Appearance in captions · '
      + 'Omit or Describe for hair, makeup and nails, facial hair, and glasses. Face, eyes, '
      + 'skin, age, gender and ethnicity stay omitted. Untouched datasets keep the classic lock '
      + 'until you flip a row; then makeup defaults to Describe so it cannot silently bind. '
      + 'Re-caption to apply. Suggested by Sam Exit and Meeseeks (Discord).',
    to: '/datasets?section=captions',
  },
{
    id: '2026-08-20-canvas-room-to-work',
    date: '2026-08-20',
    title: 'The ◉ Canvas gets its screen back on a phone',
    blurb:
      'The board is the whole point of the page, and on a phone it was getting half the screen: '

      + 'the filter bar wrapped onto two rows, the toolbar under it onto two more, and the page '

      + 'title repeated a word the nav bar was already highlighting. Measured on a 412-px phone, '

      + 'the board had 297 px to work in · 50 % of the page. It now has 451, which is 76 %, and on '

      + 'a folding phone opened out it goes from 57 % to 72 %. Nothing was taken away to get there. '

      + 'The toolbar is ranked instead: zoom, Fit and 🎨 Generate stay where your thumb is, and a new '

      + '⋯ button holds ✦ Tidy up, 💾 Layouts, 📷 PNG, 🔌 external LoRAs, ⏏ Undeploy, the colour key, '

      + 'the machine load and the full list of board gestures · as a sheet that floats over the '

      + 'board, so opening it never pushes the board down. ⋯ shows a badge when an external LoRA is '

      + 'on the board, so nothing it holds can go quietly. The chips in there carry their words '

      + 'again, and CPU/GPU/VRAM now reads from a phone too · which is the screen you check the '

      + 'machine from when you are not sitting at it. The desktop toolbar drops to a single row as '

      + 'well, because that ~500-character gesture line had been giving it a second one at every '

      + 'width, 1920 included.',
    to: '/canvas',
  },
{
    id: '2026-08-19-video-temporal-coherence',
    date: '2026-08-19',
    title: 'Find the shots that are secretly two shots',
    blurb:
      'Shot detection cuts on a change big enough to see. The ones it misses are the soft ones · a dissolve, a match cut, a new angle inside the same room · and each one leaves behind a “shot” that is really two scenes. It is the worst kind of training example, because it teaches the model a transition nobody asked for, and you cannot catch it by scrolling: the thumbnail is one of the two halves and looks perfectly fine. The 🎬 Video bank now checks every shot for this by itself, at the end of 🔎 Find scenes, and it costs nothing at all · no decoding, no model, no GPU, no button. It compares a shot’s first frame to its last using vectors that pass already cached, so a bank you embedded weeks ago gets its reading by clicking 🔎 Find scenes again. Each shot gains a scene coherence number (1.00 means its ends are the same picture), and 🎚 Quality cuts gains a Scene coherence floor that flags anything below it as “Cut inside the shot” · then ✂ Split here does the repair. Empty by default, and the Guide is blunt about why: this is a ranking, not a verdict. Measured against shots of the same length, a cut at 0.80 catches about a third of the double shots and flags about one honest shot in seven, so use it to choose what to look at first. Long takes score lower whether or not anything was cut, which the panel says out loud.',
    to: '/video-bank',
  },
{
    id: '2026-08-19-video-camera-motion',
    date: '2026-08-19',
    title: 'Sort your shots by what the camera did',
    blurb:
      'A video LoRA learns camera language along with everything else, and until now there was no way to see any of it: a bank of a thousand shots gave you no answer to “which of these are locked off” or “where are the handheld ones”. The 🎬 Video bank has a new 🎥 Camera pass. It tracks every frame of every shot and labels what the camera did · pan left, pan right, pan up, pan down, zoom in, zoom out, static shot, handheld shot · using the same words the video trainer itself uses, so a label here means the same thing there. Three more are ours: rolling, slideshow (a photograph panned across rather than filmed) and subject moves. The labels appear on each thumbnail and as a new 🎥 Camera row of filters above the gallery, which composes with the ⚑ flag chips · “shaky shots that also pan right” is one click each. Nothing is ever rejected: these are descriptions, not faults, because the wobble one person is filtering out is exactly what the next person is training on. If you do want to cut on it, 🎚 Quality cuts gains a Camera shake threshold, empty by default like the rest. The pass runs on the CPU at about fifteen times real time and needs only the video decode extra, which now installs OpenCV alongside PyAV · press Install on the video row in Setup if it shows a ✗. Honest limits, stated in the app too: a pivot and a slide look identical in a flat picture so both are called a pan, orbits are not detected at all, and a real pan across a wall or a horizon can read as a slideshow because it has no depth either.',
    to: '/video-bank',
  },
{
    id: '2026-08-19-video-burst-triage',
    date: '2026-08-19',
    title: 'Triage a video bank one keystroke per shot',
    blurb:
      'A two-hour rush becomes three hundred shots, and until now judging them meant three gestures each: click a tile, click ✓ or ✕, come back to the grid. The 🎬 Video bank has a new ⌨ Burst mode above the gallery. Turn it on and one tile carries a cursor · K keeps it, R rejects it, P puts it back to untriaged, S or → moves on without deciding, ← steps back. They are the same keys as the image bank\'s ▶ Review, so the reflex you already have works here. The cursor then jumps to the next shot you have NOT judged yet, which on a half-triaged bank is most of the speed; untick Auto-advance and it stays put so K then R corrects the same shot. It never wraps silently: when nothing untriaged is left ahead, the bar says how many are still behind you and Home goes back to the first. U undoes the last decision and moves the cursor onto that shot so you can see what it fixed, ten steps deep, always restoring what the shot actually was before · undoing a reject on a shot you had kept puts the keep back. The offer sits in the bar rather than in a toast, because at one keystroke a second a toast is replaced before it can be read. Your keys never wait for the network either: the tile flips at once and the decisions are sent behind you, one request at a time, with a run of identical verdicts going out as a single batch and a "saving N" counter so a run that has ended is never mistaken for a run that is saved. Press ? for the full list, and nothing fires while you are typing in the search box or a threshold field.',
  },
{
    id: '2026-08-19-video-ai-check',
    date: '2026-08-19',
    title: 'See which shots may have been generated rather than filmed',
    blurb:
      'A scrape in 2026 brings back generated video mixed in with the real thing, and it is invisible at thumbnail size · a clean, well-lit, well-framed synthetic clip passes every other check in the bank. It is worth finding: published curation work reports that even under a tenth of a corpus being synthetic measurably degrades what a model learns from it. The 🎬 Video bank has a new 🤖 AI check: it looks at two contiguous seconds of each shot and measures how erratically the motion changes, because real footage is full of small irregularities and generated footage tends to be smoother than the world. Shots that come out suspiciously smooth get a “May be AI-generated” chip, against a new cut in 🎚 Quality cuts that is empty by default and applied as you move it with nothing rescanned. Read as a hint and never as a verdict: on re-compressed material · which anything scraped is · the best blind-evaluated detectors in the field are right about three times in four, and this one has never been measured against 2025-and-later generators. Nothing is ever rejected or deleted on it. Runs on the CPU, so it can check a bank while a training owns your card, and it needs the same ✨ Score interpreter the look score already uses.',
    to: '/video-bank',
  },
{
    id: '2026-08-18-video-safe-zone',
    date: '2026-08-18',
    title: 'See the black bars and the subtitles before your LoRA learns them',
    blurb:
      'A subtitle sits in the same rectangle of every frame of every clip from the same source, so it is among the first things a LoRA learns to draw · and at thumbnail size you cannot see it. Neither are the letterbox bars on a vertical video somebody padded into 16:9. The 🎬 Video bank has a new 🔳 Safe zone pass: it looks at three frames of each shot, measures the flat bands on all four sides, reads any text that HOLDS STILL across those frames (a passing shop sign is scene content and is left alone), and works out how much of the frame a crop would leave you. Three new cuts in the thresholds panel · letterbox share, burned-in text share, usable frame floor · all empty by default, all applied as you move them with nothing rescanned. Reading text needs one small CPU package from Setup; without it the pass still measures the bands and says so rather than pretending it found none.',
    to: '/video-bank',
  },
{
    id: '2026-08-18-video-look-score',
    date: '2026-08-18',
    title: 'Your shots now carry a look score · for free',
    blurb:
      'The video bank could tell you a shot was sharp, lit and moving; it could not tell you it was ugly. 🔎 Find scenes now also rates how each shot LOOKS, using the same LAION aesthetic model · and the same ~1-10 scale · the image Bank’s ✨ Score puts on a still. It costs nothing extra: the rating is read off the frame vectors that pass already caches, so no video is decoded twice and your GPU is never touched. Already embedded a bank? Click 🔎 Find scenes again and it rates the whole thing in seconds, without re-reading a single file. The new Aesthetic floor sits in 🎚 Quality cuts, empty by default · preview 4 against your own bank first; the published LAION cuts (4 casual, 4.75 strict) were set for filtering a web crawl, and real rushes sit well above them. A shot with no rating is never flagged.',
    to: '/video-bank',
  },
{
    id: '2026-08-18-video-defect-sweep',
    date: '2026-08-18',
    title: 'Spot the footage that has already been through the mill',
    blurb:
      'A clip that was uploaded, re-encoded and re-uploaded three times carries damage a thumbnail cannot show you · and a LoRA learns it first, because it sits identically on every frame of every shot from that file. The 🎬 Video bank has a new 🩻 Defects pass: one sweep per source file finds frames that were simply delivered twice (what 24 fps material uploaded as 30 fps looks like), the macroblock grid showing through a hard squeeze, and edges that stay soft at FULL size. That last one is the important one · the sharpness floor measures a small analysis copy, where footage upscaled from 480p and the genuine 1080p are the same picture, so until now nothing in the app could tell them apart. Three new cuts in 🎚 Quality cuts, all empty by default, all applied as you move them with nothing rescanned. Each file card also shows how hard it was squeezed, in bits per pixel. Needs ffmpeg, which the video extra already installs.',
    to: '/video-bank',
  },
{
    id: '2026-08-18-the-app-gets-back-up-after-a-crash',
    date: '2026-08-18',
    title: 'The app gets itself back up after a crash',
    blurb:
      'Some deaths are not something the app can catch: an antivirus hook faulting inside an image library, or a native crash in one of the GPU extensions, kills the whole process outright · no error, no message, and until now it simply stayed down until you noticed and started it again. Launched from start.bat, it now comes back on its own, says in the console that it crashed rather than pretending nothing happened, and gives up after a few deaths in a row so an app that is broken at startup cannot loop forever. Set LDS_SUPERVISE=0 to run without it.',
  },
{
    id: '2026-08-18-scrape-videos-into-a-video-bank',
    date: '2026-08-18',
    title: 'Fill a video bank straight from the web',
    blurb:
      'The scraper could already SEE videos · RedGifs, Erome, Picazor, TikTok, X, Civitai all list them · and the picker threw every one of them away, so the only way to triage a clip you found online was to download it by hand, drop it in a folder and point a bank at that folder. 🎬 Video bank now has its own 🕸 Scrape the web panel: paste a link, pick the clips, and they land in a bank ready to be cut into shots. Nothing is judged on the way in · length, motion and sharpness stay for the bank’s own passes, exactly like the image side. Send them to a brand new bank, which gets a folder of its own, or to any bank you already have · including one pointed at your own footage, where the clips are simply added to that folder. The picker names the folder before you start.',
    to: '/video-bank',
  },
{
    id: '2026-08-18-repair-with-a-brush',
    date: '2026-08-18',
    title: 'Paint over what should go, instead of boxing it',
    blurb:
      'A rectangle is the wrong shape for a necklace, a pair of glasses or a bra strap · it hands the model a square full of face it was never asked to touch. ✦ Repair now has a 🖌 Brush next to its ▭ Box: paint over the thing, say what should be there, and the whole picture goes to Klein with your painted mask, so it reconstructs while actually seeing the face around it. The box is still there and still the default · it is quicker, and better for a mark in a corner. Everything outside what you painted keeps its original bytes, exactly as before. (Contributed by OneCodingDude on GitHub.)',
    to: '/datasets',
  },
{
    id: '2026-08-18-microcopy',
    date: '2026-08-18',
    title: 'Screens say less of what you can already see',
    blurb:
      'Image bank, Video bank and Training runs no longer open with a concept paragraph · the title already names the place. Settings sections dropped the blurb under each heading. ▶ Review and Select all are the button; the extra words live in the tooltip. Each pass dialog opens on one line of what it does. Launch all, Move folder, Promote, Devices and the folder picker already dropped the restating paragraphs. Help and the Guide still carry the long version.',
    to: '/bank',
  },
{
    id: '2026-08-18-launch-all-dup-default',
    date: '2026-08-18',
    title: 'Launch all only auto-rejects duplicates unless you tick more',
    blurb:
      '🚀 Launch all used to tick Blurry and Flat as well as Duplicates, so an overnight run could bin soft or plain shots you still wanted to judge. Auto-reject now starts with only ≈ Duplicates on; the quality flags are there, off, for the banks where you do want them. The dialog also dropped the paragraph under the title · the pass list already says what will run.',
    to: '/bank',
  },
{
    id: '2026-08-18-face-analysis-can-use-the-gpu',
    date: '2026-08-18',
    title: 'Analyze faces can use your GPU · and says when it is working',
    blurb:
      'Two fixes to the same screen. 🎭 Analyze faces spent its first stretch fingerprinting every image before it told you anything, so a big dataset looked frozen and the banner fell back to claiming your GPU was busy and ComfyUI paused · neither of which was true. It now names itself and counts from the first second. And it can finally use the GPU: the Image bank’s face pass already could, this one was pinned to CPU. One setting now governs both (Settings ▸ face scoring device, `auto` by default), and a GPU run goes through the same exclusive window as every other GPU pass, so it can never compete with a training. Nothing changes unless you install `onnxruntime-gpu` into the face interpreter · the standard install ships the CPU build and stays on CPU, exactly as before.',
    to: '/datasets',
  },
{
    id: '2026-08-18-cleaning-keeps-the-zones-you-drew',
    date: '2026-08-18',
    title: 'The zones you draw by hand survive a clean',
    blurb:
      'When 🚩 Find watermarks missed a mark, you could draw the zone yourself · and a successful 🧽 Clean then deleted what you had drawn. Nothing said so, and it only cost you later: ↩ Restore original brings the watermarked picture back so you can clean it again, usually with the other engine, but the retry no longer had your zones and quietly fell back to the box the detector got wrong in the first place. Your zones now survive both steps, so a second attempt starts exactly where you left off. (The Bank already worked this way.)',
    to: '/datasets',
  },
{
    id: '2026-08-18-canvas-one-grid-per-checkpoint',
    date: '2026-08-18',
    title: 'Pinned batches land as one grid per LoRA',
    blurb:
      'Generate a batch on the Canvas with several LoRAs selected and pin the results: each LoRA now gets its own grid on the board instead of everything fusing into one strip where the batches were indistinguishable. The epochs of one LoRA still share its grid · that side-by-side is the point · and prompts and separate launches keep their own grids too. Boards pinned before this keep drawing exactly what they drew.',
    to: '/canvas',
  },
{
    id: '2026-08-18-browse-in-app',
    date: '2026-08-18',
    title: 'Browse for a folder inside the app, not in Explorer',
    blurb:
      '📂 Browse on Create bank, the video bank, and Move folder used to open the Windows folder dialog on this machine. It now opens the in-app folder list: drives, Up, a path you can paste, and Use this folder. Pasting a path into the field still works. Dataset folder-import still uses the native dialog, because that flow is a one-shot pick with no field beside it.',
    to: '/bank',
  },
{
    id: '2026-08-18-bank-portrait-thumbs',
    date: '2026-08-18',
    title: 'Bank thumbnails are portrait now, like the photos',
    blurb:
      'Image-bank tiles used to be a short landscape crop · a 3:4 photo of a person lost everything below the collarbone, which is exactly the framing you are there to judge. Every bank thumbnail is now a 3:4 portrait box: the grid, the cards on the bank list, and the duplicate picker. Landscape shots are still centre-cropped, not squashed. Small vs medium tiles still means more or fewer per row.',
    to: '/bank',
  },
{
    id: '2026-08-18-bank-decision-bar',
    date: '2026-08-18',
    title: 'Keep and Reject sit even on the selection bar',
    blurb:
      'Selecting thumbnails used to grow a wrapping jumble: Keep was a different width from Reject, Undecided and the rotate icons spilled onto a second row, and Clear sat alone on the right. Keep and Reject now share one even row, Skip (set them back to undecided) and CLR (clear the ticks) share the next, and the rotate buttons sit as a compact pair next to the count.',
    to: '/bank',
  },
{
    id: '2026-08-18-bank-curate-chips',
    date: '2026-08-18',
    title: 'Bank chips and buttons sit in even rows, without the trailing dots',
    blurb:
      'The Bank’s Curate row used to wrap four different-width pills plus a half-width Coverage advice chip, each labelled with a trailing ellipsis. The four actions now share a two-column grid, Coverage advice takes the full row underneath, and the idle labels are just the action · Auto-reject included. The same cleanup landed on the header: the counters sit in even chips with the semantic-ready line on its own full-width row, Filters / Passes / Launch all share one row, Promote / Delete rejected share the next, and Move folder, Launch all and Promote dropped the dots. Busy states still say when they are working.',
    to: '/bank',
  },
{
    id: '2026-08-18-auto-triage-says-why-its-empty',
    date: '2026-08-18',
    title: 'Auto-triage stops vanishing without a word',
    blurb:
      'The 🎯 Auto-triage bar used to disappear entirely whenever it had nothing to do · and four completely different situations looked identical: you had never run 🎭 Analyze faces, the pass could not score any of your images, you had already decided every one of them, or a decision filter was simply hiding the undecided ones. It now stays put and tells you which of the four it is, including how many scored images your current filter is hiding, so "nothing happens" is never left for you to guess at.',
    to: '/datasets',
  },
{
    id: '2026-08-18-analyze-faces-in-wider-shots',
    date: '2026-08-18',
    title: 'Face scores for your full-body and bust shots, not just the close-ups',
    blurb:
      '🎭 Analyze faces used to skip almost every wide shot: it asked the head to fill 6% of the frame, which describes your camera rather than the face · the same head passed on a small photo and failed on a big one. It now judges the head in actual pixels, and when a head is small in frame it takes a second look zoomed in on it, at the photo\'s own resolution, instead of at the shrunk-down copy the detector normally sees. Full-body and bust shots get a real score, so 🎯 Auto-triage and the “Face similarity” sort finally cover them. True profiles are still left unscored on purpose · a turned head can\'t be compared honestly, so it stays your call. (Reported by .samexit on Discord.)',
    to: '/datasets',
  },
{
    id: '2026-08-17-watermark-review-on-a-phone',
    date: '2026-08-17',
    title: 'Review watermarks from your phone without squinting',
    blurb:
      'Opened on a phone, the watermark review gave the photo about a third of the screen and spent the rest on controls · including a model picker and a permanent text field · so the one thing you were there to judge was the smallest thing on screen. The picture now gets the screen: 🧽 Clean, ✓ Not a watermark, ✕ Reject and the arrows stay put, and the setup controls (zone editor, crop-or-repaint, engine, model) fold behind one “Zones & engine” button. Nothing moves on a desktop, and anything explaining why a button is greyed out stays visible at every size.',
    to: '/datasets',
  },
{
    id: '2026-08-17-undo-a-repair',
    date: '2026-08-17',
    title: 'Undo a repair, and try another description',
    blurb:
      'An inpaint is a dice roll, so the normal way to use ✦ Repair is: look at it, decide it is not right, change the sentence, go again. That was expensive · each attempt overwrote the image with no way back. Now the dialog stays open after a repair so you can repair again straight away, and ↩ Undo puts back the picture from just before it. One step deep, and it deliberately never touches the original kept for ↩ Undo cleaning, so undoing a repair cannot throw away a watermark clean you made earlier. (Suggested by a user on Discord the day ✦ Repair shipped.)',
    to: '/canvas',
  },
{
    id: '2026-08-17-repair-a-generated-image',
    date: '2026-08-17',
    title: 'Fix one detail of a render instead of regenerating it',
    blurb:
      'A stray finger, an object you did not ask for · until now that meant throwing away the picture you liked and rolling the dice again, because the only prompted lane re-renders everything and gives you a different image. Open a generated image full size (on the Canvas, or from a checkpoint gallery) and press ✦ Repair next to ⬇ and ✨: draw the zone, say what should be there, and only that zone is repainted. Everything outside it comes back byte-identical, and your picture is preserved before anything is written, so a repair that fails costs you nothing. (Asked for by .samexit on Discord.)',
    to: '/canvas',
  },
{
    id: '2026-08-17-repair-a-detail-free-prompt',
    date: '2026-08-17',
    title: 'Repaint one detail · and only that detail',
    blurb:
      'Until now the app had two halves of this and neither was the whole thing. 🧽 Clean repaints exactly the box you draw and leaves every pixel outside it byte-identical, but its instruction was frozen on watermark reconstruction. ✦ Edit takes any instruction but re-renders the whole image, drifting outside the part you cared about. ✦ Repair is the first lane with both: open an image, press ✦ Repair in the action bar, draw the zone, type what should be there ("remove the necklace"), and only that zone is repainted · the rest comes back to the byte. It stamps no watermark verdict, refuses an empty description rather than guessing, and preserves your original before writing anything, so a failed repair costs you nothing. (Asked for independently by mr.arrow and .samexit on Discord.)',
    to: '/datasets',
  },
{
    id: '2026-08-17-caption-draw-from-a-bank',
    date: '2026-08-17',
    title: 'Draw a test prompt from a bank, not just a dataset',
    blurb:
      'The 🎲 Caption shortcut · the one that fills a test prompt with a real caption instead of something you invent · could only read datasets. But a bank is captioned by the 🏷️ Caption pass long before anything is promoted, so the biggest pile of real captions on your machine was the one it could not reach. The picker now lists your banks alongside your datasets, in their own section (a bank and the dataset it promotes into often share a name, so they are never mixed into one list). Your existing locked choice is untouched.',
    to: '/canvas',
  },
{
    id: '2026-08-17-canvas-bulk-undeploy',
    date: '2026-08-17',
    title: 'Undeploy a pile of LoRAs in one go',
    blurb:
      'Taking LoRAs back out of ComfyUI was a one-at-a-time errand buried in a checkpoint popover, and nothing anywhere told you how many were deployed. ⏏ Undeploy at the top of the Canvas now opens the whole list · every LoRA the app has put into ComfyUI, across all your datasets and families, grouped by dataset. Tick what goes, press once, done; Select all is there for the clear-out. Only what the app deployed is listed, so a LoRA you downloaded into the same folder is never shown and never touched. Your training saves are kept · anything you undeploy can be deployed again from its checkpoint · and the removed copies go to the trash. The result is reported in three parts rather than a flat "done": removed, already gone, and refused (each one named).',
    to: '/canvas',
  },
{
    id: '2026-08-16-pwa-icon',
    date: '2026-08-16',
    title: 'Installing the app now gives it a real icon',
    blurb:
      "Add to Home Screen / installing as a desktop app used to land a generic placeholder glyph, because the app had no install manifest. It now ships one, so the installed shortcut shows the same 🧬 mark as the browser tab, on the app's actual brand colors.",
  },
{
    id: '2026-08-16-bank-crop-and-upscale',
    date: '2026-08-16',
    title: 'Crop and upscale without leaving the Bank',
    blurb:
      'Reframing or upscaling a shot used to mean taking it out of the Bank: promote it into a dataset, edit it there, export the result into a NEW bank, and start curating all over again. Both now happen in the Bank itself. ✂ Crop is in ▶ Review · press C, drag the box, done; it decides nothing, so you can frame an image and then judge it. Nothing is resampled, unlike a dataset crop: a Bank sits upstream of the training resolution, so the cut keeps its pixels and the dataset still decides the size when it imports. ✨ Upscale & improve is a proper pass on the new ✂ Edits panel, with a scope, a progress bar and ⏹ Stop, running on Klein or SeedVR2. Your own files are never touched: both edits land in a copy the app keeps, ↩ Revert throws it away, and every measurement taken from the old pixels is cleared so the analysis passes re-read the image you are actually keeping. (Asked for by nofaceman on Discord, backed by mr.arrow.)',
    to: '/bank',
  },
{
    id: '2026-08-14-studio-subfoldered-extra-checkpoints',
    date: '2026-08-14',
    title: 'Test Studio can finally run the checkpoints it was offering you',
    blurb:
      'If you keep checkpoints in subfolders of a root declared in extra_model_paths.yaml, the Studio picker listed them · and then refused to run them, with an error naming a path the file had never lived at. The picker and the runner now walk the same roots, so everything offered is actually launchable. A missing Detail Daemon node also names the pack to install (ComfyUI-Detail-Daemon) instead of just the bare class name, which every fresh SDXL install used to trip over.',
    to: '/studio',
  },
{
    id: '2026-08-13-mark-a-watermark-the-scan-missed',
    date: '2026-08-13',
    title: 'Mark a watermark the scan missed, yourself',
    blurb:
      'The watermark detector is very good, but it is a classifier · some marks, especially the ones stock sites tile across a whole photo, score under any threshold you set. Until now that was a dead end: the mask editor only opened on images the scan had already flagged. Now you can open it on any image you are looking at, in a Dataset or a Bank, and the zones you draw become the flag · 🧽 Clean then repaints exactly what you drew. Changed your mind about an image you had ruled a false positive? Drawing on it takes that back too.',
    to: '/bank',
  },
{
    id: '2026-08-11-single-instance-guard',
    date: '2026-08-11',
    title: 'Launching the app twice can no longer split it in two',
    blurb:
      'Starting the app while it was already running used to quietly boot a second server on the next port, sharing the same database · jobs launched in one were invisible in the other, with no bar and “pass is running” refusals that pointed at nothing. A second launch now says the app is already running, points at its address, and steps aside. Separate installs and test copies with their own data folder are untouched, and running two on the same data on purpose stays possible (LDS_ALLOW_SECOND_INSTANCE=1).',
  },
{
    id: '2026-08-11-bank-rail-status-curate',
    date: '2026-08-11',
    title: 'The Bank puts its main gestures where your eyes are',
    blurb:
      'The Status split (All / Undecided / Kept / Rejected) now leads the filter rail as four large colour-coded buttons carrying live counts, the Curate tools (Pick diverse, Balanced pick, Similar, Find by text) wear the size their role deserves, the measured filters under “More filters” start unfolded, and the ✨ Clean chip finally says how many images it holds. The Quality row also tells you when only part of the bank has been scanned · with a one-click way to scan the rest.',
    to: '/bank',
  },
];

// ── Ordering ────────────────────────────────────────────────────────────────

// Canonical newest-first order: by date desc, then id desc as a stable
// tiebreaker. Never trust raw array order for "unseen" — sort defensively.
export function sortedEntries(entries = WHATS_NEW) {
  return [...entries].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.id === b.id) return 0;
    return a.id < b.id ? 1 : -1;
  });
}

export function latestEntryId(entries = WHATS_NEW) {
  const s = sortedEntries(entries);
  return s.length ? s[0].id : null;
}

// ── Unseen logic (drives the badge) ──────────────────────────────────────────
//
//  `lastSeenId` is the id of the newest entry the user has already read.
//    • null / unknown id  → everything is unseen (first visit, or a pruned id:
//      over-notify rather than silently hide new work)
//    • === latest id      → nothing unseen
//    • an older id        → every entry strictly newer than it
//    • a withdrawn id     → read as its alias below

// Entries withdrawn from the feed, each mapped to the entry that sorted
// directly below it, so a marker still holding a withdrawn id keeps its place.
// The withdrawn id stays reserved: never reuse it.
//   • optional-usage-statistics announced upstream's opt-in usage statistics,
//     which the fork rejected in the OVR.89 sync; no code here implements it.
export const WITHDRAWN_ID_ALIASES = new Map([
  ['2026-09-22-zzzzzz-optional-usage-statistics', '2026-09-22-zzzzzz-checkpoint-graph-refresh'],
  // Renamed so the newest entries of their day sort first.
  ['2026-11-08-bank-queue-status', '2026-11-08-zz-bank-queue-status'],
  ['2026-11-08-bank-form-errors', '2026-11-08-z-bank-form-errors'],
]);

export function unseenEntries(lastSeenId, entries = WHATS_NEW) {
  const s = sortedEntries(entries);
  if (!lastSeenId) return s;
  const seenId = WITHDRAWN_ID_ALIASES.get(lastSeenId) || lastSeenId;
  const idx = s.findIndex((e) => e.id === seenId);
  if (idx === -1) return s;
  return s.slice(0, idx);
}

export function unseenCount(lastSeenId, entries = WHATS_NEW) {
  return unseenEntries(lastSeenId, entries).length;
}

export function hasUnseen(lastSeenId, entries = WHATS_NEW) {
  return unseenCount(lastSeenId, entries) > 0;
}

// ── localStorage marker ──────────────────────────────────────────────────────

export const WHATS_NEW_SEEN_KEY = 'lds_whatsNewSeenId';

// DOM CustomEvent names — mirror the codebase's lightweight event bus
// (see App.jsx: 'lds:home', 'lds:update-available'). One modal, many buttons.
export const WHATS_NEW_OPEN_EVENT = 'lds:open-whats-new';
export const WHATS_NEW_SEEN_EVENT = 'lds:whats-new-seen';

function resolveStorage(storage) {
  if (storage) return storage;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

export function readSeenId(storage) {
  const s = resolveStorage(storage);
  if (!s) return null;
  try {
    return s.getItem(WHATS_NEW_SEEN_KEY);
  } catch {
    return null;
  }
}

// Mark the whole feed as read by pinning the newest id. Returns the id written
// (or null when the feed is empty). Swallows storage failures (private mode /
// denied quota) — the badge simply stays until next time.
export function markAllSeen(storage, entries = WHATS_NEW) {
  const s = resolveStorage(storage);
  const id = latestEntryId(entries);
  if (!s || !id) return id;
  try {
    s.setItem(WHATS_NEW_SEEN_KEY, id);
  } catch {
    /* ignore */
  }
  return id;
}

// ── Navigation targets ("Try it →") ──────────────────────────────────────────

// Param-less top-level routes (mirror App.jsx <Routes>).
const TOP_LEVEL_ROUTES = new Set([
  '/datasets', '/bank', '/video-bank', '/studio', '/cloud', '/canvas', '/gallery', '/face-swap',
  '/guide', '/help', '/setup', '/plugins',
]);

const SETTINGS_IDS = new Set(SETTINGS_SECTIONS.map((s) => s.id));

// Split a target string into { path, section, panel }. Returns null for
// anything that is not an in-app absolute path.
export function parseTarget(to) {
  if (typeof to !== 'string' || !to.startsWith('/')) return null;
  const [path, query = ''] = to.split('?');
  const params = new URLSearchParams(query);
  return {
    path,
    section: params.get('section'),
    panel: params.get('panel'),
    step: params.get('step'),
  };
}

// Is `to` a target the app can actually navigate to? Validated against the LIVE
// settings + workspace registries so a renamed section is caught by the tests.
export function isValidTarget(to) {
  const t = parseTarget(to);
  if (!t) return false;
  const { path, section, panel, step } = t;

  // /setup with an optional ?step=<wizard step id> deep-link (the Settings
  // Overview capability rows use it to open the screen that installs them).
  if (path === '/setup') {
    if (section || panel) return false;
    return step === null || SETUP_DEEP_LINK_STEPS.includes(step);
  }
  if (step) return false; // ?step= is meaningless anywhere but the wizard
  const pluginSettings = path.match(/^\/plugins\/([^/]+)\/settings$/);
  if (pluginSettings) {
    return registeredDescriptors().some(({ descriptor }) => descriptor.id === pluginSettings[1])
      && !section && !panel;
  }

  // /settings and /settings/<id> — never carry section/panel query params.
  if (path === '/settings') return !section && !panel;
  if (path.startsWith('/settings/')) {
    const id = path.slice('/settings/'.length);
    return SETTINGS_IDS.has(id) && !section && !panel;
  }

  // /datasets with an optional ?section=<id>&panel=<id> workspace deep-link.
  if (path === '/datasets') {
    if (!section) return !panel; // plain /datasets, no orphan panel
    const ws = WORKSPACE_SECTIONS.find((s) => s.id === section);
    if (!ws) return false;
    if (!panel) return true;
    return ws.panels.some((p) => p.id === panel);
  }

  // /guide/<slug> — the Guide owns its own section slugs; any non-empty one is fine.
  if (path.startsWith('/guide/')) {
    return path.length > '/guide/'.length && !section && !panel;
  }

  // Everything else must be a bare, param-less top-level route.
  return (TOP_LEVEL_ROUTES.has(path) || pluginRoutes().some(route => route.path === path))
    && !section && !panel;
}
