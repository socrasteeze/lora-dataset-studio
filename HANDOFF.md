# HANDOFF

## Dataset caption formats (2026-12-01)

- Auto caption format follows the training family: SDXL and Anima booru, Krea 2 krea, others prose. Krea uses one or two sentences for characters and one sentence for styles and concepts. A saved per-dataset format overrides it.
- Targeted backend suite: 463 passed, 1 failure that also fails on the previous main. Targeted frontend: 178 passed.
- LDS restart needed to load the Python changes.

## Image Sources job recovery (2026-11-29)

The live layout passed headless Edge checks at 390 and 1440 px. An isolated
Civitai scan cached four previews. The changed preview route served each as a
JPEG and filled a legacy row's missing cache on request.

Pending operator restart. The live backend still serves the old job routes.
After restart, use Current Job to delete the stopped scan. The job has no
linked Bank, and the Bank API returned no matching entry.

## Crop editor performance (2026-11-27)

Bank and Dataset use 1024 px upright previews with exact source dimensions.
The crop box updates once per frame while dragging. Dataset crops cut before
conversion and resize only above the existing cap.

Synthetic JPEG and PNG previews used 98% fewer bytes. Median preview generation
took 95–99 ms cold and 0.02 ms on a cache hit. Four Dataset crop cases saved
byte-identical outputs in 7–13 ms less. Activation requires an LDS restart and
a PWA hard refresh after the frontend build is deployed.

## Watermark scope and image budget repair (2026-11-22)

Scoped Bank queries now deduplicate IDs and use one JSON parameter instead of
truncating selections at 500. Detector workers receive the configured image
budget. Child errors and invalid fingerprints count as unreadable and leave
rows retryable; valid fingerprint mismatches still count as changed images.
The Dataset consumer already preserves retryable state on child errors.

Validation: 438 tests passed across watermark, Bank-pass, image-input-budget and
caption oversized-image suites with isolated state. Changed-file Ruff, frontend
build and privacy inspection passed. Whole-repo Ruff still reports the existing
F841 in `backend/tests/test_bank_watermark_clean_scope.py:337`; ESLint reports
zero errors and three existing warnings. Live servers were not exercised.

## Plan: bank-native training and the LoRA archive (2026-11-17)

Planning only. No code changed. Owner decisions from 2026-11-17. Build each phase through
the usual Codex build (sol, xhigh), one phase per run.

Goal: one app. Banks are the workspace; AI Toolkit (ATK) runs headless underneath, the way a
UI drives a ComfyUI backend; the Datasets page becomes the archive of finished LoRAs.

Phase 1, train from a bank (no Bank to Dataset conversion, no copies):
1. Add a bank entry point to the existing training code (`backend/app/routes/training.py`,
   `services/aitoolkit_remote.py`). Reuse its progress, sample, checkpoint and best-epoch plumbing.
2. ATK reads the bank's own image and caption files in place. When a bank needs filtering
   (an excluded subfolder or outfit), build a file list or link folder, never copy images.
3. A Train button and status badge on bank cards (Not trained, Queued, step N/M, Done vN), plus a
   Train panel: ATK recipe (`AtkRecipeDialog.jsx` presets), key settings, readiness check
   (15+ images, all captioned, consistent trigger), Queue or Start.
4. Built-in rules: repeats capped at 4; 80+ images default to 2000 steps at batch 4.
5. Training page listing every ATK job, including jobs created outside LDS, matched back to a bank
   by job name: progress, ETA, live samples, log, stop and requeue.
6. Start the ATK server if it is not running. Never restart it while a job runs.

Phase 2, the Datasets page as the LoRA archive:
1. "Archive" on a finished bank run snapshots: training images and captions, the kept LoRA file,
   the recipe and settings, and about 10 showcase images (varied poses, prompts, styles,
   compositions; generated through the image backend or picked by hand).
2. The archive is the same zip format the Datasets page already imports, so a retrain on another
   machine or a new architecture is an import. The existing curator edits archive copies only.
3. Gallery view: one card per archived LoRA (showcase grid, trigger, base model, train date, links).
   Working LoRAs stay in the model manager; this is the record that survives bank or disk cleanup.
4. Storage target: an archive HDD plus a NAS clone (paths come from settings, not code).

Decisions:
- Keep ATK's job server as the backend over embedding its trainer directly. Its UI, the ATK fork
  and outside job tools keep working, and LDS does not have to own GPU queueing or crash recovery.
- Add bank training beside dataset training over rewiring upstream's Datasets flow. New code
  merges cleanly on upstream syncs; edits to upstream screens would conflict every time.
- Repurpose Datasets as the archive over hiding it. Its import, export and curator already fit.
- Upstream's one-click ATK installer (7 commits, see the carried-forward review) stays skipped.
  It only installs ATK; job control already exists here.

Open: confirm whether the current progress view shows a loss graph. Phase 1 adds one if missing.
Traps: no host paths or names in code; delete nothing in banks; never restart ATK mid-job.

## Dead-code cleanup and busy-click retry (2026-11-12)

Six commits from base `00e8a978a`. No tests, probes or CI ran, by repository rule,
including the new `fetchClientCsrf.test.js` case. Nothing was rendered. Ruff,
ESLint (0 errors) and the frontend build pass.

- Removed about 43 unreferenced Python definitions, 14 unused frontend exports,
  `SetupStep.jsx` and the root `PLAN.md`. Found by a static scan, with the
  deletion list and the result independently reviewed.
- Restored two merge casualties: the peer training card in the dataset training
  panel, and the replay of a `db_busy` 503. The replay now lives in `apiFetch`
  only (foreground requests, two replays). The raw `fetchWithCsrfRetry` does not
  replay, because rotate and mirror change files before the failing commit.
- Camera views (canvas and dataset) and Studio run resume pass `replay: false`:
  they queue one job per commit, so a replay could queue the first ones twice.
- `peer_training.launch` refuses a run name an active run already holds.

Open items:
- A read-only audit rated the other replayed POST routes safe. It did not read
  these in depth: video checkpoint deploy and delete, LoRA merge, FP8 quantize,
  the repair tool's watermark step, and bundled video routes against their core
  copies. The Studio resume risk was taken on the audit's reading, not traced.
- Left in place, unreferenced but public: `LICENSE_CHOICES`, `build_readme`,
  `default_repo_id`, `wait_cluster_job`, `require_base_repo`.
- `frontend/scripts/discordAnnounce.mjs` still says "Update & restart".

## Profile switch and responsiveness (2026-11-08)

Uncommitted on `main`, from base `4496f2f1d`, pending operator sign-off. Tests,
responsive probes and CI were not run, by operator decision. Ruff and ESLint pass
(0 errors, 32 existing warnings) and the frontend build passes.

Measured with ComfyUI down: full capability scan 27.6 s to 4.3 s, forced recheck
24.2 s to 4.0 s, first semantic path resolution on a 56,929-row Bank 6.08 s to
0.41 s with identical output. Live page load: capabilities 28.5 s to 4.4 s, recheck
24.6 s to 4.1 s. A real switch from a click to the new page took 8.8 s on the old
backend and 6.9 s on the new one. Timings with ComfyUI running were not measured.

Open items:
- `backend/supervise.py` only takes effect after the next `start.bat`, which removes
  about 2 s more from a switch. The live 6.9 s still includes that wait.
- `backend/app/plugins/restart.py` (recheck no longer blocks a switch) postdates the
  final independent inspection. It has an isolated before/after proof only.
- Another open browser tab keeps its own Image Sources draft target after a switch.
- Not changed: `GET /api/banks` coverage aggregate (about 1.6 s) and
  `/api/studio/checkpoints` (about 1.8 s).

## History rewrite (2026-11-01)

Operator authorized a history rewrite and force-push to remove personal
information. All 1,048 fork-only commits were rewritten, so every fork hash in
this file and in `docs/history` written before this entry is stale. Commits shared
with upstream keep their hashes, and the merge base with upstream/v2 is unchanged.
Removed: personal commit identities, AI trailers on fork commits, and one peer
address in an old `NOTE.md`. Refs and release tags were moved, and the release
workflow did not fire. Other clones must re-clone. GitHub's read-only pull request
refs still hold old commits until GitHub support purges them. The old-to-new hash
map stays outside the repo on the operator's machine. The pre-rewrite backup was
deleted on 2026-11-08 after every old commit was matched to a rewritten one.

## Clean delivery checkpoint (2026-11-01)

Operator authorized merging all branches into main and a clean push to
origin/main. `origin/main` (Quick set, Krea defaults) and
`upstream-review/2026-10-31` (partial port of c3db464d1) are merged. The
2026-10-29 Bank caption sidecar work came in as its source commit only, without
its trailer or stale bundle, and the bundle was rebuilt once for the whole merge.

That sidecar source predates Read-only Source. The merge adds a
`source_write_block` check, so a protected bank, or one overlapping a protected
bank, writes no sidecar. Sync stays default on and starts with the next restart.

No tests ran, including the new read-only regression and the sidecar suite on the
merged code. The backend was not restarted, so the running app keeps its old
Python code while serving the new bundle until a normal restart. Local branches
and `origin/cursor/bank-caption-sidecars-8b19` were left in place.

## Bank caption sidecar sync (2026-10-29)

Bank captions still live in `bank_image.caption`. A non-empty write now also
publishes `<stem>.txt` next to the source image when
`captioning.bank_sidecar_sync` is on (the default). The hook sits after the
database commit on hand edit (`set_image_caption`), the caption pass
(`_on_caption`), shared-result fill (caption lane), and the dataset-to-bank
and bank-to-bank copy constructors. `_pixai_tags_job` and WD14 do not write
captions. Sidecar failures are skipped and logged; they do not roll back the
row. Clearing a caption does not delete the sidecar.

Targeted tests in `backend/tests/test_caption_sidecar_writer.py` plus related
Bank caption tests were run locally. Full qualification, both linters as a
gate, and rendered validation were not completed. Delivery uses `[skip ci]`
on the tip commit.

## Cached Bank caption fill (2026-10-27)

Operator authorized filling missing captions across all Banks from cached PixAI
results. Checked all 327 Banks and filled 145,581 empty captions in 315 Banks.
No inference ran. Validation and writes used current source SHA-256, matching
model/cache identity, normal non-rejected processing scope and folder exclusions.
Writes rechecked row and Bank state and atomically required an empty caption.
Captions use the existing Anima category formatter with general visual content
and subject counts, without character-name or attribution categories. Existing
visual traits remain because Bank captions have no Dataset-specific identity rules.

The fill finished in 250.17 seconds with zero skipped writes. A database backup
comparison found zero changes to existing nonempty captions, all other Bank image
fields, all Dataset image fields, cache records or row membership. The live Bank
API confirms the 984-image example now has complete caption coverage. There are
55,007 in-scope images without reusable cache receipts, so those remain uncaptioned.
Private backup, plan, finite operation script and receipts remain in ignored
data/cache-caption-fill-20261027-01. No source images or sidecars were written.
No tests ran. No new application code, build, commit or push was needed.

## Bank coverage display correction (2026-10-27)

Committed to main and pushed to origin on 2026-10-27, together with the PixAI
hash-once and CPU-fallback fix (58368e772) and a rebuilt bundle. The operator asked
why Bank card Tags/Caption counts remained after PixAI pre-tagging. Those badges
represented WD14 and written captions; PixAI receipts were missing from the row.
The card now includes an explicit PixAI cache badge, labels WD14 separately and
provides accessible status labels. Caption and WD14 completion are not inferred
from PixAI. No caption/tag pass ran as part of this correction.

Coverage also failed to exclude each Bank's explicit hidden folders. A correlated
SQLite JSON array filter now respects those prefixes in the existing grouped
aggregate, without per-Bank count queries or wildcard interpretation of folder
names. Global excluded-folder-name filtering remains. The 984-image example now
reports 984 PixAI receipts and scores, zero WD14 results and zero captions.
Live in-scope Score pending count is eight, rather than counting excluded rows.

Readonly current-data query and post-restart API readback confirm these values.
Normal activation followed an idle-work check and SQLite backup. Saved Bank
caption/WD14/PixAI receipt fields and Dataset captions match the pre-activation
hashes. Served entry matches the rebuilt bundle. Receipts and the prior bundle
remain under ignored data/coverage-display-20261027-01.

Ruff passes; ESLint has zero errors and 32 existing warnings. Staged build passed
in 8.87s. Frontend/backend regressions were added but not run. No rendered probe
ran. The operator later asked for it to be merged and pushed; the coverage
regressions still have not been run.

## Clean delivery checkpoint (2026-10-26)

Operator authorized clean delivery to origin/main. Preserve the seven existing
local training-preset commits as well as this session's GPU, caption-policy,
Bank cache and shared-pass changes. Source and generated bundle are separate
commits. Earlier local/uncommitted/no-push notes below are historical snapshots
and are superseded by this delivery checkpoint. Check Git remote parity for
the final publication state rather than inferring it from an earlier note.

Tests and rendered probes remain unrun under the operator's repository rules.
The delivery tip uses [skip ci]; full qualification is incomplete. Both linters,
the production build and attribution/privacy inspections are required for this
delivery. Runtime data, image/model files, credentials, private batch plans and
receipts stay ignored. Preserve the running PixAI and Score queues; do not
restart the backend or replay jobs as part of Git delivery.

