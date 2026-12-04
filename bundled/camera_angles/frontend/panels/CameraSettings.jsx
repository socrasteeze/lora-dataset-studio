import { Card, TextField, SettingsLink } from '@lds/plugin-sdk/ui'

export default function CameraSettings({ config, setField }) {
  const camera = config?.camera || {}
  return <Card id="camera-models" title="Camera Models">
    <div className="space-y-3 [&_input]:text-base">
      <TextField id="camera-unet" label="Diffusion Model" value={camera.unet}
        onChange={(value) => setField('camera', 'unet', value)} placeholder="Automatic" />
      <details className="rounded-lg border border-border p-3">
        <summary className="min-h-10 cursor-pointer text-sm font-medium text-content">Model Overrides</summary>
        <div className="mt-3 space-y-3">
          <TextField id="camera-text-encoder" label="Text Encoder" value={camera.text_encoder}
            onChange={(value) => setField('camera', 'text_encoder', value)} placeholder="Automatic" />
          <TextField id="camera-vae" label="VAE" value={camera.vae}
            onChange={(value) => setField('camera', 'vae', value)} placeholder="Automatic" />
          <TextField id="camera-angles-lora" label="QMA LoRA" value={camera.angles_lora}
            onChange={(value) => setField('camera', 'angles_lora', value)} placeholder="Automatic" />
        </div>
      </details>
      <SettingsLink section="local-tools" focus="comfyui-base-dir">ComfyUI Settings</SettingsLink>
    </div>
  </Card>
}
