import { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { postJson } from '../../api/fetchClient'
import { useToast } from '../common/Toast'
import { copyText } from '../../utils/copyText'
import { INPUT_CLASS, Card } from './primitives'
import ResetToDefault from './ResetToDefault'
import { waitForRelaunchedServer } from '../../utils/serverRestart'

/* managed-access:start -- kept dependency-free so its real production logic can
   be exercised by the Node test suite without needing to transpile this JSX file. */
const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '::1']

export function managedBrowserAccess(origin) {
  if (typeof origin !== 'string' || !origin.trim() || origin === 'null') return null
  try {
    const parsed = new URL(origin)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '')
    // WHATWG URL canonicalises IPv4-mapped IPv6 literals such as
    // ::ffff:127.42.1.2 to ::ffff:7f2a:102. In that form, 127/8 is the
    // 7f00-7fff range in the penultimate hextet.
    const mappedIpv4Loopback = /^::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(hostname)
    const loopback = hostname === 'localhost'
      || hostname.endsWith('.localhost')
      || hostname === '::1'
      || mappedIpv4Loopback
      || /^127(?:\.\d{1,3}){3}$/.test(hostname)
      || hostname === '0.0.0.0'
      || hostname === '::'
    return {
      origin: parsed.origin,
      hostname,
      port: Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80)),
      lan: !loopback,
    }
  } catch {
    return null
  }
}

export function resolveServerAccess({ bindManaged, browserOrigin, configHost, configPort, runtimeLanIp }) {
  if (bindManaged) {
    const managed = managedBrowserAccess(browserOrigin)
    return {
      origin: managed?.origin || null,
      host: managed?.hostname || null,
      port: managed?.port ?? null,
      lan: managed?.lan === true,
      lanIp: null,
    }
  }
  return {
    origin: null,
    host: configHost,
    port: configPort,
    lan: !LOOPBACK_HOSTS.includes(configHost),
    lanIp: runtimeLanIp || null,
  }
}

export function shouldShowRemoteControls(bindManaged, lan, localTokenRequired = false) {
  return bindManaged || lan || localTokenRequired
}
/* managed-access:end */

/* Server bind (host/port/LAN access). host/port live in config.server and are only
   read by run.py at PROCESS START — Flask can't rebind mid-request — so this card
   contrasts the SAVED config against `runtime` (what's actually bound right now,
   stamped by run.py) and offers a one-click save-then-restart, mirroring
   UpdatesCard's "poll /api/health, then hard-reload" pattern. */