## Shared local-pass optimization audit (2026-10-26)

Operator authorized extending the speedups across local passes. The coverage
inventory and measured limits are in docs/PASS_BENCHMARKS.md, shared-pass extension.
Quality, Score/Medium, WD14/PixAI, Faces/Angles, semantic indexing, watermark/text,
mask/identity, inpaint/crop, framing/caption, ComfyUI operations and shared Video
workers were inspected. Existing bounded preparation, GPU preference, caches,
native exceptions and backend-owned model lifetimes remain in place. No new
production watermark, mask, crop, inpaint, caption or Video job was queued.

New resident families: SigLIP2 semantic indexing and watermark detection. The
resident stdout adapter now supports streaming as well as read(), and watermark
scans return complete workers to the pool while partial/stopped scans retire
them. SigLIP2 model/processor reuse includes its validated contract and device.
Watermark ranker reuse and successful lazy locator reuse keep the old threshold,
label, source fingerprint and localization thread behavior. Cold one-shot calls
remain available. Existing idle, drain, cancel and GPU-contention cleanup applies.

Face grouping and both host/bundled Video grouping now avoid the dense matched
edge array, preserving traversal/ownership/numbering and exact full-matrix
arithmetic. Existing real face-cache ABBA timing on 4,096 vectors at 0.45 gave
median 1.485s before, 0.364s after (4.08x), identical 488 groups. Host and bundled
Video group_clips ASTs match. No real Video cache exists here; Video throughput
was not measured. The old OCR module description was corrected to match the
already-implemented prepared-CUDA/CPU-fallback behavior.

Read-only isolated CPU model comparisons on four existing image copies:
SigLIP2 9.490s cold, 8.588s initial resident, 0.960s warm; embeddings exactly
equal. Watermark ranking (localization off) 7.544s cold, 6.272s initial resident,
0.978s warm; scores/states/fingerprints exactly equal. These forced computation
with fresh outputs/caches; no saved-result shortcut. They do not establish
whole-pass GPU rates or localization gains. Receipts are in ignored
data/pass-optimization-20261026-01. No regression suite or rendered probe ran.
Three relevant synthetic regressions are written but unrun.

The finite helpers were paused, 324 jobs checkpointed (314 Score and 10 PixAI),
the active pass stopped cooperatively, and metadata backed up. A normal restart
activated the new pool; all 324 jobs were restored with normal cache reuse.
The Score coordinator and PixAI receipt collector were restarted. Score staging remains active. Protected caption/WD14 fingerprints
still match the original backup. Latest recorded state: one PixAI running, nine
PixAI pending, 314 Score pending, zero failures; 23,585 cached image receipts.
These are snapshots. Use the live queue and coordinator plan for current state.

Ruff passed; ESLint has zero errors and 32 existing warnings. Staged build passed
in 8.42s, previous bundle retained, and served entry matches the build. Privacy
scan and final review are recorded in the activation receipt. Source and bundle
remain local and uncommitted. No push or release. Leave LDS running.

## Score scheduling and exact grouping optimization (2026-10-26)

Operator authorized Score alongside PixAI and optimization of those passes.
Score already uses resident models, prepared CUDA, parallel preparation and
adaptive batches. The configured scoring runtime confirms CUDA on the RTX 5090.
Initial metadata had 31,739 missing score/style rows across 286 Banks. Normal
resume/cache verification is planned for all 327 Banks; rescore remains false.

LDS permits one queue entry per Bank. A finite coordinator submits Score when
that Bank is free, preserving pending/running PixAI. At the recorded check,
three Score passes finished, 288 were queued, and 36 remained staged behind
PixAI, totaling 327. The existing queue had no failures. The plan is persisted
under ignored data/score-queue-20261026-01/plan.json. The hidden coordinator was
started from dispatch.py there; it writes progress and a
final caption/WD14 preservation receipt, does not force rescore or retry failed
jobs, and stops after the batch or its 48-hour limit. Restarting Studio alone
does not destroy the plan; the helper tolerates temporary server outages. After
a host reboot, inspect for an existing helper before resuming dispatch.py with
the pinned interpreter. Staged jobs enter LDS only when a Bank slot frees.

Style grouping now visits the original upper-triangle edges row by row instead
of allocating a dense two-column edge array for a whole similarity block.
The matrix arithmetic, threshold, union order and numbering remain exact.
An all-connected partition can end early; Stop still returns no partial groups.
Matched CPU-only ABBA timing on 4,096 existing 768-dimensional cached embeddings
at threshold 0.7: median 3.316s before and 0.833s after, 3.98x faster, identical
55 groups. This is the grouping phase, not an end-to-end Score speed claim.

First Score initialization could clear a valid PixAI receipt while rebinding
the shared analysis fingerprint. The invalidation path now retains only a
receipt whose independent cached SHA proves the same current bytes. Changed
images still lose that receipt. Three real authorized pilot Banks (48 images)
finished with both score heads and style groups, identical PixAI receipt rows,
and unchanged global caption/WD14 fingerprints. The 52 remaining PixAI jobs at
activation were checkpointed and restored; completed tags stayed cached.

Ruff passes. ESLint has zero errors and 32 existing warnings. The staged build
passed in 9.30s, was promoted with the previous bundle retained, and served
entry bytes match. The privacy scan covered 3,130 files with zero findings.
The sandbox initially refused esbuild process creation; the authorized build
succeeded with escalation. Three new regressions are written but unrun; no
regression suite or rendered probe ran. Work remains local and uncommitted.

## PixAI residency and preparation lanes (2026-10-26)

Implemented, benchmarked and active. A 90-second pre-change sample showed 6.02%
mean GPU utilization despite 100% bursts. Each small Bank was starting another
worker and model. The unchanged 15-minute window produced 426 new committed raw
results: 28.4/minute, 0.473/second. The matched older PixAI benchmark is a different
workload; do not call its difference a controlled model-speed result.

PixAI now joins the existing resident infer pool. A dedicated resident adapter
retains one pipeline, invalidates it on model/device changes, and overlaps up to
four CPU preparation threads with the GPU batches. Prefetch is bounded to eight
images. One outer Pillow guard protects the process-global threshold while the
unchanged per-image checks run in parallel. Input order, Stop, native thread caps,
GPU lease, FP32 and thresholds are preserved. The original PixAI worker file and
cache identity are unchanged, so completed tag results remain reusable. Resolving
Transformers.pipeline replaces its lazy module; patch the resolved module. The
first isolated attempt exposed this, and the repeated comparison verified one
model load and model_reused true on later requests.

Matched eight-image inference: cold 21.360s, resident repeats 1.196s and 1.192s
(median 1.194s, 17.89x faster once warm). These runs forced actual inference.
All 128 full-set raw result maps matched the pre-optimization results exactly;
warm resident inference for 128 images took 16.124s. The initial resident request
still pays startup. Private comparison receipts are retained under ignored
data/pixai-residency-benchmark-20261026-01.

The remaining 271 Bank jobs were checkpointed, stopped cooperatively and restored
through the normal API after the isolated comparison. No completed tags were
discarded. The same real resident worker PID served successive Banks after
activation. A post-change 90-second sample averaged 78.5% GPU, peaking at 100%.
Its saved cache-count snapshots measured 562 new results over 85 seconds:
396.71/minute, 6.612/second, about 13.97x the earlier live rate. Bank sizes and
sample durations differ; this live ratio is not a matched-workload guarantee.
At the final recorded check, one Bank was running, 216 were pending and none
were failed. Captions and WD14 fingerprints still match the original backup.
The read-only completion collector was restarted. Live and final receipts remain
under ignored data/pixai-bank-run-20261026-01; the original scheduled rate follow-up
was completed and deleted. Leave LDS running.

Ruff passes. ESLint has zero errors and 32 existing warnings. Build passed in
7.51s. The privacy scan covered 3,130 text files with zero findings. Four synthetic
resident regressions are written but unrun. No regression suite or rendered
probe ran. Work remains local and uncommitted; no push or release.

## All-Bank PixAI run (2026-10-26)

The operator confirmed all 327 Banks are booru and authorized GPU pre-tagging
without caption replacement. PixAI is set to cuda (GPU-only). All Banks are
covered: two earlier passes completed, and 325 further passes were accepted by
the durable local queue without submission errors. Scope is kept/pending images
with existing folder exclusions preserved, rescan false, and valid cache reuse.
There are 207,960 candidate rows before exclusions. At the recorded check, three
Banks had completed, one was running, 323 were pending, and 601 image receipts
were cached. These counts are a snapshot, not completion evidence.

The complete metadata backup, protected caption/WD14 fingerprints, submission
manifest and live receipts are in ignored data/pixai-bank-run-20261026-01.
Both protected-field fingerprints still match after submission. No caption or
WD14 pass was queued. Leave Studio running. Inspect the existing Bank queue for
progress, failures, Retry and Stop. Do not automatically retry a failed Bank or
claim that all images were tagged merely because the queue is empty.

## PixAI Bank pre-tags (2026-10-26)

Implemented and locally activated. Bank > Passes > PixAI Pre-Tags queues a local
pass for the selection, or kept/pending images by default. Raw category scores
and source facts live in a profile-local cache. Image SHA-256, weights, model
configuration, processor code and inference-worker code identify reusable results.
Dataset PixAI, Caption Lab and hybrid tags reuse them before dataset-specific
formatting and omission rules. WD14 remains the Bank filtering pass. The pre-tag
pass never writes captions or caption sidecars. Byte-changing promotion requires
new inference. The Bank counter is a receipt; reuse validates current bytes again.

The authorized isolated GPU benchmark used 128 byte-identical Bank image copies.
Pre-tagging took 47.200s, including 7.186s loading and 36.780s tagging on CUDA,
FP32, batches of four, with no retries or image errors. Three cached dataset
formatting/output runs took 0.868s, 0.421s and 0.420s, with 128 cache hits and
zero model invocations each. A fresh process reused all scores in 1.772s. A
repeat Bank pass reused all scores in 2.075s. These are avoided inference costs,
not faster GPU computation. Existing benchmark Bank captions and WD14 fields,
all production table fingerprints, production settings, sources and sidecars
stayed unchanged. Receipts and separate caption outputs remain under ignored
data/pixai-bank-benchmark-20261026-01.

The first attempt hit Windows denial while deleting the temporary cancellation
directory. Cancellation now uses a unique single file in the app data directory,
with best-effort cleanup. The repeated real GPU run succeeded. Six synthetic
cache regressions are written but unrun. No regression suite or rendered probe
was authorized. Ruff passes; ESLint has zero errors and 32 existing warnings.
The production build passed in 7.27s. The publishable scan covered 3,128 text
files with zero findings.

Normal launcher activation followed a SQLite backup and empty-queue check.
Health and Bank statistics return 200. Served entry bytes match the build; the
cache table, Bank receipt column and new Bank count are present. All preexisting
fields in the four checked Dataset/Bank metadata tables and three saved-setting
hashes stayed unchanged. Production cache is empty; no production pre-tagging or
captioning job ran. Backup and activation receipt remain under ignored
data/pixai-bank-activation-20261026-01. Refresh the browser to load the control.
Changes remain local and uncommitted. No push or release.

## Active goal: optimize the Anima booru captioner (2026-10-26)

The goal remains active. Implementation and local activation are complete;
controlled timing and policy evidence is now recorded below. Three known visual
tagging errors remain, and full qualification is incomplete. Do not infer
qualification from lint, a build, capability readiness or unrun regression cases.

Anima caption writers now filter structured PixAI categories before formatting.
Character keeps general content; Style may also name depicted characters.
Copyright, artist, style, provenance and rating categories stay out. Visible
medium tags in general content remain. Batch, Caption Lab, hybrid tags and
external caption exports share the same policy. The generic tag formatter and
non-Anima hybrid behavior remain compatible.

Anima Character now resolves the appearance defaults shown in Options without
saving implicit overrides. Hair and Facial Hair omit; Makeup and Glasses describe.
Explicit choices win. Batch, preview, hybrid, external exports and leak badges
share this effective policy; legacy families keep their prior defaults.
Skin aliases cover the installed model vocabulary. Body-mark matching preserves
scarves, scarlet clothing and scared expressions. Anima booru short captions keep
available long-caption count tags and reject stale results after a long edit.

Empty Anima cleanup cannot restore the rejected draft. Source transparency removes
false transparency tags, EXIF orientation is retained, and completed Dataset
captions recheck source SHA-256 before saving. Stored captions remain unchanged.

The worker uses CPU batches of one and CUDA batches of up to four, with memory
backoff and per-image failure isolation. It keeps the installed model processor,
weights, FP32 precision and confidence thresholds. Stop is cooperative between
batches; cancelled Dataset jobs write no further captions. Device, batch size,
retries and load/tag timing are logged for the next actual run.

Ruff passed. ESLint passed with zero errors and 32 existing warnings. The frontend
build passed in 7.26 seconds. The publishable scan checked 3,126 text files with
zero findings. New policy/batching/source-fact regressions are written but unrun.
No regression suite or training ran. Later operator-authorized local comparisons
and the Bank cache benchmark are recorded above and under Verify.

A healthy new backend boot serves the rebuilt entry. All eight checked
Dataset/Bank/identity metadata tables and saved config/environment hashes stayed
unchanged across the latest restart. The stored caption-options API response is
also unchanged. Private rollback copies and receipts are retained in ignored
runtime storage. PixAI readiness is confirmed. Separate optimized-worker and
cache-reuse receipts now exist; neither proves exhaustive visual accuracy.

