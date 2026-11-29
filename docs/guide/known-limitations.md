# Known limitations

[← Documentation index](../README.md) · [Settings reference](settings-reference.md) · [Troubleshooting](troubleshooting.md)

These are current boundaries, not setup failures.

| Area | Current boundary | Practical path |
|---|---|---|
| **Test Studio preparation** | All seven image training families have generation workflows; each needs matching local models and native ComfyUI support | Prepare missing FLUX.1, Anima or Qwen-Image 2.1 files in Settings → Image engines → Trained image models; update ComfyUI when the node check requests it |
| **Krea 2 img2img Studio mode** | `backend/workflows/API/krea2_turbo_img2img/krea2_turbo_img2img.json` exists but is not wired to a separate Studio mode | Krea 2 Edit remains available for dataset/reference generation; Studio uses its reachable text-to-image path |
| **Canvas comparison generation** | A single launch requires checkpoints from one model family | Run separate same-family comparisons; cross-family workflows do not share one base graph |
| **Dual captions** | Local training only. While text-embedding cache is on (the Anima and Krea 2 default), the run uses the long caption alone | Turn Text Embedding Cache off to train both captions, or keep the long caption complete |
| **Concept datasets on SDXL** | Concept captions are only produced as **prose**; there is no booru-tag concept captioner, and the prose/booru selector is hidden on concept datasets. A concept dataset trained on a booru-native SDXL checkpoint therefore always trips the caption-style check | Train the concept on a prose family (Z-Image, Krea 2, FLUX.1, FLUX.2 Klein, Anima), or force the launch and accept the quality loss a booru-native base takes from prose. Character and Style datasets are unaffected — both reach booru captions normally |
| **Cloud / rented-GPU training** | Refused. A rental route returns the offline error, and saving a cloud-training token does not store it. Local checkpoint files from an older run can still be opened. Training runs on this machine or on another machine on your own network (**Settings → Devices**, through your own ai-toolkit); nothing is sent to a rented or cloud GPU | Train on this machine's GPU, or train elsewhere and import the `.safetensors` |
| **Remote access** | The app has no user accounts and ComfyUI's published port is not protected by the LDS access token | Keep loopback defaults or use tokens, firewall/VPN and an authenticated reverse proxy as described in [Security](../../SECURITY.md) |
| **Browser-local preferences** | Some convenience choices, such as the last generator, are remembered per browser | Explicitly select a configured engine after moving to a new browser/profile |
| **Mixed-version compute peers** | There is no version handshake between a Primary and its peers. A peer on older code is handled defensively (tolerant result parsing, a fallback key for vision answers) but nothing detects or reports the mismatch | Update the Primary and its peers together |
| **Embeddings caches written before 2026-08-01** | A ✨ Score or 👥 Group by person pass run on a peer before that date wrote a cache the local pass cannot read, because two arrays were dropped in transit. Those arrays were never uploaded, so the file cannot be repaired | Nothing to do — the next pass on that bank recomputes once, and every pass after it resumes normally |
| **Pass coverage for ✂ Find crops & variants** | It is bank-global, with no cheap per-image "still pending" answer, so it is never reported as done and always re-runs when selected. 🧹 Auto-reject is the same by choice (it is cheap and re-applies your current flags) | Untick either pass when you do not want it re-run |

ComfyUI-dependent paths are covered extensively against a mocked API, but not every model/custom-node combination has been exercised on live third-party installations. A failed preflight should name the missing asset; use **Settings → Local tools → Test** and attach the diagnostic report when a supported layout is not detected.

Online publishing, the former scraper and Civitai model browsing are excluded. Image Sources, Bank Civitai search and preparation downloads require an explicit action. See [Offline Workflows](../OFFLINE_WORKFLOWS.md).