export default function ServerSection({ config, savedConfig, setField, runtime, handleSave, configDefaults }) {
  const toast = useToast()
  const [restarting, setRestarting] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copiedUrl, setCopiedUrl] = useState(null)   // which reach-URL was just copied (by key)
  const bindManaged = runtime.bind_managed === true
  const profilePort = runtime.profile?.port || null
  const access = resolveServerAccess({
    bindManaged,
    browserOrigin: typeof window === 'undefined' ? null : window.location?.origin,
    configHost: config.server.host,
    configPort: profilePort || config.server.port,
    runtimeLanIp: runtime.lan_ip,
  })
  const lan = access.lan
  // LDS_REQUIRE_LOCAL_TOKEN=1: the gate is on for every client, this computer
  // included, whatever server.require_token says.
  const localTokenRequired = runtime.local_token_required === true
  const showRemoteControls = shouldShowRemoteControls(bindManaged, lan, localTokenRequired)
  const requireToken = !!config.server.require_token
  const autoOpenBrowser = !!config.server.auto_open_browser
  const publicBind = runtime.public === true
  const tokenLocked = publicBind || localTokenRequired
  const tokenGate = requireToken || tokenLocked
  // Under that lock the server names the token it accepts, because the one in
  // the form can differ: LDS_ACCESS_TOKEN wins over the saved value (the token is
  // then pinned, and generating another would do nothing), and a generated token
  // stays a draft until Save. The link always carries the accepted one.
  const draftToken = config.server.access_token || ''
  const savedToken = savedConfig?.server?.access_token || ''
  const acceptedToken = runtime.access_token || ''
  const tokenPinned = localTokenRequired && acceptedToken !== savedToken
  const fieldToken = localTokenRequired && draftToken === savedToken ? acceptedToken : draftToken
  // Real LAN IPv4 of this machine (backend socket probe), so the remote-access
  // URL is copyable as-is instead of a <this-computer> placeholder. null when the
  // backend couldn't determine it (offline / loopback-only) -> keep the placeholder.
  const lanIp = access.lanIp
  const tsIp = runtime.tailscale_ip || null
  const knownRuntime = bindManaged ? !!access.origin : runtime.host != null && runtime.port != null
  const dirty = !bindManaged && knownRuntime
    && (runtime.host !== config.server.host || runtime.port !== (profilePort || config.server.port))

  // The exact URL(s) a phone should open. Token is appended ONLY when the token
  // gate is on (a tokenless URL would 403); when it's on but no token exists yet,
  // reachUrls stays empty and the card asks the user to generate one first.
  const port = access.port
  const token = localTokenRequired ? acceptedToken : (tokenGate ? draftToken : '')
  const tokenReady = !tokenGate || !!token
  const tokenQS = token ? `?token=${encodeURIComponent(token)}` : ''
  const reachUrls = tokenReady ? (bindManaged ? [
    lan && access.origin && {
      key: 'current',
      label: 'Browser Address',
      url: `${access.origin}/${tokenQS}`,
    },
  ] : [
    lanIp && { key: 'lan', label: 'Same Wi-Fi / LAN', url: `http://${lanIp}:${port}/${tokenQS}` },
    tsIp && { key: 'ts', label: 'From anywhere · Tailscale', url: `http://${tsIp}:${port}/${tokenQS}` },
  ]).filter(Boolean) : []
  const qrUrl = reachUrls[0]?.url || null

  const waitForHealthAndReload = async () => {
    if (await waitForRelaunchedServer({ timeoutMs: 2 * 60 * 1000 })) { window.location.reload(); return }
    setRestarting(false)   // gave up after ~2 min
  }

  const restart = async () => {
    if (bindManaged) return
    setRestarting(true)
    // Save first: "Restart to apply" must apply what's on screen, not whatever
    // was last persisted — otherwise a restart right after editing the port
    // would silently come back on the OLD port with no visible change.
    if (!(await handleSave())) { setRestarting(false); return }
    try {
      await postJson('/api/settings/restart', {})
      waitForHealthAndReload()
    } catch (e) {
      toast.error(e.message || 'Restart failed')
      setRestarting(false)
    }
  }

  const regenerateToken = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(24))
    const token = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, '')
    setField('server', 'access_token', token)
  }

  const copyToken = async () => {
    const res = await copyText(fieldToken)
    if (res.ok) { setCopied(true); setTimeout(() => setCopied(false), 1500) }
    else toast.info('Copy is unavailable here. Select the token and copy it manually.')
  }

  const copyUrl = async (key, url) => {
    const res = await copyText(url)
    if (res.ok) { setCopiedUrl(key); setTimeout(() => setCopiedUrl(null), 1500) }
    else toast.info('Copy is unavailable here. Select the address and copy it manually.')
  }

  return (
    <Card title="Server"
      help={bindManaged
        ? 'Restart the service after changing the launcher mapping.'
        : 'Restart to apply port or LAN changes.'}>
      {bindManaged && (
        <div id="server-bind-managed-note" role="note"
          className="rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-2.5 text-sm text-content">
          <p className="font-medium">Host and port are managed by the launcher.</p>
          <p className="mt-1 text-xs text-content-muted">
            Set <code className="text-content">LDS_HOST_PORT</code> in the host checkout&apos;s{' '}
            <code className="text-content">.env</code> (for example <code className="text-content">5050</code>),
            then recreate Studio with the original Compose files.
          </p>
          <code className="mt-2 block overflow-x-auto whitespace-nowrap rounded bg-app/70 px-2 py-1.5 text-xs text-content">
            up -d --force-recreate studio
          </code>
        </div>
      )}
      <div>
        <label htmlFor="server-port" className="block text-sm font-medium text-content">Port</label>
        <input id="server-port" type="number" min={1} max={65535}
          value={port ?? ''}
          disabled={bindManaged}
          readOnly={!!profilePort}
          aria-describedby={bindManaged ? 'server-bind-managed-note' : undefined}
          onChange={(e) => setField('server', 'port', Math.max(1, Math.min(65535, Number(e.target.value) || 1)))}
          className={`${INPUT_CLASS} max-w-[8rem] disabled:cursor-not-allowed disabled:opacity-60`} />
        {/* The shipped port is 5050 and nothing on this screen said so — a user
            who typed 8080 to test something had no way back to the value
            start.bat binds by default. */}
        {profilePort && <p className="mt-1 text-xs text-content-muted">Every profile uses this port.</p>}
        {!bindManaged && !profilePort && (
          <ResetToDefault label="Port" section="server" field="port"
            config={config} configDefaults={configDefaults} setField={setField} />
        )}
      </div>

      <div className="lds-section flex items-start justify-between gap-4 py-2.5">
        <div>
          <p className="text-sm font-medium text-content">
            {bindManaged ? 'Network Address' : 'LAN Access'}
          </p>
          <p className="mt-0.5 text-xs text-content-muted">
            {bindManaged
              ? (lan
                ? 'Network rules control access.'
                : 'Use the LAN address to get a shareable link and QR code.')
              : `LAN access lets other devices open the app via the ${localTokenRequired ? 'token link' : 'plain URL'}.`}
          </p>
        </div>
        <button id="server-lan" type="button" role="switch" aria-checked={lan}
          data-focus-gate="server-require-token server-token"
          disabled={bindManaged}
          aria-describedby={bindManaged ? 'server-bind-managed-note' : undefined}
          onClick={() => setField('server', 'host', lan ? '127.0.0.1' : '0.0.0.0')}
          aria-label={bindManaged ? 'Network Address' : 'LAN Access'}
          className={`relative h-6 w-11 shrink-0 scroll-mt-24 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${lan ? 'bg-emerald-500' : 'bg-surface border border-border-strong'}`}>
          <span aria-hidden
            className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${lan ? 'translate-x-5' : 'translate-x-0'}`} />
        </button>
      </div>

      <div className="lds-section flex items-start justify-between gap-4 py-2.5">
        <div>
          <p className="text-sm font-medium text-content">Browser at Startup</p>
        </div>
        <button id="server-auto-open-browser" type="button" role="switch" aria-checked={autoOpenBrowser}
          onClick={() => setField('server', 'auto_open_browser', !autoOpenBrowser)}
          aria-label="Browser at Startup"
          className={`relative h-6 w-11 shrink-0 scroll-mt-24 rounded-full transition-colors ${autoOpenBrowser ? 'bg-emerald-500' : 'bg-surface border border-border-strong'}`}>
          <span aria-hidden
            className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${autoOpenBrowser ? 'translate-x-5' : 'translate-x-0'}`} />
        </button>
      </div>

      {showRemoteControls && (
        <>
          {/* Trusted-LAN default: no token to type on a phone. The token is an
              opt-in extra layer, off by default (see backend server.require_token). */}
          <div className="lds-section flex items-start justify-between gap-4 py-2.5">
            <div>
              <p className="text-sm font-medium text-content">Require Access Token</p>
              <p className="mt-0.5 text-xs text-content-muted">
                {localTokenRequired
                  ? 'Every browser needs the token once, including local browsers.'
                  : bindManaged
                    ? (requireToken
                      ? 'Each browser needs the token once.'
                      : 'Anyone who can reach this service can open it without a password.')
                    : (requireToken
                      ? 'Remote browsers need the token once.'
                      : 'Anyone on your LAN can open the app without a password.')}
              </p>
              {tokenLocked && (
                <p className="text-content-subtle text-sm mt-1">
                  {localTokenRequired ? (
                    <><code>LDS_REQUIRE_LOCAL_TOKEN=1</code> requires a token here too.</>
                  ) : (
                    <>Public access (<code>LDS_PUBLIC=1</code>) requires a token.</>
                  )}
                </p>
              )}
            </div>
            <button id="server-require-token" type="button" role="switch" aria-checked={requireToken || localTokenRequired}
              data-focus-gate="server-token"
              disabled={tokenLocked}
              onClick={() => { if (!tokenLocked) setField('server', 'require_token', !requireToken) }}
              aria-label="Require Access Token"
              className={`relative h-6 w-11 shrink-0 scroll-mt-24 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${requireToken || localTokenRequired ? 'bg-emerald-500' : 'bg-surface border border-border-strong'}`}>
              <span aria-hidden
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${requireToken || localTokenRequired ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>

          {tokenGate && (
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="server-token" className="block text-sm font-medium text-content">Access Token</label>
                {!tokenPinned && (
                  <button type="button" onClick={regenerateToken}
                    className="text-xs font-medium text-sky-300 underline hover:text-sky-200">
                    Generate Token
                  </button>
                )}
              </div>
              <p className="mb-1 text-xs text-content-muted">
                {localTokenRequired ? (
                  <>
                    {tokenPinned
                      ? <>Change <code>LDS_ACCESS_TOKEN</code> on the server and restart LDS.</>
                      : 'After saving, other sessions need the new link.'}
                  </>
                ) : (
                  <>
                    Local requests do not need a token.
                  </>
                )}
              </p>
              <div className="flex gap-2">
                <input id="server-token" type="text" readOnly
                  value={fieldToken || 'Generated on restart'}
                  className={`${INPUT_CLASS} font-mono`} />
                {fieldToken && (
                  <button type="button" onClick={copyToken}
                    className="shrink-0 rounded-md border border-border-strong px-3 py-1.5 text-xs font-medium text-content hover:bg-surface-raised">
                    {copied ? 'Copied ✓' : 'Copy'}
                  </button>
                )}
              </div>
            </div>
          )}

          {lan && (
            /* Open it on your phone: scannable QR + copyable URLs, detected from
               the machine's real addresses — no more guessing which IP/port. */
            <div className="rounded-lg border border-border bg-surface-raised px-3 py-3">
              <p className="text-sm font-medium text-content">Mobile Access</p>
              {reachUrls.length > 0 ? (
                <div className="mt-2 flex items-start gap-4">
                  {qrUrl && (
                    <div className="shrink-0 rounded-md bg-white p-2" title={qrUrl}>
                      <QRCodeSVG value={qrUrl} size={128} level="M" marginSize={2} />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-xs text-content-muted">
                      {bindManaged
                        ? 'Use this address on a device that can reach the host.'
                        : 'LAN requires the same Wi-Fi. Tailscale works remotely.'}
                    </p>
                    {reachUrls.map((u) => (
                      <div key={u.key} className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-2xs uppercase tracking-wide text-content-subtle">{u.label}</p>
                          <code className="block truncate text-xs text-content">{u.url}</code>
                        </div>
                        <button type="button" onClick={() => copyUrl(u.key, u.url)}
                          className="shrink-0 rounded-md border border-border-strong px-2 py-0.5 text-xs font-medium text-content hover:bg-surface-raised">
                          {copiedUrl === u.key ? 'Copied ✓' : 'Copy'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : tokenGate && !token ? (
                <p className="mt-1 text-xs text-content-subtle">
                  Enable tokens and select <span className="text-content">Generate Token</span> to get a QR code.
                </p>
              ) : (
                <p className="mt-1 break-all text-xs text-content-subtle">
                  Couldn’t detect this machine’s address. From another device open{' '}
                  <code className="text-content">http://&lt;this-computer&apos;s LAN IP&gt;:{port}/{localTokenRequired ? tokenQS : ''}</code>{' '}
                  (find the IP by running <code className="text-content">ipconfig</code>).
                </p>
              )}
            </div>
          )}
        </>
      )}

      {knownRuntime && (
        <div className={`flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-xs ${
          dirty ? 'border-amber-400/50 bg-amber-400/10' : 'border-border bg-surface-raised'}`}>
          {bindManaged ? (
            <span className="text-content-muted">
              Opened at: <span className="font-medium text-content">{access.origin}</span>
            </span>
          ) : (
            <span className="text-content-muted">
              Running: <span className="font-medium text-content">{runtime.host}:{runtime.port}</span>
              {runtime.host === '0.0.0.0' && lanIp && !localTokenRequired && (
                <span className="text-content-subtle"> · reachable at http://{lanIp}:{runtime.port}/</span>
              )}
              {dirty && (
                <> · Saved: <span className="font-medium text-content">{config.server.host}:{profilePort || config.server.port}</span></>
              )}
            </span>
          )}
          {bindManaged ? (
            <span className="ml-auto text-sky-300">Launcher-managed bind</span>
          ) : dirty ? (
            <button type="button" onClick={restart} disabled={restarting}
              className="ml-auto shrink-0 rounded-md bg-gradient-primary px-3 py-1 text-xs font-semibold text-gray-950 disabled:opacity-50">
              {restarting ? '↻ Restarting' : 'Save & Restart'}
            </button>
          ) : (
            <span className="ml-auto text-emerald-400"><span aria-hidden>✓</span> Settings Applied</span>
          )}
        </div>
      )}
    </Card>
  )
}