Next: address remaining visual classification errors before claiming exhaustive
accuracy. GPU batching showed no speed gain; cache reuse avoids repeated model
work. Tests require an
explicit operator request; local tests also require explicit local permission.
Current edits remain local and uncommitted on `noble/gpu-preferred-inference`.
No commit, push, merge or release. Preserve the earlier GPU changes and open
items below. A later delivery must keep source and the bundle in separate commits.

## GPU-preferred inference (2026-10-26)

Branch `noble/gpu-preferred-inference` has local source and rebuilt frontend changes.
A healthy controlled restart activated them. No commit, push, merge or release.
Existing open work below remains in place.

Prepared CUDA runtimes now serve PixAI, LaMa and shot detection. The existing
CUDA scoring and face/mask runtimes remain selected; OCR uses the prepared
CUDA face/mask runtime with RapidOCR dependencies. Device preferences remain
Auto/GPU. Setup keeps CPU defaults and preserves operator-installed CUDA builds.

Identity extraction, character suggestions, person/face masks, OCR, uncached
CLIP/SigLIP2 text queries and video aesthetic scoring prefer CUDA under the
shared exclusive GPU window. Missing or occupied CUDA uses CPU fallback.
CUDA text workers exit before GPU release; CPU workers retain idle caching.
The active bundled Video implementation and compatibility copies both carry
this policy. No model, threshold, image, caption or identity decision was changed.

Ruff passed. ESLint passed with 32 existing warnings and zero errors. The
production frontend build passed in 7.67 seconds. The publishable scan checked
3,045 text files with zero findings. Runtime probes detected CUDA and sm_120 in
all three converted torch runtimes, and CUDA ONNX plus OCR imports in the selected
OCR runtime. These are capability checks, not inference or performance results.

The backend has a new healthy boot and serves the matching frontend entry.
All eight checked dataset/Bank/identity metadata tables and both saved settings
file hashes stayed unchanged across restart. Private rollback copies, package
inventories and receipts are retained in ignored runtime storage.

Open: nine new GPU-ownership/fallback regression cases and updated source
contracts are written but unrun. No tests, rendered probes, production inference,
captioning, generation, training or performance benchmarks ran for this change.
Run tests only on an explicit operator request. Any later delivery must keep
source and the consolidated frontend bundle in separate commits.

## Web polish audit fixes (2026-10-26)

Branch `fix/web-polish-audit` holds the ten applicable audit fixes as local
working-tree changes. No commit, push, merge, release or backend restart.
The frontend bundle is rebuilt from this source for the fork distribution.

Changes cover deletion-dialog keyboard containment, pending settings edits,
Bank validation/load recovery, readable controls, mobile settings search,
guide search, credential visibility, Git revision dates, guide print layout
and reading progress. README, Guide, help registry and What's New describe them.
Guide dates include active bundled contributors; uncommitted content shows
Local Edits, and absent Git history reports revision unavailable.

Ruff passed. ESLint passed with 32 existing warnings and no errors. The source
privacy scan reported zero findings. Tests, responsive probes, print rendering,
physical-device checks and full qualification were not requested and did not run.
Reload the app to load the rebuilt frontend. Run no tests without authorization.

## Anima booru captions and signature traits (2026-10-25)

Task branch `feat/anima-booru-signature-tags` source `f912bcfb1` and bundle `ea52609bc`
are committed locally only. Nothing is pushed, merged to main or activated; the
running app still serves the previous build. This supersedes the "retain prose as
default" line in the 2026-10-20 Anima section below.

Anima datasets now default to booru captions (one rule in
`pixai_tagger.resolved_mode`, used by the recipe, short captions, PixAI and the
workspace selector). Anima Auto uses PixAI when installed, else the configured
vision model. Character tag lines lead with count tags, add `solo` to a lone
`1girl`/`1boy` and drop quality/score/meta/rating tags. New
`caption_options.signature_tags` is stripped from all caption forms and added to
the prompt omit rules; Suggest counts traits in 60% of kept booru captions. New
`POST /api/captions/external-recaption` writes `.txt` files to a separate output
folder only.

The operator authorized the caption-related test scope locally: 274 passed and
2 skipped (the optional privacy name list is not configured), plus 60 frontend
tests for What's New and caption options. Ruff and ESLint passed. Full
qualification, responsive probes and rendered validation were not run.

A 30-image character acceptance set was recaptioned into a separate output folder
with the local vision model. With the explicit list `armor, earring`, all 30 lines
are trigger-led single lines with no hair, eye, mark, armor, earring or quality
terms. Auto-suggest alone found `armor` in two of three runs (17-18 of 30 against
an 18-image threshold) and never found earrings (3 of 30, close-ups only).

Unfinished:
- The external recaption route has no UI button. A separate session holds that
  task and stopped because this branch was uncommitted; restart it from this branch.
- PixAI installation is resolved by the GPU-preferred inference work above.
  Real-model inference accuracy remains unmeasured for that wave.
- Auto-suggest is a starting list. View-dependent traits fall below 60%, so the
  operator must confirm or edit the list before captioning.
- Suggest on a dataset reads stored captions, which no longer contain applied
  traits; a second Suggest after recaptioning finds only new ones.
- Push, merge to main and activation need separate authorization.

## Worktree cleanup guard (2026-10-21)

`scripts/worktree_cleanup_guard.py` provides read-only preflight and Codex
PreToolUse handling. It rejects a primary checkout, filesystem links/reparse
points in the root, ancestors or tree, mounted directories, unknown Git metadata,
unreadable paths and incomplete inspections. It scans ignored directories too.
Shell worktree removal/pruning, raw deletion inside worktrees and common link
creation commands are blocked. The program performs no filesystem writes.

An identical installed copy, a PowerShell launcher and a system-Python reference
are under the user Codex hooks directory. The launcher converts missing files,
process errors and its own 12-second watchdog expiry into a blocking exit code.
The hook definition is in the user `hooks.json`, outside disposable worktrees and
the live environment. Repo and global AGENTS guidance require independent
dependencies and successful preflight immediately before managed archival.

Trust confirmed through the Codex CLI `/hooks` screen on operator order.
PreToolUse shows one installed and one active hook. The selected worktree cleanup
entry is enabled (`[x]`) and reports `Trust: Trusted`. Its displayed matcher,
launcher command, synchronous mode and 20-second timeout match the reviewed
definition. A matching trust record already existed, so no trust setting needed
changing. No hook-trust bypass was used. Hooks do not cover manual UI or OS
cleanup; keep disposable worktrees link-free regardless.

Ruff and Python/PowerShell syntax and JSON checks passed. The installed source
hash matches the repository copy. The one remaining linked worktree passed an
actual read-only inspection of 3,420 entries with zero file changes. The
implementation left Studio healthy. No worktree cleanup, restart, test or fixture
probe was part of implementation. Publication is authorized with tests off.
The deny branches remain untested under the operator's no-tests instruction.
The host UI confirms enabled/trusted registration; no worktree cleanup or test
probe was used to exercise blocking. This source-and-documentation delivery uses
`[skip ci]`. No frontend changes or bundle rebuild are required. Machine-specific
hook settings stay in user config.

## Profile LAN defaults (2026-10-21)

Prepared for `origin/main` from `c4a03f4d8` on `noble/profile-lan-publish`.
LAN access defaults on for new profiles from the popup or recovery launcher.
Switching an older local-only profile enables LAN automatically, with its own
required credential. Explicit local-only host environment overrides still win.
Busy-source and target guards precede settings writes. Failed restart scheduling
restores target settings and releases the admission gate. No extra checkbox is required.

The Guide, help search and What's New describe the defaults. Regression cases
cover defaults, isolation, local/remote legacy switches, rollback and host overrides.
Tests, responsive probes and CI tests are not run by operator order. Full
qualification is incomplete. Source and bundle delivery commits use `[skip ci]`.
Ruff passed. ESLint passed with zero errors and 32 existing warnings. The
delivery build passed in 7.55 seconds on current main, including the newer caption
and Dataset-folder work. Attribution and privacy scans have no unresolved findings.

The profile fix was activated on separate operator authorization. Its matching
activation build retained existing local storage behavior rather than loading the
newer Dataset-folder wave. The separate Dataset-folder activation below is still
pending. Recovery and data-preservation evidence are in AAR.md. Studio was already
offline at the cleanup-guard delivery precheck; this delivery does not restart it.

## Dataset folder categories (2026-10-21)

Task branch: `fix/dataset-folder-categories-20261021`. New creation uses a private
installation root plus the app subfolder and category/description/app-ID name.
The category and final location persist independently of display-name changes.
Legacy paths, append targets, Bank sources, and unrelated exports remain unchanged.
No production data, schema, allocation ledger, or service was changed by this work.

Source `9334de22137d394a8639375b34b290598d03f0bf` passed full Ruff 0.16.4 and
frontend ESLint in the cloud (zero errors, 32 existing warnings). The fork frontend
build passed with Node 24.19.0, npm 11.9.0 and Vite 6.4.3: 2,735 modules in 12.55s.
The transferred bundle has 157 verified files and the expected ten-plugin marker;
its dist tree is `cfc39df0745135d7ee18d12c29355792a97d56af`. Package and lockfile
hashes match the source. Keep the bundle in its own `build(frontend):` commit.

Regression cases are prepared but unrun. No tests or rendered validation ran;
full qualification is incomplete. Delivery is authorized with `[skip ci]`.
Runtime activation remains pending separate authorization. Local tests, builds,
installs and restarts remain prohibited. Existing Bank folder behavior and
cross-app editing ownership are unchanged. Preserve earlier state and other worktrees.


## ATK recipe controls (2026-10-20)

Image LoRA settings retain Automagic3 LR limits, layer exclusions, caption dropout, RAM latent caching, encoder/guidance flags and preview overrides through validated presets and run snapshots. Training trigger punctuation is preserved separately from safe filesystem identifiers.
The ATK Recipe editor saves related fields together and keeps failed/local drafts. The importable Character example is `docs/examples/training-presets/anima-character-automagic3.json`; it contains no dataset identity, private paths or prompts.
Ruff, ESLint and the production build passed during implementation. Tests, responsive probes and training were not run. Exact-run parity remains unverified. Keep source and the delivery bundle in separate commits, with CI skipped under the current test hold.
The local activation was separately authorized and verified. Publication does not restart the app or change dataset settings. Match the original base, images, captions and sample prompts before using the preset.
## Anima character captions (2026-10-20)

Source `1ad4b4bf3` and reconciled bundle `834df0aa7` are published to main and active after the operator-authorized restart. Preserve the separate uncommitted storage work in the primary checkout. The published bundle matches committed source; the local activation bundle also retains the pending storage controls.
Anima Character batch and Caption Lab share visible-detail guidance for JoyCaption/local vision, retain prose as default, and preserve existing appearance/body omission controls. Tag mode requests lowercase words with spaces. Stored captions remain content-only; training/TXT/ZIP add the saved trigger. ZIP export normalizes repeated leading prefixes, and previews match whole triggers instead of substrings.
Ruff and diff checks passed. ESLint passed with zero errors and 32 existing warnings. The final publication build passed in 8.60 seconds; the activation build passed in 6.53 seconds. The publishable scan checked 3,089 text files with no privacy findings. No tests, responsive probes, inference, caption jobs or training ran. Prompt instructions do not establish caption accuracy.
The new backend boot is healthy on the same profile. All 45 checked metadata tables and four settings files are unchanged; pending source hashes and served entry/four assets match the activation receipt. Rollback material and receipts remain in ignored Git storage under `anima-caption-activation-20261020`. Existing captions and images were not rewritten. Reload the client. The earlier open items below remain pending.

**Updated:** 2026-10-20 | **Branch:** fix/pwa-bank-toolbar-spacing | **Base:** 8af39502f

