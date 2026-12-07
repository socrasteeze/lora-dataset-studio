/**
 * One image in the Bank grid.
 *
 * Moved out of BankWorkspace.jsx by the Encre redesign: in structure B the grid
 * is the CENTRE of the screen and full height, so the tile stopped being an
 * incidental detail of a four-zone stack and became the thing the page is for.
 *
 * Nothing about its behaviour changed — same three hit targets (select, ▶
 * review, ⛶ open), same badge cluster, same tooltip. Since then the badge
 * cluster is capped at three plus "+n" (bankTileBadges.js), the actions are
 * finger-sized on touch, and the caption author shows as a chip.
 */
import { STATUS_RING } from './bankFacets.js'
import SelectionMark from '../shared/SelectionMark';
import { editBadge, imageVersionQuery } from './bankEdits.js'
import { detailSummary } from './bankProvenance.js'
import { capTileBadges, tileBadges } from './bankTileBadges.js'
import { tileFitClass, tileShapeFrame } from './bankLayout.js'
import { captionIsAsserted, captionOriginInfo, captionOriginTooltipLine } from '../../utils/captionOrigin.js'

export default function Tile({ img, bankId, selected, shape, fit = 'fit', onToggle, onReview }) {
  // ✂/✨ made in the Bank itself. A state, like ✓ ✕ ⬆ and the flags — it belongs
  // in the readout cluster, not among the actions.
  const edited = editBadge(img)
  const thumbUrl = `/api/bank/${bankId}/thumb/${img.id}${imageVersionQuery(img)}`
  // At most three badges and a "+n" (bankTileBadges.js): on a phone the full
  // stack covered most of the picture.
  const { shown, more } = capTileBadges(tileBadges(img, edited))
  const badge = (b) => (
    <span key={b.key} title={b.title} aria-label={b.label}
      className={`rounded px-1 py-px text-2xs font-semibold leading-none ${b.cls}`}>{b.text}</span>
  )
  // Who wrote the caption, said on the tile the way the Dataset tile says it —
  // not only in the hover tooltip, which a phone never shows. Same helper, same
  // silence when the author was never recorded.
  const origin = (img.caption || '').trim() ? captionOriginInfo(img.caption_origin) : null
  return (
    <li className={`relative overflow-hidden rounded-lg border border-border bg-surface ${STATUS_RING[img.status] || ''}`}>
      <button type="button" onClick={onToggle}
        title={`${img.name} · ${img.width || '?'}×${img.height || '?'}`
          + (img.blur_score != null ? ` · sharpness ${Math.round(img.blur_score)}` : '')
          + (img.aesthetic_score != null ? ` · aesthetic ${img.aesthetic_score.toFixed(1)}` : '')
          + (img.nsfw_score != null ? ` · NSFW ${Math.round(img.nsfw_score * 100)}%` : '')
          + (img.face_cluster ? ` · person #${img.face_cluster}`
            // A declaration is not a measurement — the tooltip says which it is.
            + (img.face_cluster_origin === 'asserted' ? ' (your folder assertion)' : '') : '')
          + (img.framing ? ` · ${img.framing}` : '')
          + (img.medium ? ` · ${img.medium}` : '')
          + (img.face_yaw != null ? ` · head turned ${Math.round(Math.abs(img.face_yaw))}°` : '')
          + (detailSummary(img)?.soft ? ` · only ~${detailSummary(img).real} px of real detail` : '')
          + (img.origin && img.origin !== 'unknown' ? ` · ${img.origin}` : '')
          + (img.style_cluster ? ` · style #${img.style_cluster}` : '')
          + (img.semantic_dup_group ? ` · same shot #${img.semantic_dup_group}` : '')
          // The caption, and WHO WROTE IT in the same breath. The 'auto' backend
          // chains two engines inside one run, so a bank holds both and the
          // sentence alone cannot say which half produced it — exactly the reading
          // this tooltip was missing.
          + (img.caption
            ? `\n${captionOriginTooltipLine(img.caption, img.caption_origin)}: ${img.caption}`
            : '')}
        className={`block ${tileShapeFrame(shape)} w-full`}>
        {/* ?r=/?e= are cache busters, not parameters the server reads: the thumb
            route answers with max-age=3600, so a turned OR edited image would keep
            showing its old pixels for an hour and read as "the button did nothing".
            ?e= carries the edit GENERATION, so a second crop of the same image
            moves the URL too — see bankEdits.imageVersionQuery.
            The frame is the chosen shape (3:4 by default). Width comes from the
            grid; S vs M is column count, not a second height. Fit shows the
            whole image. Crop fills the frame. */}
        <img key={thumbUrl} src={thumbUrl}
          alt={[img.name, img.rotation ? `rotated ${img.rotation}°` : null,
            edited ? edited.label : null].filter(Boolean).join(' · ')} loading="lazy"
          className={`h-full w-full ${tileFitClass(fit)}`} />
      </button>
      {selected && (
        <>
          {/* The ring marks the FRAME; nothing is laid over the picture. */}
          <span aria-hidden className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-primary" />
          <SelectionMark />
        </>
      )}
      {/* On short frames, clip badge and chip overflow before it reaches the actions. */}
      <div className="pointer-events-none absolute inset-0 flex flex-col">
        <div className="min-h-0 overflow-hidden">
          <span className={`pointer-events-auto relative mt-1 flex w-fit flex-wrap content-start gap-0.5 ${selected
            ? 'left-8 max-w-[calc(85%_-_1.75rem)]' : 'left-1 max-w-[85%]'}`}>
            {shown.map(badge)}
            {more && badge(more)}
          </span>
        </div>
        <div className="mt-auto flex max-h-full shrink-0 flex-wrap content-end items-end gap-x-1 overflow-hidden">
          {origin?.known && (
            <span title={origin.title} aria-label={origin.short}
              className={`bank-tile__origin truncate rounded bg-black/60 px-1 py-px text-2xs leading-none ${
                captionIsAsserted(img.caption_origin) ? 'text-emerald-300' : 'text-white/80'}`}>
              {origin.chip}
            </span>
          )}
          <div className="bank-tile__actions">
            <button type="button" onClick={onReview}
              title="Review from this image · full size, one at a time, with Keep/Reject/Skip"
              aria-label={`Review from ${img.name}`}
              className="bank-tile__action group/act">
              <span className="grid w-6 place-items-center rounded bg-black/60 text-2xs text-white group-hover/act:bg-black/80">▶</span>
            </button>
            <a href={`/api/bank/${bankId}/file/${img.id}${imageVersionQuery(img)}`}
              target="_blank" rel="noreferrer"
              title="Open this image full size, as the Bank shows it · your own file on disk is never modified"
              aria-label={`Open ${img.name} full size`}
              className="bank-tile__action group/act no-underline">
              <span className="grid w-6 place-items-center rounded bg-black/60 text-2xs text-white group-hover/act:bg-black/80">⛶</span>
            </a>
          </div>
        </div>
      </div>
    </li>
  )
}
