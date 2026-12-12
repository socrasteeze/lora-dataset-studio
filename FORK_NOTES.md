# FORK_NOTES

Current rules for this fork of perfectgf/lora-dataset-studio.
`upstream` is a read-only remote for an occasional cherry-pick.
There is no sync loop. The wave log that used to live here is
`docs/history/FORK_CHANGELOG.md`, unchanged.

Agents run tests only on an explicit operator request, in cloud unless a local
run is also authorized. Implementation and delivery requests do not authorize
tests. Use `[skip ci]` on delivery pushes without test permission and record
the unrun or incomplete checks. Keep the CI definitions intact.

The full qualification gate, when requested, is `scripts/gates.ps1 -Phase Gates`.
It runs the complete host/tooling suite once, with eight workers and file-local
scheduling. Quick retains its own focused preflight. Pull requests and scrubbed
`validation/**` pushes use Fork Gates; ordinary PR CI does not duplicate the
Windows backend run. Fresh per-test state and isolated plugin processes stay
mandatory. Numerical libraries use one thread per pytest worker.
Only immutable fixture inputs may be reused: release tests copy committed
repositories and FP8 tests write cached model bytes into fresh files. Keep real
Git, HTTP and CPU conversion behavior, test assertions and parameter sets.

## Distribution

`fork-plugins.json` owns which plugins ship.
The ten that ship are Camera Angles, Canvas, DLSS 5, Image Upscale, Live,
Model Tools, Qwen Dataset, Resource Monitor, SeedVR2 and Video.
Packaged images, compose files, and their launchers are not part of this fork.
Install on the machine that runs the app. Remote ComfyUI on a private address stays.
Runtime APIs must use localhost, private LAN addresses or the operator's tailnet.
External plugin archives are refused. Plugins does not install a ZIP, offer a
catalog, or load external plugins. The optional local Remove Background
1.1.0 backend in the bundled tree is the sole additional discovery exception.
It supplies reference previews. The fork does not distribute the plugin.
Hugging Face publishing, the Civitai publisher and the web scraper are excluded.
Saved link tables and stored download credentials stay. They do not turn those
features back on.
API image engines and rented-GPU training stay excluded. Saving a cloud-training
token is refused before any account check, and the token is not stored.
Plugins that ship with the app are installed with it.
`pi-heif` is a pinned core requirement that upstream chose and the operator approved.
It decodes HEIC/HEIF only where images enter, in the app interpreter. The
`heif_decoder` Setup action and probe and the upload queue's content check in
`importFilePolicy.js` are this fork's: keep them on a later Setup or import pick.
There is no plugin catalog and no in-app update check.
`npm run build` writes the curated fork marker in
`frontend/dist/plugin-build.json`. The backend reads that marker
unless a test sets a distribution override.

## Divergence 1: local-only generation

Generation stays on local engines. ComfyUI Klein is the default.
A second local engine is allowed. A cloud API engine is not.
`API_ENGINES` stays an empty list. Never add an id to it.
`DEFAULT_ENGINE` stays `klein`. Engine rates stay 0, so the app
cannot quote a price.
Reference editing and other local ComfyUI features stay.
Do not restore Nano Banana, ChatGPT, Gemini, OpenAI, or OpenRouter
setup, keys, or help topics.

## Divergence 2: Klein model-file pins

Retired. Upstream took the pin feature. Do not keep a second copy
of `KLEIN_OVERRIDE_KEYS`, `_PINNED_SUBDIR`, or the Klein model card.
A duplicate definition can ship the old function with no test failure.

## Divergence 3: emoji

Retired. Keep upstream's emoji, including emoji used as buttons.
Do not strip pictographs on a cherry-pick.

## Divergence 4: local-only training

Settings, Training, and Runs do not offer a GPU rental.
Do not restore Vast keys, cloud-training cards, rental banners, or
a Train-in-cloud button.
Concept face masking stays. It is local training, not a rental feature.
The CPU fp8 quantize tool stays in the local Training panel.
Do not restore dense rental recipes, pod delivery, or Hub storage controls.
A new Continue host must stay behind `caps.cloud_training`.
Do not open a rental lane from a `configured` flag alone.
Rental routes refuse before a provider call. Local run history, checkpoints
and the gallery still read local files in `cloud_training.py`. That module
does not call Hugging Face or a rental host.

ATK Recipe preserves per-dataset optimizer limits, literal layer exclusions,
caption dropout, RAM latent caching and preview controls through presets and
launch snapshots. Keep conditioning triggers separate from safe file identifiers.
The fixed full-transformer recipe and always-on Style contract stay intact.

## Divergence 5: tests

These tests are the fork's. Upstream parity is not a goal.
Do not revert a fork patch on a test file to make it match upstream.
The patches are what keep the suite green on this tree.

## Divergence 6: remote ComfyUI backends