## State
The PWA Bank spacing correction replaces the portrait action scroller with three columns, gives large result counts two columns above the selection row, and aligns the progress track with Stop below its label. Desktop and short landscape keep compact scrolling actions. Existing labels, callbacks, scope, job polling and cancellation remain intact. Dataset's separate status/sort toolbar already wraps. Source c153a4ca2 and bundle f590ed720 are published and served by the live app, with the same backend boot. Source contracts were updated without running them. Ruff, ESLint (zero errors, 32 existing warnings) and the production build (6.94s) passed. Responsive probes and physical PWA validation are not run. Reload the PWA for the new frontend.
The CPU regression correction restores native library defaults and inherited thread limits for all LaMa launch paths and watermark localization. Ranking-only watermark jobs retain the shared cap. Score's worker, batch pipeline, shared resource policy and Bank service are byte-for-byte unchanged from the measured revision. Worker isolation, offline mode and hidden Windows launches remain intact. Source c586fe0df and bundle 45b0227a4 are active after a healthy controlled restart. No new benchmark, model inference, test execution, dependency install or saved-setting change belongs to this correction.
Local synthetic pass benchmarks compare 26ca2c116 to 8352960b0. Score total time fell from 26.237s to 14.688s on 512 inputs (44.0% less elapsed time); all heads completed, style groups matched and stored scores differed by at most one rounding unit. Face-mask startup/detection took 21.2% less total time, but no actual mask was generated. CPU LaMa regressed from 18.854s to 27.607s (46.4% more elapsed time) with identical pixels. Untiled CPU watermark localization regressed from 12.766s to 14.820s (16.1% more time) with identical results and no window failures. Clean face, WD14, watermark ranking, identity, SigLIP2, Quality-core and dedup-core pairs show no clear throughput gain. See docs/PASS_BENCHMARKS.md and ignored Git storage pass-benchmarks-20261019-1. No runtime/config/source-data change or full test run is part of this measurement work.
Final source review covered Score batching/backoff and publication, native-thread budgets, face/semantic checkpoint writes, retained face/pose heads, Framing request ownership/cancellation/source checks, and the controlled benchmark receipts. It found one Score failure-boundary defect: an optional head OOM at minimum batch discarded a successful CLIP embedding and other scores. The fix keeps those completed values and reports a head-specific error, while multi-image memory pressure still backs off. Added three regression cases without running them. Ruff and source review were the checks for that fix; the later authorized pass benchmarks are separate evidence.
Framing tuning is implemented: Dataset warms its provider once, then uses the shared bounded request pool; database operations stay on the owner thread and results recheck source bytes and scope. Stop joins submitted requests before model release and saves no further Dataset results after cancellation. The shared image gate copies only the resized raster while preserving JPEG pixels and stripping metadata. Capability import probes now use CREATE_NO_WINDOW to address Windows console flashes.
Ollama 0.40.5 forces qwen3vl to one execution slot in server/sched.go. Increasing LDS or OLLAMA_NUM_PARALLEL does not remove that guard. No vendor binary, model, prompt, output budget, precision, crop threshold or live configuration was changed.
The operator authorized a local synthetic benchmark. Eight 6-megapixel fixtures produced identical prepared JPEG bytes; preparation median fell from 0.6411s to 0.5937s (7.4% less time). The final controlled benchmark used a fixed seed, per-path warm-ups and ABBA order with two measured passes per path. ComfyUI was ignored only in the isolated benchmark config to remove periodic failed-connection overhead. Dataset median was 9.9089s before and 9.2283s after (6.9% less time). Bank median was 9.9952s before and 9.9344s after (0.6%, within observed variation, so no Bank end-to-end gain is established). Every timed pass classified 8/8, with identical framing buckets and angle/expression labels. Earlier 14-15% figures included startup or retry noise and are superseded. The first harness attempt rejected workers because its isolated queue-manager app was not registered; the corrected harness retains the production GPU fence. No speed result is taken from that failed attempt.
New regressions are written but unrun. The local benchmark is the only newly authorized test scope. Earlier cloud qualification below applies to the base, not this tuning wave. Source 971c1b0a9 and bundle 106ce1328 are now active after the operator requested the live flicker repair. The supervisor restart was healthy, kept the same profile, and preserved all 46 metadata-table fingerprints and four settings-file hashes. Served entry and JavaScript bytes match the built bundle. Capability helpers now launch with CREATE_NO_WINDOW; terminal rendering itself still needs operator observation.
Cloud repair passed full qualification in run 39367594617 on source/bundle 2d74f60e9: backend 10,218 passed / 15 skipped plus 8 subtests, frontend 6,322 passed / 4 skipped, bundled Python 229 passed and Linux startup 13 passed. All browser steps passed, including all 10 Image Sources cases and 13 header checks with no skips. Backend runtime was 22m16s. Two optional privacy name checks lacked an external name list. No local tests ran. The launch-only workflow commit stays on the validation branch and must not reach main.
All Bank/Dataset pass families have been reviewed. Source 8eb711979 and bundle be92d4fa2 are active after an idle, backed-up restart: hardware-scaled worker budgets, adaptive CUDA Score batches, bounded ONNX sessions, unused face-head removal and rate-limited embedding checkpoints. Models used for scores/identity/pose, precision, thresholds, image validation and provenance stay intact. Local Framing and completed pass measurements are recorded above; remaining speed claims are unmeasured.
Dataset Auto-Crop now shares Bank's status and grid-selection controls. The default is kept and undecided; a selection narrows that pool. Rejected images require an explicit bin/all scope. Empty selections cannot widen the run. Choices remain after a failed request. Source 66125fce8 and bundle 5b0f11dac are active after a controlled restart.
Confidence-gated Auto-Crop is implemented in the image editor and as an opt-in Bank/Dataset Framing option. The shared server gate defaults to 90%; missing/invalid/lower confidence skips pixel writes. Confidence is an uncalibrated model estimate.
The earlier cloud tests and rendered checks are complete. No production inference job was started for this activation. A new healthy backend boot serves the matching built bundle. Dataset metadata and four saved configuration files are unchanged. Bank inventory and Forget Missing requests occurred during activation; the Bank image table changed while surviving rows stayed identical. Cloud qualification passed on the earlier repair commit; the new Framing wave has local benchmark and static evidence only.

## Done this session
- Corrected portrait Bank action, count and progress layout. Preserved the existing probe markers and limits. Added the What's New entry and a dated mobile-workflow note that separates this unqualified layout change from older browser evidence.
- Added a native-thread opt-out to the shared worker environment and streamer. Applied it to single-image, bulk and progress-streamed LaMa jobs, and to watermark jobs with localization. Added ten parameterized regression cases without running them. Updated Guide, settings reference, What's New and the benchmark report; preserved historical timings as pre-correction evidence.
- Recorded local pass timings, numerical/pixel comparisons and resource usage. Discarded trials that overlapped another queue's work and repeated the affected comparisons. Used synthetic inputs only; all private logs and paths remain in ignored Git storage.
- Corrected minimum-batch Score head OOM handling after final source review. Preserved larger-batch OOM backoff, including a single NSFW input competing with a larger CLIP batch.
- Added bounded Dataset Framing overlap, first-request provider warm-up, source/scope rechecks and explicit changed-image results. Bank already used the request pool; its new shared change is bounded image-copy overhead only.
- Added concurrency, cancellation, source-replacement, image-byte equivalence and no-window probe regressions without running them. Removed unqualified speed claims from the concurrency controls and documented the server-slot limit.
- Fixed the Image Sources status layout and added verification that its selected ffmpeg binary runs. Added broken/unconfirmed binary and failed-install regressions.
- Updated the Score Stop test to select database write-back separately from inference batching. Reconciled the video schema inventory, lightbox hosts, queue layout contracts and Guide anchors without relaxing browser thresholds.
- Added shared native thread budgets to inference worker environments, preserving stricter inherited limits and the parent environment. Quality scan and Score preparation use the same CPU-capacity policy.
- Score batches CLIP and NSFW together, sizes batches from free CUDA memory, backs off on OOM and isolates other failures per image. Stop saves the current batch; runtime output reports its budget.
- Face/angle and Dataset face sessions bound ONNX threads and disable idle spinning. Face/identity analysis keeps identity and 3D pose inputs while skipping unused heads; face masking uses detection only.
- Face and SigLIP2 caches share Score's checkpoint interval. Normal Stop/completion flush all finished work; abrupt process termination can require more recomputation. Face cancellation also reaches the error path.
- Wrote CPU-budget, ONNX-pool, batch-equivalence, OOM-backoff, isolated-head-failure, batch-Stop/resume, replaced-source and checkpoint-durability regressions without running them.
- Extracted the shared Bank/Dataset status and selection controls without changing stored scope IDs. Dataset shows eligible counts, blocks empty scopes and clears stale grid selections on navigation. Framing waits for bulk curation to finish.
- Dataset validates status/ID options before reserving the GPU, intersects them with dataset ownership, excludes rejected images by default and rechecks status after inference before saving.
- Added scope, selection, foreign-ID, invalid-input and status-change regressions without running them. Updated Guide, help keywords and What's New.
- Published source 66125fce8 and bundle 5b0f11dac on the task branch with CI skipped. Activated both from a clean main checkout after an idle-work check and local metadata/settings backup. No crop or inference was used for deployment readback.
- Added shared confidence validation, full-subject crop geometry and source-byte checks in auto_crop.py. Framing requests crop evidence in the same model call, including on compute peers.
- Bank preserves pass status/selection scope, queue options, existing edit history and its active mutation reservation. Reports crops/skips/failures; no source file is overwritten.
- Dataset Auto-Crop includes already-classified image files, uses an exclusive activity reservation and atomic crop publication, and provides Stop Framing. Changed previews receive fresh versions.
- The image editor's Auto-Crop saves after a qualifying detection. Manual crop remains available. Failed saves retain the detected box; aspect ratios cannot cut the detected subject.
- Updated Guide, help anchors, README and What's New. Wrote confidence/bounds/source-change, stop-isolation and Bank/Dataset regression cases without running them.
- Activated source 46926f85b and bundle d1ca52fd0 after an idle-work check and local metadata/settings backup. Served entry and JavaScript bytes match the built bundle; no jobs or inference were started.

## Open
0. When explicitly requested, check the corrected Bank header/count/progress layout on portrait phones, short landscape, tablet and desktop. Include large counts, long labels and running/stopping/stale jobs. Physical iPhone/PWA acceptance remains open; source classes and the build do not prove geometry.
0. Post-correction LaMa and DINO throughput is unmeasured. Run another benchmark only on an explicit request. Use the updated launch policies: the historical direct-worker harness does not pass the new native-thread opt-out. The implementation restores pre-tuning library defaults rather than choosing an unmeasured replacement count. Real-face recognition/pose and large-bank checkpoint gains remain unmeasured.
1. The broad regression suite remains unrun for this wave; run only an explicitly requested scope. Real-image accuracy and a Bank end-to-end speed gain are unmeasured. If terminal tabs still flash with the updated server, identify the launching process before changing another helper.
2. Auto-Crop confidence calibration, crop accuracy and live providers remain unverified; the cloud suite and existing browser checks passed. Run only an explicitly requested scope. Fixture speedup qualification against aeb09dae9 also remains unrun.
3. The operator chose a local identity accuracy set. Await its location/labels and explicit evaluation authorization; keep images local. Report wrong names, misses, abstentions and provenance. Similarity thresholds remain unmeasured heuristics.
4. Physical phone/PWA acceptance, installed-source trainer compatibility and real GPU/training comparisons remain operator gates. Opt-in live encoder/Ollama checks were not run.
5. If the Bank tab error recurs, collect the first browser ErrorBoundary line. The original live tab error and earlier desktop tag timeout have unconfirmed causes.

## Decisions
- Dataset Auto-Crop uses Bank's kept/undecided default, explicit kept/undecided/bin/all choices and selection priority. A selection excludes rejected images; choosing a status scope replaces the selection. Legacy classification without Auto-Crop keeps its existing pool.
- Image Sources uses manual Scan, Load Previews, Download and Import Images actions. Opening a panel does not start network work.
- Keep two aligned columns of text/controls above the full-width normal Bank thumbnail grid. Stack controls on mobile.
- Auto-Crop uses full subjects with roughly 10% padding and a 90% default minimum. The editor saves in one click; Framing cropping is opt-in. Model confidence is not measured accuracy.
- Preserve Bank derivative saves and Dataset training-image crop limits. Retain the selection after failed saves; refuse ratios that cut the detected subject.
- Keep main's aligned queue columns and its shared human-confirmed identity records, correction/Undo behavior, subject regions and content/model provenance.
- Every test run needs an explicit request. Delivery without tests uses [skip ci] and does not claim full qualification.
- Reuse immutable fixture inputs only. Keep per-test writable files and Git metadata, fresh app/database/config/plugin state, and real integration transports.
- Keep worker counts, loadfile scheduling, request budgets and test parameter sets. Optimize setup and teardown instead of reducing coverage.

## Traps
- Build away from the running checkout. Backend activation needs a metadata backup and a controlled restart with the normal CSRF session; do not import create_app against production as a check.
- Only the requested local synthetic pass benchmarks are authorized. Full tests and responsive probes remain off. Static lint/build/privacy inspection is permitted. A competing local job invalidates a timing pair.
- Keep frontend source and generated dist in separate commits. Preserve unrelated worktrees and the original scraper branch.
- Keep real data names, images, settings and credentials private. Checkpoint metadata under ignored Git storage only.
- Do not move Auto-Crop inference into passive requests/effects. Keep old route/help/What's New identifiers. Failed-save exceptions must reach CropModal.
- Do not merge upstream branches. The upstream review below is carried forward unchanged.

## Pass review
| Pass family | Result |
| --- | --- |
| Quality | Existing single decode supplies metrics/provenance/hash/thumbnail. Preparation workers now use the shared CPU policy. |
| Score | Bounded preparation/native threads; adaptive CLIP and NSFW batches; per-image failure isolation and batch Stop. |
| Semantic index | CLIP inherits Score changes. SigLIP2 keeps its existing model/processor and limits full-cache rewrites. |
| Faces/person groups | Bounded ONNX pools without idle spinning; identity/pose heads retained; unused heads skipped; checkpoint I/O limited. |
| Angles | Shares the face worker and keeps its 3D pose estimator and yaw gates. |
| Watermark detection | Shared worker budget; existing streaming detector chunks and memory-bounded tile sweep retained. Vision concurrency stays configured. |
| Text scan | Existing vision/OCR route and persistence retained; native worker budget applies where an inference worker is used. |
| Watermark crop | Existing lossless image-edit and mutation guards retained. |
| Watermark inpaint | Native worker budget; LaMa keeps one model for bulk work. External Klein/ComfyUI scheduling stays unchanged. |
| Improve/upscale | Native helper budget; external ComfyUI workflows and GPU ownership stay unchanged. |
| Framing/Auto-Crop | Existing vision concurrency, confidence gate, source fence and serial crop publication retained. |
| Medium | Existing cached Score embeddings and prototype classifier retained. |
| Semantic dedup | Existing cached embeddings, bounded comparisons and threshold semantics retained. |
| Caption | Native worker budget; WD14 adds ONNX limits and retains eight-image batches. Existing VLM concurrency and bulk caption workers retained. |
| Identity/masking | Identity retains detection/recognition/3D pose. Face masking skips unused face heads. |

