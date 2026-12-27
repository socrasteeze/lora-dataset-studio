import { useEffect, useId, useRef, useState } from 'react';
import { apiFetch } from '../../api/fetchClient';
import { HelpBadge } from '../../help/HelpMode';
import InstallRunner from './InstallRunner';
import SettingsLink from '../common/SettingsLink';

const UPDATE_GUIDE = 'https://docs.comfy.org/installation/update_comfyui';
const PORTABLE_RELEASES = 'https://github.com/Comfy-Org/ComfyUI/releases/latest';
const MODEL_PATHS = 'https://docs.comfy.org/installation/comfyui_portable_windows#adding-extra-model-paths';
const buttonClass = 'min-h-10 rounded-md border border-border px-3 py-1.5 text-xs text-content hover:bg-surface-raised disabled:opacity-50';
const linkClass = 'break-words text-xs text-content underline';

export function safeComfyLink(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())
      || /[\u0000-\u001f\u007f]/.test(value)) return '';
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      ? url.href : '';
  } catch {
    return '';
  }
}

/** Guidance and a fresh node probe; every install/restart remains user-operated. */
export default function ComfyNodeRepair({ nodes = [], nodePacks = [], onRefresh }) {
  const [expanded, setExpanded] = useState(false);
  const [method, setMethod] = useState('portable');
  const [comfyUrl, setComfyUrl] = useState('');
  const [addressError, setAddressError] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const checkRequest = useRef(null);
  const helpId = useId();
  const names = [...new Set((Array.isArray(nodes) ? nodes : [])
    .filter((name) => typeof name === 'string' && name))];
  const namesKey = JSON.stringify(names);
  const packs = Array.isArray(nodePacks) ? nodePacks : [];
  const custom = names.map((name) => packs.find((pack) => pack.class_type === name && !pack.core))
    .filter(Boolean);
  const installGroups = custom.filter((pack, index) => !pack.install_action
    || custom.findIndex((other) => other.install_action === pack.install_action) === index);
  const hasCore = names.some((name) => !custom.some((pack) => pack.class_type === name));
  const currentResult = result?.key === namesKey ? result : null;
  const resolved = currentResult?.missing.length === 0;

  useEffect(() => () => checkRequest.current?.abort(), []);

  useEffect(() => {
    if (!expanded) return undefined;
    const controller = new AbortController();
    setComfyUrl('');
    setAddressError('');
    apiFetch('/api/settings', { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      const url = safeComfyLink(data.config?.comfyui?.api_url);
      if (url) setComfyUrl(url);
      else setAddressError('Enter an HTTP or HTTPS URL without credentials in Settings.');
    }).catch((e) => {
      if (!controller.signal.aborted) setAddressError(e.message || 'Could not read the configured ComfyUI address.');
    });
    return () => controller.abort();
  }, [expanded]);

  if (!names.length) return null;

  const recheck = async () => {
    if (checkRequest.current) return;
    const controller = new AbortController();
    checkRequest.current = controller;
    setChecking(true);
    setError('');
    setResult(null);
    try {
      const query = new URLSearchParams();
      names.forEach((name) => query.append('nodes', name));
      const data = await apiFetch(`/api/comfy/node-check?${query}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (data.nodes_checked !== true || !Array.isArray(data.missing_nodes)) {
        throw new Error('ComfyUI could not verify these nodes. Start it and check again.');
      }
      setResult({ key: namesKey, missing: data.missing_nodes });
      if (!data.missing_nodes.length) await onRefresh?.();
    } catch (e) {
      if (!controller.signal.aborted) setError(e.message || 'Could not check ComfyUI. Start it and try again.');
    } finally {
      if (!controller.signal.aborted) setChecking(false);
      if (checkRequest.current === controller) checkRequest.current = null;
    }
  };

  return (
    <section aria-label="ComfyUI Node Repair"
      className="min-w-0 space-y-3 rounded-lg border border-amber-400/40 bg-amber-400/5 p-3 text-xs text-content-muted">
      <div className="space-y-1">
        <p className="font-semibold text-content">
          {resolved ? 'ComfyUI Nodes Ready' : 'Missing ComfyUI Nodes'}
          <HelpBadge topic="studio_models" />
        </p>
        <ul className="space-y-1">
          {names.map((name) => <li key={name}><code className="break-all text-content">{name}</code></li>)}
        </ul>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} aria-expanded={expanded} aria-controls={helpId}
          onClick={() => setExpanded((value) => !value)}>Repair ComfyUI Nodes</button>
        <button type="button" className={buttonClass} disabled={checking} onClick={recheck}>
          {checking ? 'Checking ComfyUI' : 'Check Nodes'}
        </button>
      </div>
      <div aria-live="polite" className="space-y-1">
        {resolved && <p>Return to test setup.</p>}
        {currentResult?.missing.length > 0 && (
          <p className="break-words">Still missing: <span className="break-all">{currentResult.missing.join(', ')}</span>.
            Restart ComfyUI after installation and check again.</p>
        )}
      </div>
      {error && <p role="alert" className="break-words text-red-400">{error}</p>}
      {expanded && (
        <div id={helpId} className="min-w-0 space-y-3 border-t border-border pt-3">
          {comfyUrl && <a href={comfyUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>Open ComfyUI</a>}
          {addressError && <p role="alert" className="break-words text-red-400">
            {addressError}{' '}
            <SettingsLink section="local-tools" focus="comfyui-api-url" tone="warning">Check ComfyUI Address</SettingsLink>
          </p>}
          <p>Let running and queued jobs finish before closing ComfyUI.</p>
          {installGroups.map((pack) => (
            <div key={pack.class_type} className="space-y-1">
              <p><code className="break-all">{pack.class_type}</code> needs <b>{pack.pack}</b>.</p>
              {pack.install_action === 'moss_nodes' ? (
                <>
                  <InstallRunner action="moss_nodes" buttonLabel="Install MOSS-Image Loaders" onDone={onRefresh} />
                  <p>Restart ComfyUI after jobs finish.
                    {' MOSS requires ComfyUI with Qwen3.5 support.'}</p>
                </>
              ) : safeComfyLink(pack.url) ? (
                <>
                  <p>In ComfyUI-Manager, search for “{pack.search || pack.pack}” and install that package.
                    Restart ComfyUI when installation finishes.</p>
                  <a href={safeComfyLink(pack.url)} target="_blank" rel="noopener noreferrer" className={linkClass}>
                    {pack.pack} installation instructions
                  </a>
                </>
              ) : <p>Install the package from {pack.setup || 'Setup'}, then restart ComfyUI.</p>}
            </div>
          ))}
          {hasCore && (
            <>
              <p>Update ComfyUI for built-in nodes. For custom nodes, check the startup log.</p>
              <label className="block space-y-1">
                <span className="text-content">Installation Method</span>
                <select value={method} onChange={(e) => setMethod(e.target.value)}
                  className="text-base/[inherit] min-h-10 w-full min-w-0 rounded-md border border-border bg-surface px-2 text-content">
                  <option value="portable">Portable Windows</option>
                  <option value="desktop">Desktop</option>
                  <option value="manual">Manual or server</option>
                </select>
              </label>
              <p>Back up local edits and commits before updating.</p>
              {method === 'portable' && (
                <ol className="list-decimal space-y-1 pl-5">
                  <li>Close ComfyUI after its jobs finish.</li>
                  <li>Open the <code>update</code> folder beside your portable launcher.</li>
                  <li>Run <code className="break-all">update_comfyui.bat</code> for the development version.</li>
                  <li>After a successful update, restart ComfyUI and check the nodes.</li>
                </ol>
              )}
              {method === 'desktop' && (
                <p>Use <b>Manage → Update</b> or <b>Help → Check for Updates</b>. If Stable lacks nodes, try <b>Latest on GitHub</b>.</p>
              )}
              {method === 'manual' && (
                <div className="space-y-2">
                  <p>After jobs finish, stop ComfyUI. Activate its Python environment in the install folder.</p>
                  <pre className="whitespace-pre-wrap break-all rounded bg-surface p-2 text-content">git status --short</pre>
                  <p>Use a clean checkout with no local commits. Run commands separately and stop on error.</p>
                  <pre className="whitespace-pre-wrap break-all rounded bg-surface p-2 text-content">{'git pull --ff-only\npython -m pip install -r requirements.txt'}</pre>
                  <p>Restart ComfyUI and check the nodes. Ask the owner to update managed servers.</p>
                </div>
              )}
              <div className="flex flex-col items-start gap-2">
                <a href={UPDATE_GUIDE} target="_blank" rel="noopener noreferrer" className={linkClass}>ComfyUI Update Guide</a>
                <a href={PORTABLE_RELEASES} target="_blank" rel="noopener noreferrer" className={linkClass}>Download Portable Release</a>
                <a href={MODEL_PATHS} target="_blank" rel="noopener noreferrer" className={linkClass}>Share Models</a>
              </div>
              <p>For a separate installation, select its folder and API address in LDS Settings before checking again.</p>
              <SettingsLink section="local-tools" focus="comfyui-base-dir">Select ComfyUI Folder</SettingsLink>
            </>
          )}
        </div>
      )}
    </section>
  );
}
