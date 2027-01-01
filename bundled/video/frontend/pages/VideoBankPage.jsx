import { useCallback, useEffect, useState } from 'react'
import { Clapperboard } from 'lucide-react';
import { apiFetch, del, postJson } from '@lds/plugin-sdk';
import { useToast } from '@lds/plugin-sdk';
import { HelpBadge } from '@lds/plugin-sdk';
import { controlHeight, FolderPickerField } from '@lds/plugin-sdk/ui';
import { BankLaneTabs } from '@lds/plugin-sdk/bank';
import { PluginSlot } from '@lds/plugin-sdk/ui';
import VideoBankWorkspace from '../videobank/VideoBankWorkspace'
import VideoCapabilityStrip from '../videobank/VideoCapabilityStrip'
import { countsSummary } from '../videobank/videoBankStatus'



/** Video bank — triage a folder of RUSHES before it becomes a training set.
 *
 * WHY THIS IS A SEPARATE KIND OF BANK. Drop a .mp4 into an image bank today and
 * it is skipped in silence: no row, no warning, nothing to click. That is the
 * defect this lane exists to close, and closing it properly needs a different
 * unit of work — an image bank triages FILES, this one triages SHOTS, of which
 * one file yields hundreds.
 *
 * Nothing is copied and nothing is encoded here: the bank stores the bounds of
 * each detected shot. Video is only ever written at promotion, for the shots you
 * kept — which is why a bank of 340 shots costs no disk at all until you have
 * decided which 128 of them are worth an encode.
 */