## Verify
Local PixAI comparison (2026-10-26): operator authorized separate outputs only. The committed worker and current worker each processed the same 31 byte-identical local image snapshots on CUDA with FP32 and unchanged model thresholds. Four measured passes used before/after/after/before order after warm-up. Median worker wall time was 27.419s before and 27.424s after; no speed gain was demonstrated. Both repetitions returned identical raw maps within each version, with no image errors. All 31 baseline captions matched the stored captions. Category-policy violations affected 25 captions before and zero after; omitted identity tags affected three before and zero after; false transparency tags affected five opaque images before and zero after. These counts overlap. Three previously reviewed visual tagging errors remain, so exhaustive caption accuracy is not established. All production database table fingerprints, settings, source images and caption sidecars stayed unchanged. Each version has 31 separate text outputs under ignored data/pixai-comparison-20261026-01, with metrics in report.json. Studio was offline and its normal profile launch lock was held; the GPU window used an isolated database. Configured-address probes did not reach the local services, so direct loopback checks monitored idle ComfyUI/Ollama during measurement and local ComfyUI acknowledged release. The private harness now pins loopback addresses for future comparisons. No regression suite, cloud tests, commit or push ran. Performance improvement and the remaining visual errors are open.

PWA spacing: privacy inspection covered 3087 text files with zero findings; added attribution and whitespace reviews were clear. The compiled CSS contains the new grid/wrapping rules. HTTP readback matched the delivered HTML, entry JavaScript, CSS and Bank chunk; the backend boot was unchanged. No API writes, model work, tests, responsive probes or screenshots were used for this frontend-only delivery. Publication receipt stays in ignored Git storage, pwa-spacing-delivery-20261020.json.
Native-default activation: new healthy boot, same profile, served entry and JavaScript identical to the built bundle, all 46 metadata-table fingerprints and four saved-setting hashes unchanged. Work stayed idle. Backup and receipts remain under ignored Git storage, lds-auto-crop-activation-20261019-fec84f07. Source and bundle are separate commits with CI skipped. No model job or test was used for activation readback.
Native-default correction: Ruff passed; ESLint has zero errors and 32 existing warnings. Five changed Python files parsed without imports or execution. The final production build passed in 7.00s after normalizing the two changed Guide sources to their committed LF form. Source inspection confirmed that only LaMa and localization bypass the default cap, including LaMa's shared streamer. The four Score/resource/Bank source files match the prior revision byte for byte. Privacy inspection covered 3087 text files with zero findings. Tests, new benchmarks, inference and rendered probes were not run; full qualification remains incomplete.
Local synthetic benchmarks: every accepted compute run completed its full requested input set with prepared models. Score/SigLIP2 vectors were numerically close, Score style groups matched, and other measured outputs/pixels matched. All 512 main fixture hashes stayed identical. Both linters passed (ESLint: zero errors, 32 existing warnings); privacy inspection covered 3087 text files with zero findings. Only the requested benchmark scope ran; the broad regression suite and cloud CI were not run. This delivery changes documentation only.
Pass tuning activation: source 8eb711979 and bundle be92d4fa2 are active in a new healthy boot on the same profile. Served entry and JavaScript bytes match the build. All 46 metadata-table fingerprints and all four saved-setting hashes match the pre-activation checkpoint. Work remained idle; no tests, inference or benchmarking were used for this deployment readback. Backup and receipts are under ignored Git storage, lds-auto-crop-activation-20261019-1f7da945. Both task-branch commits use [skip ci].
Pass tuning: Ruff and ESLint passed; ESLint has zero errors and 32 existing warnings. AST parsing covered 20 changed Python files without imports or execution. Production build passed in 6.74s. Privacy inspection covered 3084 text files with zero findings; added-source attribution inspection and whitespace review had zero findings. The pure-text outbound inventory has zero differences. Tests, fixtures, inference, benchmarks and rendered checks were not run. No workflow, dependency or saved-setting changes were made. Full qualification and throughput/equivalence measurement remain incomplete.
Dataset scope source inspection: Ruff passed; ESLint reported zero errors and 32 existing warnings. Three changed Python files parsed without imports or execution. Production build passed in 6.76s. Privacy inspection covered 3079 text files with zero findings; whitespace review passed. No tests, fixtures, browser checks, model inference or rendered probes ran. New regression cases remain unrun. Full qualification is incomplete.
Dataset scope activation: new healthy boot, same profile, matching served entry and bundle bytes, idle work state and unchanged hashes for four configuration files. Of 46 metadata tables, 45 were identical. The Bank image delta was 3427 added pending rows and 1267 removed pending rows, with zero field changes in surviving rows. Timestamped logs show successful Bank create/inventory and Forget Missing requests during that interval. No live data was restored or overwritten. Backup and filtered metadata/request receipts remain under ignored Git storage, lds-auto-crop-activation-20261019-899e4e9e.
Auto-Crop source inspection: Ruff passed; ESLint passed with zero errors and 32 existing warnings. AST parsing covered nine Python files without imports or test collection. Final production build passed in 7.04s. Privacy inspection covered 3075 text files with zero findings; new attribution scan had zero findings. The pure-text outbound inventory has zero differences. No tests, fixtures, model inference or rendered probes ran. Bank and Dataset confidence policy uses the same server helper; options are validated before queued admission or the Dataset GPU window. Bank framing is rebound to the saved crop's fingerprint. No workflow or dependency changes were made. Accuracy and full qualification remain unverified.
Previous confidence-wave activation readback confirmed an idle app, a new healthy boot on the same profile, matching served entry/bundle, identical fingerprints for all 46 metadata tables and unchanged hashes for all four saved configuration files. Checkpoint and receipts remain under ignored Git storage, lds-auto-crop-activation-20261019-8d5cbaf4. No real image crop or model call was used for verification.
Historical fixture optimization: source comparison against aeb09dae9 retained all 75 existing test function bodies/decorators in its five changed files, with one new isolation regression. Both linters/privacy inspection passed. Tests and benchmarks did not run.
Prior application baseline aeb09dae9 records the merged scraper/Auto-Center activation and its metadata checkpoint. Those operational results are historical and do not qualify this wave.
Prior identity/upstream qualification: 2673a79faf05a5d01d1c85585585620be51a2bbf, Fork Gates 39183822421 and post-push CI 39185814233. Queue run 39189043465 was cancelled before full Gates finished; no further tests were authorized.
Scraper tip c053c7d72 had successful lint/build/privacy inspection, with 32 existing ESLint warnings. Auto-Center regression files were written but never run; no live model call or rendered check was made.
Permitted commands (use the existing pinned interpreter from the primary checkout when this worktree has no .venv):
```powershell
.venv/Scripts/python.exe -m ruff check .
cd frontend
npm run lint
```

### Carried-forward upstream review
On 2026-10-23, upstream's default branch was v2 at 153c4d86539b7196a29bc36e2cedca4cc3d946f9. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after the previous reviewed SHA a300b0b23 (an ancestor of the new head) on fork branch `upstream-review/2026-10-22` at 08c2688ae. The window has 4 commits, all part of upstream's opt-in usage statistics release 2026.10.23. No new upstream branches. Nothing touches studio.db or the schema.

| Upstream commits | Class and evidence |
| --- | --- |
| 143134ff6 | PARTIAL PORT, ported as `7002f55ca` (bundle `95ffd555a`). Taken: the Train button single-flight launch guard (`utils/singleFlight.js` + test, `launchPending`/`aria-busy` in `TrainingPanel.jsx`, errors toast instead of an unhandled rejection) and its What's New entry; busy label has no ellipsis (fork contract). Skipped: typed refusal classes (`operation_errors.py`, `usage_error_*` attributes), `training_usage.py` and every `usage_statistics` hook. They only feed the collector this fork does not ship (FORK_NOTES: no usage-statistics collector). |
| d73ecbcb9 | SKIP-BUILD. Fork bundle rebuilt from source. |
| ae87a2ed5 | SKIP. Usage lifecycle observer (`usage_lifecycle.py`, SQLAlchemy commit listeners), expanded PostHog categories and fresh opt-in UI, guide text about PostHog Cloud EU, `APP_VERSION` 2026.10.23. All collector-only; the fork keeps no collector and its own version. |
| 153c4d865 | SKIP-BUILD. |
| 64ae2ce57 (from 2026-10-21) | PORT, still open. Port on its own task branch (conflicts and Divergence 5 test patch as noted on 2026-10-21). |

Decision: the port is local commits on `upstream-review/2026-10-23` (based on `upstream-review/2026-10-22`, whose 2026-10-22 ports are still not on main), not pushed. Gates (`-Phase Gates -ScratchRoot D:\tmp`) ran on 7002f55ca: lint, build, startup, plugins and the frontend suite passed (frontend 5255/5255 and bundled 1073 pass, 0 fail); backend 1 failed / 10339 passed, the one failure being the known `test_video_bank_service::test_a_stills_set_reuses...`. Fork bundle `95ffd555a` is the gates build. The next review (2026-10-24, below) started after `153c4d865`. Do not merge upstream/v1 or upstream/v2.

On 2026-10-24, upstream's default branch was v2 at 54f5bbe53ff0949245cbd12dcc164eec6c4412b0. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after 153c4d865 (an ancestor of the new head) on fork `main` at 361dc9768; merge base with upstream/v2 is d13337cc3. The window has 2 commits, both about the plugin store's free/member feature comparison. No new upstream branches.

| Upstream commits | Class and evidence |
| --- | --- |
| 5b764fccd | REJECT. Divergence 12 (offline runtime, no plugin catalog) and the support/Patreon-wording skip. Seven of its eight files (`plugins/store/catalog.py`, `routes.py`, `services/patreon_core.py`, `tests/test_patreon_access.py`, `pages/store/Catalog.jsx`, `PluginCard.jsx`, `tests/patreon-access-render.test.mjs`) do not exist in the fork. The eighth, `whatsNew.js`, only gains an entry for the rejected /plugins comparison feature. |
| 54f5bbe53 | SKIP-BUILD. Only `frontend/dist`; the fork rebuilds its own bundle. |

Decision: nothing ported, so no ports, branch, or FORK_CHANGELOG row. The next review (2026-10-31, below) started after `54f5bbe53`. Do not merge upstream/v1 or upstream/v2.

On 2026-10-31, upstream's default branch was v2 at c6a26637d6a5c8f9fb092cc2fa5604ce47a7323f. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after 54f5bbe53 (an ancestor of the new head) on fork `main` at 6a659e799; merge base with upstream/v2 is d13337cc3. The window has 6 commits (public maintenance release 2026.10.31). No new upstream branches.

| Upstream commits | Class and evidence |
| --- | --- |
| 39151640e | REJECT. Divergence 12 (no plugin catalog). `plugins/store/catalog.py` and `tests/test_patreon_access.py` do not exist in the fork. The remaining `manifest.py` hunk only adds `ManifestNeedsNewerApp`, which only the catalog parser catches. |
| 5d5b43ed1 | REJECT. Divergence 12 (no in-app update check). Every hunk reads `/api/update/patreon` in `CheckUpdatesButton` and adds a members banner and the Updates card anchor; the fork's `App.jsx` has no `CheckUpdatesButton`, `UpdateBanner` or `/api/update` call. |
| d26c97841 | REJECT. Divergence 1. The new first question is Local or API; the fork's engine catalog has only Klein and Krea (both local), so the API path would offer nothing. The API engine card links in `VariationCatalog.jsx` are dead code here. It also conflicts in 5 files, and the fork's `SetupPage.jsx` already differs from upstream's parent by 486 lines. NEEDS DECISION for the owner: the independent ideas (Ollama and LM Studio always offered in captioning setup, shorter plan-row copy, the ComfyUI folder field on the welcome screen) are not ported; say so if they are wanted as separate fork work. |
| af22a215c, c6a26637d | SKIP-BUILD. Only `frontend/dist`; the fork rebuilds its own bundle. |
| c3db464d1 | PARTIAL PORT, ported as `dad67d919` on `upstream-review/2026-10-31` (record in `29ba91beb`). Taken: SettingsLink pointers from the ai-toolkit, ComfyUI, local prompt model and Bank threshold warnings to the exact field (`BankThresholdsPanel`, `DatasetWorkspace`, `TrainingPanel`, `EnhancePromptButton`, `ComfyNodeRepair`, `CaptioningSection` anchor `bank-quality-thresholds`), `failureView.checkToolkit` with its test, the Training Hugging Face access error linking to `HF_TOKEN` with an in-run read-token field (`HuggingFaceTokenSetup.jsx`, `useHuggingFaceTokenPresence.js`, `SettingsPage` presence notices) and two What's New entries. Skipped: Patreon membership gating of plugins (`membership.py`, routes, hooks, registry, `PluginSlot`, lifecycle, store cards, guide text) and the update-status refactor (Divergence 12), `APP_VERSION` 2026.10.31 (fork version rule), and the third What's New entry. `RunError.jsx` and its `RunsHub` wiring are left out because they centre on rental runs (Divergence 4); the hook drops the `HF_CLOUD_TOKEN` lookup. Not carried: `test_plugin_membership.py`, `membership.test.js`, `updateStatus.test.js` changes and `run-error-render.test.mjs`. |