`worker_url` is live. Settings, Devices, Remote ComfyUI backends use
`backend/app/services/backend_worker.py` and `routes/cluster.py`.
`api:<hex>` worker ids are this fork's namespace.
Do not remove `worker_url` or `worker_id` as unused parameters.
If upstream adds callers, keep this fork's namespace and the rule
that a backend may fill any role.

## Divergence 7: fixes carried ahead

Two leftovers remain.

`_CLAIM_MAX_AGE_S` stays out. The upstream clause is unreachable
beside the existing slack check. If upstream makes that clause
reachable, take upstream's version.

`_PROBE_WORKERS` is 17, one worker per probe group. Upstream's bound
of 4 is not used. If upstream raises that bound, or gives a reason
that this grouping does not already answer, take upstream's number.

## Divergence 8: start.bat has two lanes

The default lane is `backend/supervise.py`. A native crash relaunches
the interpreter and stops after five rapid deaths. `LDS_SUPERVISE=0`
opts out.
The opt-out lane is `LDS_SUPERVISOR=1` and the `:run` loop. Update and
restart exits 3 and relaunches in the same console.
`updater.py` checks `LDS_RESTART_MODE` before `LDS_SUPERVISOR`, so the
two relaunchers do not race.
Do not set `LDS_OPEN_BROWSER=1`. That force-flag overrides the Settings
switch for the common double-click launch.
Keep the lanes as separate `goto` blocks. A label inside a parenthesised
block is invalid batch.
The Python floor is 3.11 (Pillow 13, filelock 4.2). `start.bat` and
`scripts/bootstrap_python.ps1` enforce it with their own range checks.
Upstream's `python_floor.py`, `retire_venv.ps1`, `requirements_sync.py` and
Pinokio env floor are not taken (operator decision, 2026-11-13). Boot-time pip
stays out under Divergence 12. A Pinokio env on its bundled 3.10 cannot install
the core.

## Divergence 9: lint

Use `frontend/eslint.config.mjs`. Do not leave a second ESLint config
beside it. Flat config prefers `.js`, so an old file would win silently.
`no-unused-vars` is warn until the orphan backlog is cleared.
`no-undef` and `react/jsx-no-undef` stay at error.
`ruff.toml` is the backend lint, and CI runs `ruff check .` on every push.

## Divergence 10: one help registry

Help topics live in `frontend/src/help/helpRegistry.js`.
Do not restore upstream's `help/topics/` split as the registry.
Hand-port a new upstream topic into the one file.
A topic count does not prove the wording was kept. Diff the ids.

## Divergence 11: no nightly branch

This fork has no `nightly` branch. When full qualification is requested, use
`scripts/gates.ps1 -Phase Gates`; do not substitute a reduced backend suite.
An operator request to deliver without tests takes precedence. Use `[skip ci]`
and report that full qualification was not completed.

## Divergence 12: offline runtime

The app does not call online product APIs or publish the operator's data.
Localhost and operator-configured private-network tools and peers stay supported.
Downloads the operator starts in Setup are allowed. Runtime inference and
training use files already prepared locally; inference workers reject public
network connections. See `docs/OFFLINE_WORKFLOWS.md`.

What stays off:

- In-app online update checks and apply operations are unavailable. Maintain
  the checkout or replace the local release outside the app, then restart.
- Civitai browsing, Hugging Face publishing and the former general online
  media imports are unavailable, even with a saved key. The scrape blueprint
  is not registered. Image Sources is the operator-authorized exception below.
- External plugin ZIPs and any plugin outside the ten bundled ids are refused.
- There is no plugin catalog and no usage-statistics collector. Installed
  plugins are listed by `GET /api/plugins/`, which also reports `can_manage`.
- The "upstream is N commits ahead" check is deleted.
- Fonts load from the bundled `@fontsource` packages.
- `run.py` starts Flask with `load_dotenv=False`. Credentials come from the
  explicit env file. Boot does not resume a rental, check for updates, or run pip.

`backend/tests/test_fork_outbound_gate.py` fails when the outbound
inventory changes, when the test app connects out during page-load
routes, when an automatic update check returns, or when shipped code
runs `git push`.
Refresh `fork_outbound_inventory.json` only after reading every new call
site. Remove any call that runs on its own.
`test_the_upstream_comparison_is_gone` stays. It guards this rule.

The gate does not see subprocesses or production-only boot threads.
The inventory is the cover there.
Offline update-route tests must verify that no git fetch or release API runs.

`create_app` does not resume rented-GPU work.
`run.py` calls `incompatible_pillow_plugins()` and prints a repair command.
It does not run pip.
`test_startup_neither_resumes_rentals_nor_runs_pip` fails if boot does either.

Still allowed: local file import/export, local generation and training,
operator-started model/node-pack downloads and Setup installs, and the private
network peers the operator entered. Stored credentials and historical link
tables remain; they do not enable online runtime features.

