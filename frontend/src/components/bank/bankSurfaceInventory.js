/** FROZEN before the Ink redesign. Every entry is an interactive surface a
 * user can click or read as a tooltip, with HOW MANY TIMES it occurs across the
 * Bank tree. The contract test asserts each one still occurs at least that many
 * times, anywhere in the tree.
 *
 * The count is not decoration. Several screens share a label — "Cancel",
 * "Close", "Open →" — and a plain set cannot tell "one is left" from "there
 * were two". Deleting BankPage's Open button left the test green because the
 * video lane has one too. Counting is what closes that hole, while still
 * letting a button MOVE between files for free.
 *
 * Adding a surface is fine and needs no edit here. Regenerating this file to
 * make a red test go green defeats its purpose: a surface that legitimately
 * disappears is edited out here in the SAME commit that removes it, with the
 * reason in the commit message. */
export const BANK_SURFACES = [
  [
    "Quality Thresholds",
    1
  ],
  [
    "·",
    2
  ],
  [
    "” Down",
    1
  ],
  [
    "{busy ? 'Saving' : `Save$",
    1
  ],
  [
    // FORK: this fork's Launch all button names how many passes it will run
    // ("Launch 3 of 5 passes"), so the extracted surface carries the count
    // expression upstream's simpler label does not.
    "{busy ? 'Starting' : `Launch${nRun ? ` $",
    1
  ],
  [
    "{c.cover_image_id != null && (",
    2
  ],
  [
    "{clip.status !== 'pending' && (",
    1
  ],
  [
    "{clip.thumb_state === 'ok' ? (",
    1
  ],
  [
    "←",
    1
  ],
  [
    "Back",
    1
  ],
  [
    "← Banks",
    2
  ],
  [
    "← Prev",
    3
  ],
  [
    "↩ Undo Group",
    1
  ],
  [
    "↩ Undo Cleaning",
    1
  ],
  [
    "↺",
    3
  ],
  [
    "↻",
    2
  ],
  [
    "↻ Check Again",
    1
  ],
  [
    "↻ Rescan Folder",
    1
  ],
  [
    1
  ],
  [
    "⇤ playhead",
    1
  ],
  [
    "+ Add zone",
    1
  ],
  [
    "＋ Start Shot Here",
    1
  ],
  [
    "⏭ Skip",
    1
  ],
  [
    "⏹ Stop",
    1
  ],
  [
    "⏹ Stop Training",
    1
  ],
  [
    "▶",
    1
  ],
  [
    1
  ],
  [
    1
  ],
  [
    "⚖️ Balanced Pick",
    1
  ],
  [
    "⚖️ Balance Selection",
    1
  ],
  [
    "✂ Cut Manually",
    1
  ],
  [
    "✂ Split Here",
    1
  ],
  [
    "✓ Keep",
    4
  ],
  [
    "✕",
    10
  ],
  [
    "✕ Close",
    1
  ],
  [
    "✕ Reject",
    4
  ],
  [
    "Measure Missing Angles",
    1
  ],
  [
    "⬆ Promote",
    1
  ],
  [
    "🎞",
    1
  ],
  [
    "Pick Diverse",
    1
  ],
  [
    "🎬",
    1
  ],
  [
    "Similar to Selected",
    1
  ],
  [
    "👁 Preview Flags",
    1
  ],
  [
    "👤 Single Person",
    1
  ],
  [
    "Bank overview",
    1
  ],
  [
    "Coverage Advice",
    1
  ],
  [
    "Move Folder",
    2
  ],
  [
    "🔍",
    1
  ],
  [
    "🔎 Find Scenes",
    1
  ],
  [
    "Find by Text",
    1
  ],
  [
    "Delete Rejected Files",
    1
  ],
  [
    "Auto-Reject",
    1
  ],
  [
    "Launch All",
    1
  ],
  [
    "Watermarks",
    1
  ],
  [
    "Adds a five-second shot at the start.",
    1
  ],
  [
    "Already in Dataset",
    1
  ],
  [
    "Also re-caption the captions I wrote by hand",
    1
  ],
  [
    "Apply Cuts",
    1
  ],
  [
    "Use Default",
    1
  ],
  [
    "Build a video training set",
    1
  ],
  [
    "Affects only undecided images with selected flags.",
    1
  ],
  [
    "Cancel",
    7
  ],
  [
    "Caption engine",
    1
  ],
  [
    "Caption length",
    1
  ],
  [
    "Caption vision model",
    1
  ],
  [
    "Caption vocabulary register",
    1
  ],
  [
    "Check folders before the person pass",
    1
  ],
  [
    "Check It",
    1
  ],
  [
    "SigLIP 2 Python",
    1
  ],
  [
    "Clear",
    2
  ],
  [
    "Clear Search",
    2
  ],
  [
    "Clear the exclude filter",
    1
  ],
  [
    "Close",
    1
  ],
  [
    "Close (Esc)",
    1
  ],
  [
    "Close (the mask saves as you edit)",
    1
  ],
  [
    "Close review",
    1
  ],
  [
    "Close the mask editor",
    1
  ],
  [
    "Close the player",
    1
  ],
  [
    "Community idea by @antonp",
    1
  ],
  [
    "Auto-Crop",
    1
  ],
  [
    "Skip (S)",
    1
  ],
  [
    "Delete rejected from disk",
    1
  ],
  [
    "Delete zone",
    1
  ],
  [
    "Describe the scene to look for",
    1
  ],
  [
    "Discard Changes",
    1
  ],
  [
    "Dismiss",
    2
  ],
  [
    "Dismiss the report",
    1
  ],
  [
    "Edit the watermark mask",
    1
  ],
  [
    "Exact or resized copies",
    1
  ],
  [
    "Resolution",
    1
  ],
  [
    "Framing",
    1
  ],
  [
    "Filter Thresholds",
    1
  ],
  [
    "Find Watermarks",
    1
  ],
  [
    "Edit watermark mask (M)",
    1
  ],
  [
    "Framing distribution of the set",
    1
  ],
  [
    "The default may use external Python.",
    1
  ],
  [
    "Grid pages",
    1
  ],
  [
    "Hide coverage advice",
    1
  ],
  [
    "Hide images whose caption or file name contains these words",
    1
  ],
  [
    "Comma-separated substrings. Skips images without captions.",
    1
  ],
  // REMOVED, not lost: the register tooltip became a computed string when LM Studio
  // joined Ollama as a provider -- it has to name the one actually configured. This
  // file's own rule covers that case ("a label that is entirely computed still yields
  // nothing, and that is correct"); the sentence is now pinned by a unit test on
  // modelPickerCopy, which checks BOTH providers rather than one frozen spelling.
  [
    "Length is approximate.",
    1
  ],
  [
    "Image tags",
    1
  ],
  [
    "Rejects all but the best copy per group.",
    1
  ],
  [
    "Rejects all but the first import per group.",
    1
  ],
  [
    "Keep Best",
    1
  ],
  [
    "Keep First",
    1
  ],
  [
    "Dismiss",
    1
  ],
  [
    "Keep (K or →)",
    1
  ],
  [
    "Kind of bank",
    1
  ],
  [
    "Klein",
    1
  ],
  [
    "LaMa",
    1
  ],
  [
    "LaMa: fast, non-generative repaint of small off-centre marks. Marks on the subject stay flagged.",
    1
  ],
  [
    "Last Launch-all run ·",
    1
  ],
  [
    "Launch All",
    1
  ],
  [
    "CPU only",
    1
  ],
  [
    "Updates missing angles only.",
    1
  ],
  [
    "Move folder",
    1
  ],
  [
    "Move Bank Folder",
    1
  ],
  [
    "Move Folder",
    1
  ],
  [
    "Next →",
    3
  ],
  [
    "Single File ✕",
    1
  ],
  [
    "Open →",
    2
  ],
  [
    "Open Source Folder",
    1
  ],
  [
    "passes ran",
    1
  ],
  [
    "Previous image (↓)",
    1
  ],
  [
    "Promote the selection",
    1
  ],
  [
    "Rank “",
    1
  ],
  [
    "Re-caption",
    1
  ],
  [
    "↻ Check Again",
    1
  ],
  [
    "↻ Rescan Folder",
    1
  ],
  [
    "Reject All",
    1
  ],
  [
    "Reject Images",
    1
  ],
  [
    "Inpaint",
    1
  ],
  [
    "Reset",
    1
  ],
  [
    "Restore Defaults",
    1
  ],
  [
    "Reset to detected",
    1
  ],
  [
    "Keep Best (All)",
    1
  ],
  [
    "Keep First (All)",
    1
  ],
  [
    "Retry save",
    1
  ],
  [
    "Review",
    1
  ],
  [
    "Review Image",
    1
  ],
  [
    "Review the bank image by image",
    1
  ],
  [
    "Review from the current filter",
    1
  ],
  [
    "Rotate 90° left ([)",
    1
  ],
  [
    "Rotate Left 90°. Your own files are never modified.",
    1
  ],
  [
    "Rotate 90° right (])",
    1
  ],
  [
    "Rotate Right 90°. Your own files are never modified.",
    1
  ],
  [
    "Rotate left",
    2
  ],
  [
    "Rotate right",
    2
  ],
  [
    "Rotate this image 90 degrees left",
    1
  ],
  [
    "Rotate this image 90 degrees right",
    1
  ],
  [
    "s",
    1
  ],
  [
    "Save Bounds",
    1
  ],
  [
    "Search the bank by caption or file name",
    1
  ],
  [
    "Coverage Advice",
    1
  ],
  [
    "Select All",
    1
  ],
  [
    "Select Page",
    1
  ],
  [
    "Includes crops and recompressed copies.",
    1
  ],
  [
    "Saved Settings",
    1
  ],
  [
    "Show a sample of the cleaned images so you can flip between the cleaned version and your original.",
    1
  ],
  [
    "show all ✕",
    1
  ],
  [
    "↺ Undecide",
    1
  ],
  [
    "Sort the grid",
    1
  ],
  [
    "This Run",
    1
  ],
  [
    "Restore every cleaned image to its original.",
    1
  ],
  [
    "Throw away the hand-drawn zones and go back to the detected box",
    1
  ],
  [
    "Video tools status",
    1
  ],
  [
    "What this run is about to caption",
    1
  ],
  [
    "Auto falls back to JoyCaption.",
    1
  ]
]