Decision: one partial port, as local commits `dad67d919` (source) and `29ba91beb` (FORK_CHANGELOG row) on `upstream-review/2026-10-31` (based on `main` at 6a659e799), not pushed. The fork bundle is not rebuilt, so `frontend/dist` on that branch is stale until a build runs. No tests, builds or lint ran: only `node --check` on the four changed plain `.js` files (clean), a conflict-marker sweep, a rejected-term sweep over the added lines, `git diff --check` and an attribution/identity scan (clean). The changed `.jsx` files were not parsed; `settings-link-target-contract.test.mjs` and the Training panel contracts were not run. Every new focus id was checked by hand against `LocalToolsSection.jsx` and `CaptioningSection.jsx`. The next review (2026-11-02, below) started after `c6a26637d`. This port is on main as `6687808ad` (merged in `5e083edc1`); the `dad67d919`/`29ba91beb` hashes above and the "not rebuilt" and "not pushed" statements are stale after the 2026-11-01 history rewrite and delivery. Do not merge upstream/v1 or upstream/v2.

On 2026-11-02, upstream's default branch was v2 at 6671196e1eaaf3d8221ce596c7726d97d4e34f13. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after c6a26637d (an ancestor of the new head) on fork `main` at c41cc3ab7; merge base with upstream/v2 is d13337cc3. The window has 1 commit. No new upstream branches.

| Upstream commits | Class and evidence |
| --- | --- |
| 6671196e1 | REJECT. Divergence 5 (upstream tests the fork deleted stay deleted) and Distribution (packaged images are not part of this fork). It changes one line in `backend/tests/test_docker_gpu_updater.py` (the channel resolver check gets `BAT_TIMEOUT` instead of a 30 s limit). The fork deleted that file in `bc62ffc24` ("Remove the packaged image install path"); neither `BAT_TIMEOUT` nor the resolver test exists in the tree. Nothing to port. |

Decision: nothing ported from upstream, so no FORK_CHANGELOG row. Gates for the deferred 2026-10-31 port ran on main `c41cc3ab7` with explicit permission (frontend lint, build and frontend tests only): Ruff passed; ESLint 0 errors and 32 existing warnings; the production build passed and its output matched the committed `frontend/dist` exactly (no tracked change). Targeted frontend tests (`settings-link-target-contract`, `local-only-engines-contract`, `training-failure-contract`, `trainingFailure.test.js`) passed 40 of 40. `npm test` ran: bundled suite 1073 passed, 0 failed, 4 skipped; core suite 5272 passed, 6 failed. One failure came from the port: `HuggingFaceTokenSetup.jsx` put three U+2026 characters in visible text (no-ellipsis contract). Fixed in `7ab55f090` with bundle `a6c60a66d`, merged as `27add3530` from `upstream-review/2026-11-02`. The other five failures are not from the port and remain open: `bankThresholds.test.js` (occupied-bank refusal wiring), `DatasetGridPaging.contract.test.js` (pager classes), `bank-review-lightbox-contract.test.mjs` (`onReviewDecided`), `whatsNew.test.js` (newest id `2026-11-01-faster-keep-reject` sorts above the top entry `2026-11-01-bank-thumbnail-shapes`), and `plugin-framework-guide.test.mjs` (guide anchor list gained `pixai-pre-tags` and lost `add-a-tag-to-selected-images`). The no-ellipsis test also still fails on U+2026 in `App.jsx` (Restart Studio text), `ExternalRecaptionDialog.jsx`, `whatsNew.js` and the bundled resource monitor readout. Not run: backend pytest (including the privacy, local-only and outbound gate tests), `scripts/gates.ps1`, cloud CI and rendered probes. The running backend was not restarted, so it still runs pre-merge Python; a restart is needed for backend changes. The next review (2026-11-08, below) started after `6671196e1`. Do not merge upstream/v1 or upstream/v2.

Resolved the same day on `fix/frontend-contract-tests`; all six listed failures now pass (`npm test` core 5278 passed, 0 failed; bundled 1073 passed, 0 failed, 4 skipped). Stale contracts updated to the code: `bankThresholds.test.js` allows the `payloadLater` branch and `bank-review-lightbox-contract.test.mjs` expects `refreshPayloadSoon` for `onReviewDecided`. Code changed: `flex-wrap` restored on the dataset grid pager (the row stays full width and only wraps when it cannot fit; layout measured in Chromium at 220, 300, 340 and 400 px), the `2026-11-01-faster-keep-reject` entry moved to the top of `whatsNew.js` so no id changes, `guideHosts.js` follows the guide headings (`add-a-tag-to-selected-images`, `gpu-inference` added, `pixai-pre-tags` moved), and U+2026 removed from visible text. Not run: backend pytest, `scripts/gates.ps1`, cloud CI, rendered probes of the real app.

On 2026-11-08, upstream's default branch was v2 at e2167790e9b94403a142b3ec1183e9855e2d77ca. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after 6671196e1 (an ancestor of the new head) on fork `main` at 279a3b56b; merge base with upstream/v2 is d13337cc3. The window has 55 commits (public releases 2026.11.03 through 2026.11.11). No new upstream branches.

| Upstream commits | Class and evidence |
| --- | --- |
| 9b777fb8a, 08c173501, 7017901a8, 894e3e743 | PORT + DIVERGENCE, as `4fec280b1`, `988d00acc`, `499a59197`, `d08657678`. Local token protection (`LDS_REQUIRE_LOCAL_TOKEN`), off unless set. `netguard.py` keeps the Divergence 6 `cluster.join` and peer-bearer bypasses below the early loopback return. `run.py` calls `ensure_access_token` before the double-launch check and keeps the fork's `_announce_when_ready`/`_local_browse_url`. Settings runtime keys, `apply_saved_token`, the Server card and What's New `2026-11-07-z-local-token-settings-card` are ported; the guide's `start.sh` mention is dropped because this fork has none. |
| d49b4ab03 | PORT + DIVERGENCE, as `d4873b73e`. Setup opens on the tools overview; the retargeted older What's New entry is dropped and fork labels (`Downloads & Repair`, `Guided Setup`) are kept. |
| 5aa62f1b8, 370fa7e21 | PORT + DIVERGENCE, as `e2cf860d1`, `1cc2664c2`. Environment repair and `.env` secret precedence. The new config test uses `HF_TOKEN`, a fork `SECRET_KEYS` entry. |
| 3260fa556, 13afee508, ab49acaab | PORT + DIVERGENCE, as `62c6f0e89`, `21939fad8`, `33c9abcb2`. The `civitai_publish.py` hunk is dropped (Divergence 12); `test_studio_service.py` merged (Divergence 5); link backfill v3 replaces the fork's v2. |
| f845a1e1e, 1099f527d | PORT + DIVERGENCE, as `8033c77bb`, `3946b3377`. MOSS 4 MP cap and the Krea negative prompt, without the `MemberOptions` import from the rejected members commit. |
| 98a343c61 | PORT + DIVERGENCE, as `fdba3d7e3`. Camera-view regenerate, merged into the fork's grid tile. |
| 064192cdc, fb05a408e | PORT + DIVERGENCE, as `6b04a1b0a`, `425c818cf`. A Stop is no crash. `_watch_training` takes `run_token`, passed by the image and video launches; `test_training_usage.py` stays deleted (Divergence 5). The test hunk for the rejected Hub card is dropped. |
| f0badd3a5, 12073e43a, b4670a205, 74de4debc, 593793dd8, 2c0bc1aec | PORT + DIVERGENCE, as `02b8772ea`, `ada21bc6a`, `73309941a`, `bd9b54d29`, `9bfa671ae`, `28d121827`, plus the Setup path `183e2acf4`. HEIC/HEIF and AVIF imports and the Bank decoded-copy lane. `pi-heif==1.4.0` is a pinned core requirement (owner decision). The fork's upload-queue filter (`importFilePolicy.js`) admits both formats by content, and the fork's plain-tuple watermark and tags jobs read decoded copies. Only `ImageTooLargeError` was taken from `604c89ec5`. |
| 1131d77f9, 1a6ceae3d, ec134c37e | PORT + DIVERGENCE, as `fab4115bf`, `585e1fc2b`, `c72788606`, plus `6ed50c562`. `GpuBusyError` keeps the fork shape and adds `hold=`. `6ed50c562` adds the fork `TrainingAlreadyRunning` that the queue wait needs, because upstream's lives in the rejected usage-statistics refusal module. The queue launches only the image lane; the video lane's refusals are unchanged. |
| 23604dc8e, 91cc1b01b | PORT + DIVERGENCE, as `878a5a63a`, `7b474cd7f`. `start.bat` python-on-PATH block between steps 1 and 2 (Divergence 8, ASCII, no `LDS_OPEN_BROWSER`); the two 2026-11-08 What's New entries sort above the fork's 2026-11-08 entries. Firefox copy calls `copyWhenReady` in the click and keeps the fork's `copyText` fallback box, with no ellipsis in the busy label. |
| 604c89ec5 | REJECT. Usage-statistics import reasons (Divergence 12). `ImageTooLargeError` alone was added in `02b8772ea`; its raise site was not changed (see below). |
| 32551ea54, 3d9aeffcb | REJECT, owner decision. Plugin recovery copies and the FAQ pages. |
| a54c8b455 | REJECT. Patreon members previews (support-wording skip, Divergence 12). |
| 92c0e5241, fffa7407d, abbc7da90, dc223d111, 8922f9f4e, fe96da8e4, f09379e79 | REJECT. Release bumps; the fork keeps its own version. |
| b6fabf30b, d7040f151, e26350e95, ba33f8b29, 255dacd6b, 2d87965d1, 82c79c0c1 | SKIP-BUILD. Only `frontend/dist`; the fork rebuilds its own bundle. |
| c16b36f3a, a85848858, 1d8a47bef | REJECT, owner decision. README training answers and the vast.ai links (Divergence 4). |
| a63ede435 | REJECT. Plugin ZIP size; external plugin archives are refused (Divergence 12). |
| cddc69fad, bda806deb, 1c5a6153c, 7877c748f | REJECT. Cloud-lane and full-model commits (Divergence 4). |
| 6ac3a4597, bc160f1ff | REJECT, owner decision. GitHub Pages site. |
| e2167790e | REJECT, owner decision. Upstream's rules and contributor docs; the fork's rules stay its own. |

Decision: 26 picks and 2 fork commits, as local commits on `upstream-review/2026-11-08` (based on `main` at 279a3b56b), not pushed, in a linked worktree. Bundle `c67f8a353`. Tests were not authorized for this run. Passed: `ruff check .`, ESLint 0 errors and 32 existing warnings, `npm run build`, conflict-marker sweep, rejected-term sweep (only hit: `VAST_API_KEY` in a test, an existing fork secret key), `git diff --check`, attribution and identity scans. The outbound inventory was reviewed by reading: no new call site or host. Not run: pytest, `node --test`, `npm test`, responsive probes, fixture checks, `scripts/gates.ps1`, cloud CI, and every test the picks brought (written only). The running app's backend was not restarted and `main` is unchanged. Known limits: under `LDS_REQUIRE_LOCAL_TOKEN` the `run.py` `ProfileError` path opens a tokenless tab and `routes/video_live.py` `token_required` still ignores the lock; LAN `server.require_token` users re-present the token once after the session binding and `/?token=` now redirects; `validate_input_header_dimensions` still raises plain `ValueError`, so an over-budget Bank HEIC is remembered as undecodable until the file changes or the app restarts; the Bank split preview still counts HEIC where `pi-heif` is absent; Quick Set with a Bank HEIC is unverified. Do not merge upstream/v1 or upstream/v2. The next review (2026-11-09, below) started after `e2167790e`.

On 2026-11-09, upstream's default branch was v2 at c6a86ed28352ffc62e88bb899889768003121b6b. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after e2167790e (an ancestor of the new head) on fork `main` at 82a537bc3; merge base with upstream/v2 is d13337cc3. The window has 3 commits (public release 2026.11.12). No new upstream branches.