## Image Sources exception

The operator authorized acquisition for the GDLOPS provider range. Boorus,
Rule34 and Pawchive are examples, not a provider allowlist.
The core `image_sources` blueprint owns this workflow. The old `scrape` plugin
and its routes remain excluded. `offline_only()` remains true for every other
existing caller. Image Sources does not restore publishing or online generation.

Only explicit Scan, Scan More, Rescan, Load Previews, Load Preview, Download and Resume actions
can start source requests. Civitai image scans cache available CDN thumbnails on
the host during the explicit scan. Load Preview fills one missing Civitai
thumbnail from its original CDN URL. Civitai image jobs automatically import verified originals
into a Bank or Dataset. Import consumes verified local bytes. Boot marks queued
or running source jobs interrupted without starting them. Status, cached preview
and selection routes contact no provider. Source credentials are write-only.

The child ignores ambient configuration and receives a scoped public HTTP(S)
proxy. Connections resolve and pin public addresses, including redirects.
Resolution tries named gallery-dl, named yt-dlp, generic gallery-dl, then generic
yt-dlp. Only an unsupported URL advances the chain. Source-native downloaders
retain authentication and stream behavior. Local FFmpeg merges media when
required; arbitrary client options and postprocessor definitions are unavailable.
`requirements-image-sources.txt` pins the optional engines. Setup verifies their
actual imports after installation. The worker has no GPU dependency.

GDLOPS custom extractor code has no distribution license. It is not copied here.
An explicit host-folder setting loads operator-owned modules before built-ins.
These modules execute as trusted local code and are not an isolation boundary.

Manual jobs retain canonical provenance and separate download/import state.
Exact bytes share a content identity; near-duplicate decisions stay in Bank.
ZIP extraction has entry, expanded-size, path and image limits. Unsupported
archives remain downloadable; extraction limits and errors stay visible.
Animated images and other media can be downloaded but do not enter static image
intake. Thread boards use the normal extractor catalog. Scheduled subscriptions
and automatic remote resumes remain outside this wave. See the Guide.

## Mobile workflow contract

Dataset folder imports use the shared in-app host-drive browser on every client.
Do not restore a native-dialog-first import path.
Phone uploads use a persistent per-file browser queue and transactional server receipts.
Caption draft recovery is shared by Bank and Dataset.
Import-first guidance covers all dataset kinds without requiring a character reference.
See AGENTS.md and the mobile workflow section of `docs/guide/using-the-app.md`.

Dataset requests use the live local-engine registry and still reject legacy
and registered API engines before dispatch. Keep plugin enablement and
preparation checks in that path. H3 weight discovery must retain explicit
relative-path matching while searching basename requests through model subfolders.

## Divergence 13: bounded image-pass resources

`backend/infer/pass_resources.py` owns native CPU thread budgets for inference
workers. `infer_env.worker_env` applies them before numerical libraries load;
stricter inherited limits remain in force. Face/angle sessions keep detection,
recognition and 3D pose heads, bound ONNX pools and disable idle spinning. Face
masking keeps detection only. Preserve pose estimation and source-byte guards.

Score uses small CUDA batches chosen from free memory after model loading,
halves them on OOM and isolates other batch failures per image. CPU inference
stays single-image. Stop finishes and saves the current batch. Keep models,
precision, thresholds, per-image errors and cache provenance unchanged.
At batch size one, a failed optional head, including OOM, keeps the CLIP
embedding and other completed scores. A CLIP failure still fails that image.

Score, face and semantic caches rate-limit full periodic rewrites using the
shared interval; Stop and normal completion always flush. A forced process kill
can require recomputation since the last successful checkpoint. No speedup is
qualified until the operator requests measurement.

## Divergence 14: SageAttention follows KJNodes' class

`sage_available` in `lds_sdk/h3_render.py` and `services/video_test_studio.py`
keeps the Sage patch whenever the target ComfyUI registers
`PathchSageAttentionKJ`. Upstream's `d96cc6aed` also required proof that the
target's Python imports `sageattention`: LDS's own block-attention switch node,
or the managed portable on exactly `127.0.0.1:8188`. Any other target, such as
a tailnet or LAN address, answered no, so Sage was dropped from every H3 render
on installs where it works. Operator decision, 2026-11-25. Keep
`sageattention_importable` and its SDK export; do not call it from
`sage_available` on a later pick.

Dataset Framing uses the shared bounded vision pool after warming its provider
once. Keep ORM work on the owning thread, recheck scope and source bytes before
saving, and join submitted requests before releasing the model. The shared
vision image gate copies pixels after resizing; preserve the exact JPEG pixels,
orientation handling and metadata removal. Request overlap does not override
Ollama's architecture-specific model-slot limits.
