/* 🎬 The section rail of the VIDEO dataset workspace — the mirror of
 * components/dataset/workspaceSections.js, and deliberately the same SHAPE:
 * stable ids (deep-linked through ?section=), an icon and a title for the rail,
 * a mono eyebrow tag and a short description for the section header, and a
 * `panels` list of jump destinations inside the section.
 *
 * WHY THIS FILE EXISTS AT ALL. Until it did, a video dataset was a CARD at the
 * bottom of the library: an accordion of clips, one textarea each, and the
 * training block. Everything a video set could be worked on with lived on the
 * BANK — the grid, the lightbox, the search — which triages SHOTS, before any
 * encode. So the surface that holds what you are actually going to train on had
 * no way to look at it. The image lane has never worked that way (a bank feeds a
 * dataset, and the dataset gets a workspace), and CLAUDE.md's standing rule is
 * that a difference between the two surfaces needs the maintainer's sign-off
 * rather than an accident.
 *
 * Two sections of the image rail are deliberately ABSENT here, and their absence
 * is a scope decision rather than an oversight: Curation (the quality passes run
 * on the bank's shots, and re-running them on encoded clips is backend work) and
 * Import & export (a video dataset IS its output folder — a flat directory of
 * .mp4 + homonym .txt — so "export" has no destination yet that the folder does
 * not already provide).
 */
// No lucide-react import here: node --test imports this data module from the
// core's help contract, and bundled/ has no node_modules — the icons are NAMES,
// mapped to components where the rail renders them (VideoDatasetWorkspace).

export const VIDEO_DATASET_SECTIONS = [
  { id: 'import', title: 'Add videos', icon: 'upload', eyebrow: 'sources',
    helpTopic: 'video-dataset-import', when: 'takesVideos',
    description: 'Local files or web imports',
    panels: [{ id: 'sources', title: 'Import videos', targetId: 'vds-import-sources', when: 'always' }] },
  { id: 'clips', title: 'Clips', icon: 'clapperboard', eyebrow: 'overview',
    helpTopic: 'video-dataset-clips',
    description: 'Removing a clip excludes it from training.',
    panels: [
      { id: 'review', title: 'Review clips', targetId: 'vds-clips-review', when: 'always' },
      { id: 'bulk', title: 'Bulk actions', targetId: 'vds-clips-bulk', when: 'hasSelection' },
    ] },
  { id: 'captions', title: 'Captions', icon: 'pen-line', eyebrow: 'text',
    helpTopic: 'video-dataset-captions',
    // Said here because it is the one fact that makes this section different
    // from the image one: the trainer reads the FILE, never our database.
    description: 'Saving overwrites the matching .txt file.',
    panels: [
      { id: 'list', title: 'Edit captions', targetId: 'vds-captions-list', when: 'always' },
      // On CLIPS, not on captions. The prefix operation is written for the
      // silent ones, so gating this on "something already has a caption"
      // hid it from the one set it was designed for: a freshly promoted,
      // entirely uncaptioned one.
      { id: 'tools', title: 'Caption tools', targetId: 'vds-captions-tools', when: 'hasClips' },
    ] },
  // Only for a target that TRAINS on control images (MiniMax H3 ref2va). For
  // every other profile the section would be a permanently empty rail entry, so
  // it is not in the rail at all — see visibleVideoDatasetSections.
  { id: 'references', title: 'References', icon: 'paperclip', eyebrow: 'identity',
    helpTopic: 'video-dataset-references', when: 'requiresReferences',
    description: 'Training requires identity images.',
    panels: [
      { id: 'attach', title: 'Attach references', targetId: 'vds-references-attach', when: 'always' },
    ] },
  { id: 'training', title: 'Training', icon: 'graduation-cap', eyebrow: 'train',
    helpTopic: 'video-dataset-training',
    description: 'Local training',
    panels: [
      { id: 'launch', title: 'Launch & progress', targetId: 'vds-training-launch', when: 'always' },
    ] },
  // The image rail's "Checkpoints & LoRAs", for video. It used to be a jump
  // destination inside Training — a download link per file at the tail of the
  // training block, and nothing else — which is where every other verb an image
  // dataset's saves have (deploy, undeploy, continue from a step, details,
  // delete) was missing. Always in the rail, like its image twin: an empty
  // section says "no checkpoints yet" where a vanished entry says nothing.
  { id: 'checkpoints', title: 'Checkpoints & LoRAs', icon: 'package', eyebrow: 'results',
    helpTopic: 'video-dataset-checkpoints',
    description: 'Wan 2.2 checkpoints pair two files per step.',
    panels: [
      { id: 'manager', title: 'Saves & LoRAs', targetId: 'vds-checkpoints-manager', when: 'always' },
    ] },
  { id: 'studio', title: 'Studio', icon: 'sliders-horizontal', eyebrow: 'test',
    helpTopic: 'video-dataset-studio',
    description: 'Deploy a LoRA before previewing it.',
    panels: [
      { id: 'launcher', title: 'Open Studio', targetId: 'vds-studio-launcher', when: 'always' },
    ] },
];

export function isVideoDatasetSection(id) {
  return VIDEO_DATASET_SECTIONS.some((s) => s.id === id);
}