The 2026-11-08 branch never landed: Fork Gates on `validation/upstream-review-2026-11-08` (`234dcf955`) failed in Frontend Gates, `bankQueueAlignmentProbe.mjs` at 640 px ("job in row 22 starts at 400.92; expected 380.33"), and `main` then gained eight `[skip ci]` commits (Bank rail and header, What's New ordering, the laptop gates fix). Its 28 commits were re-applied unchanged onto `main` at 82a537bc3 as `upstream-review/2026-11-09`; the commit ids in the 2026-11-08 record above and in FORK_CHANGELOG are the re-applied ones. Two What's New conflicts were resolved by keeping both sides, with `main`'s renamed `2026-11-08-zz-bank-queue-status` id. The old bundle is replaced by `c67f8a353`.

| Upstream commits | Class and evidence |
| --- | --- |
| 9a07eba2e | PORT + DIVERGENCE, as `026cc5106`. Every interpreter `start.bat` runs except the venv's python.exe goes through CALL, and each failing stop explains and waits for a key (#77, shims such as pyenv-win's `python.bat`). Divergence 8: both lanes (`supervise.py` and the `LDS_SUPERVISE=0` `:run` loop) now jump to one `:stopped` check, so a backend that ends on an error pauses in either lane; the fork's hash-gated pip install keeps its skip and gains upstream's message and pause. The lanes stay separate `goto` blocks. `backend/tests/test_start_bat.py` comes with it; its two rules (no bare interpreter, a `pause` before every non-zero `exit /b`) were checked against the merged `start.bat` by a static scan, not by pytest. What's New `2026-11-09-start-bat-python-shim` is ported. |
| 99ea52814 | REJECT. Release bump; the fork keeps its own version. |
| c6a86ed28 | SKIP-BUILD. Only `frontend/dist`; the fork rebuilds its own bundle. |

Decision: 28 re-applied commits, 1 port and the bundle, as local commits on `upstream-review/2026-11-09` (based on `main` at 82a537bc3) in a linked worktree. Tests were not authorized for this run. Passed: `ruff check .`, ESLint 0 errors and 32 existing warnings, `npm run build`, conflict-marker sweep, rejected-term sweep (no hits), `git diff --check`, the static `start.bat` scan above, and attribution and identity scans. Not run: pytest, `node --test`, `npm test`, responsive probes (including the Bank queue alignment probe that failed the 2026-11-08 Fork Gates), fixture checks, `scripts/gates.ps1`. `main` is unchanged until cloud Gates pass on this branch's exact commit. Do not merge upstream/v1 or upstream/v2. On the owner's instruction the branch was then merged with `main` and pushed to `main` as `7eb4b5920` without waiting for Gates. The next review (2026-11-11, below) started after `c6a86ed28`.

On 2026-11-11, upstream's default branch was v2 at 18e60494c8396f909fe7eed3b15a61beebfaa320. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after c6a86ed28 (an ancestor of the new head) on fork `main` at 1b3914511; merge base with upstream/v2 is d13337cc3. The window has 2 commits, both `README.md` only. No new upstream branches.

| Upstream commits | Class and evidence |
| --- | --- |
| ea1c60bc4, 18e60494c | REJECT. README sections for the paid member edition: member-only features and plugins, Patreon-linked updates, cloud training and the online prompt library (support-wording skip and Divergences 4 and 12). None of it exists in the fork. |

Decision: nothing ported; this record is the only change. The next review (2026-11-12, below) started after `18e60494c`.

On 2026-11-12, upstream's default branch was v2 at a80b1f5e6. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after 18e60494c (an ancestor of the new head) on fork `main` at 3d749f10f. The window has 5 commits. No new upstream branches.

| Upstream commits | Class and evidence |
| --- | --- |
| 51eaf64d6 | PORT, as `84d8f7148`. Werkzeug 3.1.8 to 3.1.9 (GHSA-g6x2-hccm-hh4m, Windows `safe_join` device names) and the dev baseline's setuptools 84.0.0 to 84.1.0 with its contract test. `start.bat`'s hash-gated pip installs the new Werkzeug on the next launch. |
| 1431c219c | PORT, as `80b747d6c`. vite 6.4.3 to 6.4.5 and patched transitive packages in `frontend/` and `sdk/frontend/`, lockfile-only otherwise. `npm run build` output is byte-identical to the committed `frontend/dist`. |
| 14f9285f5 | REJECT. Pillow and filelock for `store/tools`, the catalog-signing operator environment; the fork has no `store/` (Divergence 12). |
| dae183d7e, a80b1f5e6 | REJECT. README restructure and tool catalog for upstream's edition, with member sections; the fork keeps its own README. |

Decision: 2 ports. Tests were not authorized for this run. Passed: `ruff check .`, ESLint 0 errors, `npm run build` (bundle unchanged), attribution and identity scans. Not run: pytest (including the changed `test_dev_requirements_contract.py`), `node --test`, `npm test`, responsive probes, `scripts/gates.ps1`, cloud Gates. Landed on `main` without Gates, following the owner's 2026-11-09 instruction. Do not merge upstream/v1 or upstream/v2. The next review (2026-11-13, below) started after `a80b1f5e6`.

On 2026-11-13, upstream's default branch was v2 at 3a4fef77cc0bed7205d2ff2b1e9c15b714458d60. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after a80b1f5e6 (an ancestor of the new head) on fork `main` at bd0f97d1e; merge base with upstream/v2 is d13337cc3. The window has 11 commits (public release 2026.11.13: Pillow 13 and the Python 3.11 floor). No new upstream branches.

| Upstream commits | Class and evidence |
| --- | --- |
| e1d1b1d83 | PORT, as `61a9f7c19`. Pillow 12.3.0 to 13.0.0 (41 Pillow advisories) and filelock 3.32.5 to 4.2.10 in `backend/requirements.txt`; `requirements-ml.txt` brackets `pillow>=12,<14`. Both need Python 3.11. A pip dry run in the live `.venv` (Python 3.12.10) resolves with no conflict, and no installed package caps either below the new release. `start.bat`'s hash-gated pip installs them on the next launch. |
| 0dd3b9f42 | PORT, as `d2a7cebcf`. `HOST_DEPENDENCY_SUCCESSORS` in the shared plugin loader keeps packages recorded against the previous exact pins loading. The ten bundled plugins record no Pillow or filelock host pin, so this matters only to the shared contract. |
| 209199500 | PORT + DIVERGENCE, as `f1935bcd9`. Python 3.11-3.12 in `docs/guide`; README, getting started and requirements kept the fork's text with only the range changed (the fork keeps its own README). The FAQ the fork deleted stays deleted. Getting started says `start.bat` rebuilds a 3.10 `.venv`, not upstream's stop message. |
| e233863d2 | PORT + DIVERGENCE, as `71febadc5`. What's New `2026-11-12-pillow-13-python-3-11`, reworded for the fork: no stop message and no Pinokio update. |
| ff99b3b9b, 47c446ce6, 0df68d277 | REJECT, owner decision. Upstream's launcher rewrite: `python_floor.py`, `retire_venv.ps1`, the `start.bat` rebuild guards and the Pinokio env floor. Fork commit `21de40b52` instead narrows `start.bat` and `scripts/bootstrap_python.ps1` to 3.11-3.12; the existing range check rebuilds a 3.10 `.venv`. Recorded in FORK_NOTES Divergence 8. A Pinokio env on its bundled 3.10 cannot install the core. |
| 1309e1247 | REJECT. `run.py` runs pip at boot to catch pins an in-app update moved (Divergence 12: boot does not run pip, and there is no in-app update). |
| 776f79995, a5a8baa01 | SKIP-BUILD. Only `frontend/dist`; the fork rebuilds its own bundle (`27ac80ee4`). |
| 3a4fef77c | REJECT. Release bump; the fork keeps its own version. |

Decision: 4 ports, 1 fork commit and the bundle, on `upstream-review/2026-11-13` from `main` at bd0f97d1e, then merged to `main` and pushed with the seven 2026-11-12 commits on the owner's instruction. Tests were not authorized for this run. Passed: `ruff check .`, ESLint 0 errors and 3 warnings, `npm run build`, conflict-marker sweep, rejected-term sweep (no `python_floor`, `retire_venv`, `requirements_sync` or Pinokio floor references), `git diff --check`, attribution and identity scans. Not run: pytest (including the changed `test_public_plugin_foundation.py`), `node --test`, `npm test`, responsive probes, `scripts/gates.ps1`, cloud Gates. The running app still has Pillow 12.3.0 until the next `start.bat`. Do not merge upstream/v1 or upstream/v2. The next review (2026-11-16, below) started after `3a4fef77c`.

On 2026-11-16, upstream's default branch was v2 at 24f366ded773d73d44a2f30ce7e4bd9dd9096eb1. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after 3a4fef77c (an ancestor of the new head) on fork `main` at 7e7d3b35d; merge base with upstream/v2 is d13337cc3. The window has 12 commits (public release 2026.11.15: install AI Toolkit from Setup). No new upstream branches. Nothing touches studio.db or the schema.

| Upstream commits | Class and evidence |
| --- | --- |
| d10225939, b5ec2e480, 62466490f, d1bb2744c, 566e994da, eb9c511cb, ce2e0c471 | REJECT for now, owner decision (2026-11-16). One-click AI Toolkit install from Setup (`services/aitoolkit_install.py`, its test, `AiToolkitInstall.jsx`, Setup trainer row, venv fallback, space check, docs, guide anchor). The owner runs their own AI Toolkit fork, so the installer is not needed. Divergence 12 would allow it (an operator-started Setup install), so a later review may revisit it. Notes if revisited: `d10225939` conflicts in `setup_installer.py`, `InstallRunner.jsx`, `whatsNew.js` and modify/delete on `help/topics/actions.js`. The fork's setup runner lacks the plumbing it assumes (`_set_step`, `_CANCELLABLE_ACTIONS`, per-run `options` and `app`), so the port is a runner rework, not a conflict fix. Work owed: the runner plumbing, the `actions.js` topic hand-ported into `helpRegistry.js` (Divergence 10), the new `requests.get` and subprocess call sites reviewed against `fork_outbound_inventory.json`, What's New `2026-11-15-setup-install-ai-toolkit`, the settings reference, and README kept as the fork's own text. It would need local-test permission and a backend gate run. |
| 657078e0b | CARRIED. The fork already treats a failing local engine as not a regression while ComfyUI is down or ignored, in `setup_state.compare` (`35f116b70`), with `test_tracked_local_engine_is_not_a_regression_while_comfyui_is_down`. Its What's New entry describes a bug the fork does not have. |
| d9edb1cfb, e82657acc, 24f366ded | SKIP-BUILD. Only `frontend/dist`; the fork rebuilds its own bundle. |
| ce120c079 | REJECT. Release bump; the fork keeps its own version. |

Decision: no ports this run; review record only, on `main`. Checks: `git` inspection and a trial pick of `657078e0b` on a discarded task branch. No tests, lint or build were needed for a documentation-only change. Do not merge upstream/v1 or upstream/v2. The next review (2026-11-25, below) started after `24f366ded`.

On 2026-11-25, upstream's default branch was v2 at ab558113103c8dc3e6b7f1bdf7c97edbe68ee58b. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after 24f366ded (an ancestor of the new head) on fork `main` at a28dcd190; merge base with upstream/v2 is d13337cc3. The window has 55 commits (public releases 2026.11.16 and 2026.11.16.1). No new upstream branches. Nothing touches studio.db or the schema. Ports are on `upstream-review/2026-11-25` (linked worktree, based on `main` at a28dcd190), not on `main`.

