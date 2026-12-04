// Markdown ships with this product version. Lines stay editable without a Markdown loader.
export const GUIDE = {
  chapters: [],
  sections: [
    {
      chapter: "settings-reference",
      anchor: "camera-angles-local",
      markdown: [
        "## Camera angles (local)",
        "",
        "Camera angles uses Qwen-Image-2.1 and the [QMA camera LoRA](https://huggingface.co/gribbliest/qwen-image-2.1-qma-camera-angles) to move the viewpoint of a source image.",
        "",
        "Set the ComfyUI folder in Setup. Install Camera models from the Camera Angles card. A fresh install downloads up to 17.6 GB. Test Studio and Dataset Forge can reuse the encoder and official VAE.",
        "",
        "Open **Plugins → Camera angles → Settings** to pin a compatible file. Empty fields use automatic selection. Missing or known incompatible pins fall back to automatic selection.",
        "",
        "- **Diffusion Model** (`camera.unet`). Select a Qwen-Image-2.1 build. The picker's **Model** row changes this setting for all Camera runs.",
        "- **Text Encoder** (`camera.text_encoder`). Uses Qwen3-VL 8B.",
        "- **VAE** (`camera.vae`). Prefers the Qwen-Image-2.1 texture-fix VAE. The official 2.1 VAE is the fallback.",
        "- **QMA LoRA** (`camera.angles_lora`). Uses the required QMA camera LoRA.",
        "",
        "The standard sampler uses 30 steps and CFG 3. Names that indicate a distilled build use 8 steps and CFG 1.",
      ].join("\n") + "\n",
    },
    {
      chapter: "using-the-app",
      anchor: "re-shoot-an-image-with-camera-angles",
      markdown: [
        "## Re-shoot an image with Camera angles",
        "",
        "Install Camera angles and configure ComfyUI, then install its weights in Plugins → Camera angles → Settings → Preparation.",
        "Open **Camera angles** from the navigation and import or drop a PNG, JPEG or WebP image (up to 32 MB and 40 megapixels). The source appears beside the camera controls; no dataset is needed.",
        "Shoot the selected views and watch results appear below. Open a result at full size or download it. Imported images and their results remain available when you return; choose a thumbnail to revisit an earlier source. Manage or cancel unfinished views in the system queue.",
        "You can also open an original image in Gallery or a kept dataset image and choose **Camera angles**.",
        "Choose sides, heights and distances. The picker shows the view count and total sampler steps.",
        "The results are saved beside their source. Dataset views arrive as pending candidates with the angle in their caption.",
        "To work from a bank photo, first promote it into a dataset. Camera outputs cannot be used to recursively create more camera views.",
        "The Model row accepts compatible Qwen-Image-2.1 builds. It applies to all Camera runs.",
      ].join("\n") + "\n",
    },
  ],
}

const HELP_SECTIONS = {
  "action-camera-angles": [
    "using-the-app",
    "re-shoot-an-image-with-camera-angles"
  ],
  "action-dataset-camera-angles": [
    "using-the-app",
    "re-shoot-an-image-with-camera-angles"
  ],
  "action-camera-model": [
    "settings-reference",
    "camera-angles-local"
  ]
}
export function guideHelp(topic) {
  if (topic.app?.route?.startsWith('/settings/') || topic.app?.route?.startsWith('/setup')) {
    const { route, ...app } = topic.app
    topic = { ...topic, app: { ...app, route: '/plugins/camera_angles/settings',
      ...(route.startsWith('/settings/') ? { legacyRoute: route } : {}) } }
  }
  const target = HELP_SECTIONS[topic.id]
  return { ...topic, ...(target ? { guide: { chapter: target[0], anchor: target[1] } } : {}) }
}