export default function VideoBankPage() {
  const { libraryUrl, openLibraryItem, profileKey, profiles, rowKey, ProfileBar, ProfileChip } = window.lds.library
  const CURRENT_KEY = profileKey('videoBankCurrentId')
  const toast = useToast()
  const [banks, setBanks] = useState(null)
  const [capability, setCapability] = useState(null)
  const [currentId, setCurrentId] = useState(() => {
    try { return Number(localStorage.getItem(CURRENT_KEY)) || null } catch { return null }
  })
  const [name, setName] = useState('')
  const [folder, setFolder] = useState('')
  const [creating, setCreating] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const d = await apiFetch(libraryUrl('/api/video-banks'))
      setBanks(d.banks || [])
    } catch (e) {
      toast.error(e?.message || 'Could not load the video banks.')
      setBanks([])
    }
  }, [toast, libraryUrl])

  useEffect(() => { if (currentId == null) refresh() }, [currentId, refresh])

  // The capability probe lives on a BANK's payload, so the list page has no
  // bank to read it from. Borrow the first one's — and stay silent when there is
  // none: telling someone with no bank that ffmpeg is missing is a lecture, not
  // a warning. The create form still works either way; only promotion needs it.
  useEffect(() => {
    if (currentId != null || !banks?.length || banks[0].profile_id) { setCapability(null); return undefined }
    let alive = true
    apiFetch(`/api/video-bank/${banks[0].id}`, { background: true })
      .then((d) => { if (alive) setCapability(d.capability || null) })
      .catch(() => { if (alive) setCapability(null) })
    return () => { alive = false }
  }, [banks, currentId])

  // useCallback, and not for micro-optimisation: `close` is handed to the
  // workspace as `onGone`, which ends up in the dependency list of its 2 s poll.
  // A fresh identity every render would tear the interval down and rebuild it on
  // every render, and a bank that re-renders faster than the poll would then
  // never actually poll.
  const open = useCallback((id) => {
    try { localStorage.setItem(CURRENT_KEY, String(id)) } catch { /* ignore */ }
    setCurrentId(id)
  }, [CURRENT_KEY])
  const close = useCallback(() => {
    try { localStorage.removeItem(CURRENT_KEY) } catch { /* ignore */ }
    setCurrentId(null)
  }, [CURRENT_KEY])

  const create = async (e) => {
    e.preventDefault()
    if (creating) return
    setCreating(true)
    try {
      const d = await postJson('/api/video-bank/create', { name, folder })
      toast.success(`Video bank created · ${d.added} file(s) inventoried.`)
      setName(''); setFolder('')
      open(d.id)
    } catch (err) {
      toast.error(err?.message || 'Could not create the video bank.')
    } finally {
      setCreating(false)
    }
  }

  const remove = async (bank) => {
    if (!window.confirm(`Remove the video bank “${bank.name}”?\n\nOnly the triage data (detected shots, decisions, thumbnails) is deleted · your video files and any dataset already built from them are NOT touched.`)) return
    try {
      await del(`/api/video-bank/${bank.id}`)
      toast.success('Video bank removed · your files are untouched.')
      refresh()
    } catch (e) {
      toast.error(e?.message || 'Could not remove the video bank.')
    }
  }

  if (currentId != null) {
    return <VideoBankWorkspace bankId={currentId} onBack={close} onGone={close} />
  }

  return (
    <div className="space-y-4">
      <ProfileBar />
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="flex items-center gap-2 text-xl font-bold text-content">
          <Clapperboard aria-hidden="true" className="mr-2 inline h-5 w-5 align-[-3px]" />Video Bank
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
            Beta
          </span>
        </h1>
        <HelpBadge topic="page-video-bank" />
        <BankLaneTabs surface="videoBank" className="w-full sm:ml-auto sm:w-72" />
      </header>

      <VideoCapabilityStrip capability={capability} />

      <form onSubmit={create} className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 grow">
          <label htmlFor="video-bank-name" className="mb-1 block text-sm font-medium text-content">Name</label>
          <input id="video-bank-name" value={name} onChange={(e) => setName(e.target.value)}
            placeholder="City rushes 08/2026" required
            className={`${controlHeight('lg')} w-full rounded-md border border-border bg-surface px-3 py-0 text-base text-content`} />
        </div>
        <FolderPickerField inline size="lg" id="video-bank-folder" label="Folder"
            value={folder} onChange={setFolder} required
            placeholder="path\to\rushes (subfolders included)"
            />
        <button type="submit" disabled={creating}
          className={`${controlHeight('lg')} inline-flex items-center justify-center whitespace-nowrap rounded-md bg-gradient-primary px-4 text-sm font-semibold text-gray-950 disabled:opacity-50`}>
          {creating ? 'Inventorying' : '➕ Create Bank'}
        </button>
        <p className="basis-full text-xs text-content-muted">MP4, MOV, MKV, WebM or AVI</p>
      </form>

      {/* Second way in: the scraper's own destination. A video bank no longer
          needs a folder of rushes you assembled by hand — you can fill one
          straight from the web. A new bank gets a folder of its own; an existing
          one receives the clips into the folder it already follows, and the
          picker names that folder when it is one of yours. */}
      <PluginSlot slot="sources.panel" surface="videoBank" banks={banks?.filter(b => !b.profile_id || b.profile_id === profiles().current)} onDone={() => refresh()} />

      {banks == null ? (
        <p className="text-sm text-content-muted">Loading</p>
      ) : banks.length === 0 ? (
        <p className="text-sm text-content-muted">
          No video banks.
        </p>
      ) : (
        /* grid-cols-1 (= minmax(0,1fr)), NOT the implicit auto column: an auto
           column is sized on max-content, so the unbreakable source PATH inside a
           card stretches it past the viewport and scrolls the whole page sideways
           on a phone — with `truncate` never getting a chance to fire. */
        <ul className="grid gap-3 grid-cols-1 sm:grid-cols-2">
          {banks.map((b) => (
            <li key={rowKey(b)}
              className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-4">
              <div className="flex min-w-0 items-center gap-2">
                <button type="button" onClick={() => openLibraryItem(b, open)}
                  aria-label={`Open the video bank ${b.name}`}
                  className="min-w-0 truncate text-left text-base font-semibold text-content hover:underline">
                  {b.name}
                </button>
                {!b.profile_id && <button type="button" onClick={() => remove(b)}
                  aria-label={`Remove video bank ${b.name}`}
                  className="ml-auto px-1.5 text-content-subtle hover:text-rose-300">✕</button>}
              </div>
              {b.counts.thumbs > 0 && b.preview_url && <button type="button" onClick={() => openLibraryItem(b, open)} aria-label={b.name}>
                <img src={b.preview_url} loading="lazy" alt="" className="h-28 w-full object-contain" />
              </button>}
              <ProfileChip row={b} />
              <p className="truncate font-mono text-xs text-content-subtle" title={b.source_path}>
                {b.source_path}
              </p>
              <p className="text-xs text-content-muted">{countsSummary(b.counts)}</p>
              <button type="button" onClick={() => openLibraryItem(b, open)}
                className="min-h-11 w-full rounded-md border border-border bg-surface-raised px-3 py-1 text-xs font-semibold text-content hover:bg-surface">
                Open →
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