| Upstream commits | Class and evidence |
| --- | --- |
| 74aa7c84a | PORT + DIVERGENCE, as `089589808`. The settings reference now says Setup installs Krea 2 Edit (the fork has `KreaInstallCard` and still fetches the LoRA from Civitai). The `LORA_TRAINING_GUIDE.md` hunk is dropped; the fork has no such file. |
| e075d40c8 | PORT + DIVERGENCE, as `2667688f7`, plus `82760edaa`. One-click Z-Image Test Studio downloads from Hugging Face (Comfy-Org, pinned revision, size and SHA256 checked), through the existing download path; no new call site. The `help/topics/settingsFields.js` keywords went into `helpRegistry.js` (Divergence 10). The fork's card title "Studio Image Models" is kept; `82760edaa` makes the 409 hint, settings reference and troubleshooting page use it. The What's New entry for carried `657078e0b` that rode in the conflict was dropped. |
| d96cc6aed | PORT + DIVERGENCE, as `3978798f3`. Ships `backend/comfy_nodes/lds_h3_attention` (Apache-2.0, LICENSE and NOTICE kept) and `lds_h3_reference` through the fork's existing `_BUNDLED_NODE_PACKS`; the fork's Video plugin already offers both actions. SageAttention is kept only when the target ComfyUI can import it. Only its own What's New entry is taken (the two others belong to the deferred `30381109f`); it sits at the top so the newest-id rule holds. |
| fdfcc9a64 | PORT, as `c3c095cdb`. The sparse graph reads the installed H3-Optimizations release and fills its new required inputs; the conftest fixture keeps tests off a live ComfyUI. |
| e9f46be24 | PORT + DIVERGENCE, as `0e69343db`. Krea 2 Edit readiness reports a ComfyUI too old for `type='krea2'`. Upstream's added "API Engines owner absent" test is dropped (it registers the `api_engines` plugin the fork does not ship, Divergences 1 and 5). |
| 54e5ddc81 | PORT + DIVERGENCE, as `4418d3b50`. The setup coverage contract counts a `_BUNDLED_NODE_PACKS` action reachable when a bundled product offers it, which the H3 packs above need. The fork's 5th-surface block (data-driven `action={...action}`) moved into the shared `productSurfaces` helper unchanged (Divergence 5). |
| ae1c322c3 | PORT, as `57399fc6c`, plus `73a29e67b`. Damaged plugin CPU packages get one verified fresh-download retry. `73a29e67b` points the test fixture at files.pythonhosted.org instead of upstream's download server. |
| a96202b45, 16fcd1d25 | PORT, as `f5ab2af47`, `c96680553`. Code-only plugin updates reuse a compatible environment; the What's New entry opens `/plugins`. |
| 2b27690c9 | PORT + DIVERGENCE, as `3ffa7d122`, plus `c10939aa7`. A node ComfyUI has but cannot describe asks for a ComfyUI restart. Import conflict resolved by keeping `quote` and the fork's `urlsplit`. The new `node_description_fails` call goes only to the configured ComfyUI while the Studio 409 is built; `c10939aa7` raises `utils/comfyui.py` from 12 to 13 calls in `fork_outbound_inventory.json`, hosts unchanged (Divergence 12, read by hand, scanner diff had no other change). |
| 4cfe20f24 | PORT, as `754edf638`. The LoRA family read from a file is a hint, never a refusal; kohya `lora_unet_` is no longer taken for SDXL. |
| ee6b27606 | PORT + DIVERGENCE, as `c5afba69a`. Id kept; the blurb names only the ported fixes (Studio restart hint, plugin repair) and opens `/studio`. The API-image and Civitai-export sentences are dropped with their commits. |
| 2655af7f2 | PORT + DIVERGENCE, as `5ac48d627`. Late ComfyUI renders settle from history; the idle worker probes every 10 s only while a known-prompt barrier exists. The fork's peer-job reaper stays in the same loop, and `_dispatch_auto_resolved_cancellation`, which upstream deleted, is kept because `routes/system.py` and `services/profile_switch_work.py` still call it (it now uses `COMFYUI_LOST_MESSAGE`). |
| 1d8833406, 8a1ab2408, 5fb4e43df, f716dad8d, 9ae8d1a80, 30381109f, 91d07bf3f, 39dda7afd, ecb19a5f4 | NEEDS DECISION. Upstream now supplies plugin pip wheels (rewriting the PyPI and PyTorch indexes), node pack archives, a managed CPython, the Krea identity LoRA and the Ollama downloads from its own server `lds.perfectgf.fr`; the fork has zero references to that host. Divergence 12 allows operator-started Setup downloads but no decision accepts upstream's server as a source. `30381109f` also pins every node pack at a verified commit and adds the Detail Daemon install, and `91d07bf3f`, `39dda7afd`, `ecb19a5f4` build on it (`91d07bf3f` needs `test_core_node_packs.py`, which `30381109f` creates). `1d8833406` also bumps the version and touches the excluded `cloud_quantize`/`vast_client` copies (Divergence 4). If accepted, review the host against `fork_outbound_inventory.json`; if refused, the node pack pinning could be re-sourced from codeload.github.com as fork work. |
| 9d07d1115, 06b8ebb57 | DEFERRED (work owed). Long Bank passes survive sleep and refused writes. The fork hardened `gpu_window.py` its own way (`write_with_retry`, a miss counter, `infer_pool` release on refusal): 3 conflicting hunks there and 10 in `image_bank_service.py` framing and caption jobs (Divergence 13 area). Needs a hand merge of concurrency code and an authorized test run. |
| 83a31a0d2 | DEFERRED (work owed). The fork already moves the Bank badges right of the selection mark. Upstream moves the mark into a bottom-row flow that conflicts with the fork's finger-sized `bank-tile__actions` strip (Mobile contract). The inset-ring fix alone may be worth taking after a rendered check. |
| c0c7c8d64, b457add7b, b53562e75, 2592ecf47, 2ae1cb5fd, 8698bdb23, a99dea409, 8f29cc5f0 | NEEDS DECISION. Side menu, 1480 px dataset workspace, 12 px text floor, numbered pages of 48, folding icon strip, and the docs, test and README screenshots that follow. The trial pick of `c0c7c8d64` conflicts in 18 files (38 hunks: `App.jsx`, `index.css`, the dataset workspace, `main.jsx`, `package.json`), which carry the fork's mobile layout and probe-measured budgets. It also adds a menu update entry (Divergence 12: no update check). The fonts part is already covered by the fork's `@fontsource` packages. Needs the owner's go and a responsive probe run. |
| 504b2a00c, 067e06c82, b0c8352af | NEEDS DECISION. A new 908-line LoRA training guide and corrections across guides. It is written for upstream's edition (rental and Civitai links, one-click AI Toolkit install, the FAQ and `docs/site` the fork deleted). Porting means a fork rewrite, statement by statement; `067e06c82`'s "Setup installs ai-toolkit in one click" is false here. |
| 9dab6bd8f | SKIP, not applicable. Adds `h3_host_node_actions` to the contract's full caps for a newer Video release; the fork's Video lists the H3 rows without that field. |
| 3c7df4844 | REJECT. Tests for `cloud_quantize` that the fork deleted (Divergences 4 and 5), against upstream's wheel index. |
| 8fae9149e | REJECT. API engine image sizing (Divergence 1); `test_nanobanana_refusal.py` is not in the fork. |
| 8dfb70bac | REJECT. Civitai post lineage in `GalleryExports` (Divergence 12); the module has no caller in the fork and `test_public_civitai_sdk.py` is deleted. |
| cd3ddd74c, 18197f738 | REJECT. Patreon member previews and README member tiers (support-wording skip, Divergence 12). |
| 80d6f04ec, 807878eb4, 47734dd58 | REJECT. Remove Background, an eleventh plugin, its signed store catalog target and What's New entry (Distribution: `fork-plugins.json` ships ten; no store). An owner decision could add it to `fork-plugins.json`. |
| 45d179a16, 959288b30 | REJECT. Release bumps; the fork keeps its own version. |
| ff58e3150, c090905ae, 48124018e, 4f72e15ca, 538c16be8, caa9733c5, 35e3d1cab, ab5581131 | SKIP-BUILD. Only `frontend/dist`; the fork rebuilds its own bundle (`e474446dd`, `907fad8b1`). |

Decision: 13 ports, 3 fork commits, the bundles `e474446dd` and `907fad8b1` (the second rebuilds the guide after `82760edaa`) and the FORK_CHANGELOG row `84c52834a`, on `upstream-review/2026-11-25`, pushed to `origin` on the owner's authorization for this run; `main` is unchanged apart from this record. Tests were not authorized for this run. Passed: `ruff check .` (only the existing F841 in `test_bank_watermark_clean_scope.py:337`), ESLint 0 errors and 3 existing warnings, `npm run build`, conflict-marker sweep, rejected-term sweep (no hit after `73a29e67b`), `git diff --check`, the outbound scanner diff (one expected change, refreshed), and attribution, secret and identity scans. Not run: pytest (including the new `test_h3_*`, `test_plugin_environment_reuse.py`, the changed `test_comfyui_auto_recovery.py` and the outbound gate), `node --test`, `npm test` (including the changed setup coverage contract and `kreaEngine.test.js`), responsive probes, `scripts/gates.ps1`, cloud Gates. On the owner's instruction the branch was then merged to `main` and pushed without waiting for Gates. A code review afterwards found one regression: the Sage import check from `3978798f3` dropped SageAttention on every target other than `127.0.0.1:8188`, so it was reverted on the owner's decision (FORK_NOTES Divergence 14). Do not merge upstream/v1 or upstream/v2. The next review (2026-11-29, below) started after `ab5581131`.

On 2026-11-29, upstream's default branch was v2 at 6fb95b61a41d9674fc6f89e07166a298ee077593. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after ab5581131 on fork `main` at 5524cce30. The window has 6 commits. Review first, port only what the owner picks (the fork is in maintenance mode against upstream).

| Upstream commits | Class and evidence |
|---|---|
| 6fb95b61a | PORT, owner's pick, as `f3966a005` on `main`. Dataset thumbnails drop the 96 MiB source byte cap; cost stays bounded by the header size check. DIVERGENCE: `SOURCE_MAX_BYTES` stays defined in `dataset_thumbs.py` because the fork-only `services/crop_preview.py` imports it and still caps its source; a straight pick deletes it and the app fails at import. |
| d376986fd | SKIP, already in the fork. Restores `_dispatch_auto_resolved_cancellation`, which the fork kept in the 2026-11-25 port of `2655af7f2`. |
| bcc98ad22, 41fa59e51, 116af5993, bfef99d3e | REJECT. README and `docs/site` pages for member plugins, Face Swap and member updates (support-wording skip, Divergence 12; `docs/site` is deleted in the fork). |

Decision: 1 port on `main`, `f3966a005`. Tests were not authorized for this run. Passed: `ruff check` and `py_compile` on `dataset_thumbs.py` and `crop_preview.py`, and a grep showing no test pins the thumbnail byte cap. Not run: pytest, `node --test`, `npm test`, `scripts/gates.ps1`, cloud Gates. No frontend change, so no bundle. Do not merge upstream/v1 or upstream/v2. A later review starts after `6fb95b61a`.

On 2026-12-02, upstream's default branch was v2 at 6a3211e745e004d5e05557927c831e22c2bc8bd5. v1 remained 3fe3d4f0e29e28de583a6e22bce886c35e5ecd3f. The review started after 6fb95b61a on fork `main` at 9cc9a4e7a. The window has 3 commits. Review first, port only what the owner picks.

| Upstream commits | Class and evidence |
|---|---|
| 4b86de4a5 | SKIP, owner's decision. `start.sh` launcher for Linux and macOS, its `.gitattributes` LF rule, a `start.sh` branch in `backend/python_floor.py` and its tests. The fork runs on Windows through `start.bat`; nothing here changes Windows behaviour. |
| 6a3211e74, a2a40a699 | REJECT. `docs/site` platform statements naming `start.sh`, and README member plugins and the 2026.11.30.3 member update (support-wording skip, Divergence 12; `docs/site` is deleted in the fork). |

Decision: no ports; record only. Do not merge upstream/v1 or upstream/v2. A later review starts after `6a3211e74`.

## Performance: bank navigation speed (added 2026-11-18)

### Problem
Navigating the bank tabs is slow and laggy. The app process itself is healthy (low CPU, plenty of RAM, empty queues). The lag comes from SQLite reads on a large database (~1.5 GB, ~448k `bank_image` rows, ~634 banks).

Measured on localhost:
- `GET /api/banks` (bank list): 40 s on the first call, then 3.5 s on every later call (920 KB payload).
- `GET /api/bank/<id>/coverage` on a 175k-image bank: 26 s.
- `GET /api/bank/<id>` on the same bank: 11-13 s, even with `?sync=0&runtime=0`.
- `GET /api/capabilities`: 4 s on the first call.
- Small banks and queue/stats polling: under 100 ms (not the cause).

Contributing factors:
- The WAL grows large after bulk caption writes (194 MB seen) and isn't checkpointed.
- SQLite cache is at the default `cache_size=-2000` (about 2 MB).
- `list_banks()` runs `bank_pass_coverage()` over every row: 8 `SUM(CASE ...)` markers plus a correlated `json_each` hidden-folder check per row.
- `list_banks()` runs a second `GROUP BY bank_id` aggregate with status/quality sums and `max(created_at)`.
- `list_banks()` makes one `_preview_ids` query per bank (N+1, about 634 queries).
- There is no composite index for status/coverage scans. Existing indexes are on `bank_id` and `status` separately, so scans read the wide rows, caption text included.
- `bank_payload()` runs about 60 full aggregates per bank on first paint.
- `coverage()` loads every caption in a bank into Python.
- The UI polls queue/activity/stats endpoints often (extra load, minor).

### Tasks

First pass on `noble/bank-navigation-speed`: card previews now use the Bank list
statement with a limit of five per bank. Pass coverage skips the hidden-folder
JSON lookup when no exclusions are set. Bank detail starts its initial statistics
request after the first image request settles. The full statistics query and
coverage advice still need profiling. The frontend build and targeted lint passed.
Runtime checks, regression tests and endpoint timings remain open.

The Bank list now requests card metadata and previews before loading totals,
pass coverage and folder status. The full response still computes exact results.
Measure the card response and the full response separately when timing is authorized.

1. [ ] Checkpoint the WAL (`PRAGMA wal_checkpoint(TRUNCATE)`) after bulk writes (caption import, scans, pipeline runs), and on startup when the WAL is large.
2. [ ] Raise the SQLite connection cache (`PRAGMA cache_size`, e.g. 64-256 MB) and consider `mmap_size` and `temp_store=MEMORY`.
3. [ ] Add a composite index on `bank_image (bank_id, status, id)`. Check whether coverage queries need another covering index, and confirm with `EXPLAIN QUERY PLAN`.
4. [x] Fetch the first five non-rejected preview IDs per bank in the list statement. Preserve inventory order and empty previews.
5. [ ] Cache or precompute bank-list counters and pass coverage, either stored per bank and updated on write or kept in memory with invalidation, so the bank list doesn't scan every row on each visit.
6. [ ] Take the per-row `json_each` hidden-folder check out of the bank-list path, or precompute it.
7. [ ] Large banks: make `bank_payload()` return a fast first paint and load heavy aggregates lazily or in a second request.
8. [ ] Large banks: make `coverage()` use stored pass coverage and page or sample captions instead of loading all of them.
9. [ ] Reduce UI polling frequency, or skip polling while the tab is hidden or idle.
10. [ ] Add a regression check: time `/api/banks` and the largest bank's payload and coverage, and record before/after numbers.

### Done when
- `GET /api/banks` returns in under 500 ms warm and under 2 s cold.
- Opening the largest bank paints in under 1 s, with coverage under 3 s.
- No change to caption content, statuses, or files on disk.
