/**
 * The Bank's Stop button, as it actually reaches the screen.
 *
 * Reported from a live 36 925-image bank, mid ✨ Score:
 *
 *   Scoring pass running — 2200 / 36925 · writing 36925 score(s) to the
 *   database… — a few minutes on a bank this size          [ Stop ]
 *
 *   "the Stop button at that point works very badly."
 *
 * Measured on that instance while the pass was writing: `POST /cancel` answered
 * in 79 ms — it touches no database at all — while `GET /api/bank/<id>`, the
 * banner's own source, took 2 745 ms. So the click landed instantly and the
 * screen could not show it for three seconds. The log holds SEVEN cancel POSTs
 * inside 20 ms.
 *
 * The unit tests next to `passStop.js` pin the decisions; these pin what a
 * reader SEES, which no source-text assertion can reach: the button's own
 * label, the `disabled` attribute, and which of the two sentences is on screen.
 */
import assert from 'node:assert/strict'
import test from 'node:test'

import { renderToStaticMarkup, createElement } from './support/mountJsx.mjs'

const { ProgressBar } = await import('../src/components/bank/BankProgress.jsx')

const text = (markup) => markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
const html = (activity) => renderToStaticMarkup(
  createElement(ProgressBar, { activity, onCancel: () => {} }))

/* The banner from the report, with the two phase sentences the write-back now
   publishes (see image_bank_service._apply_score_results). */
const WRITING = {
  kind: 'score', done: 2200, total: 36925, finished: false, cancelled: false,
  started_at: 1_754_400_000,
  detail: 'Saving scores',
  eta_state: 'none',
  stop_cost: 'Legacy stop cost',
  stop_wait: 'Finishing a batch of 200 rows',
}

test('before the click the bar shows progress and offers Stop', () => {
  const seen = text(html(WRITING))
  assert.match(seen, /2200 \/ 36925 · Saving scores/)
  assert.doesNotMatch(html(WRITING), /Legacy stop cost/)
  assert.match(html(WRITING), />Stop<\/button>/)
  // Nothing about stopping is claimed while nothing has been asked.
  assert.doesNotMatch(seen, /Stopping/)
})

test('the button is live and unpressed until it is used', () => {
  // `disabled=""` the ATTRIBUTE — the class list carries `disabled:opacity-60`
  // at every moment and a bare /disabled/ would pass on a live button forever.
  assert.doesNotMatch(html(WRITING), /\sdisabled=/)
})

test('once the stop is registered the button says so AND stops taking clicks', () => {
  // `cancelled` is the server half of the same state the click sets locally —
  // it is what a stop asked from another tab, or before this bar mounted,
  // looks like. Both reach the same two lines of markup.
  const markup = html({ ...WRITING, cancelled: true })
  assert.match(markup, /\sdisabled=""/)
  const seen = text(markup)
  assert.match(seen, /Stopping/)
  // The price line is replaced by what the pass is finishing: at this phase the
  // flag is read once per commit batch, which is the honest reason for the wait.
  assert.match(seen, /Finishing a batch of 200 rows/)
  assert.doesNotMatch(seen, /Legacy stop cost/)
})

test('the wait names a condition, never a duration', () => {
  // "a few seconds" would be a number this layer cannot keep: the batch is 200
  // rows, and how long 200 rows take is not knowable here.
  const seen = text(html({ ...WRITING, cancelled: true }))
  assert.doesNotMatch(seen, /\b\d+ (seconds?|minutes?)\b/)
  assert.doesNotMatch(seen, /soon|shortly|almost/i)
})

test('a pass whose phase promises nothing keeps the bar exactly as it was', () => {
  // The bar serves EVERY pass. Only phases that published a promise get a line;
  // guessing one from `kind` would be a confident sentence with no author.
  const seen = text(html({
    kind: 'caption', done: 12, total: 40, finished: false,
    started_at: 1, detail: 'captioning', eta_state: 'none',
  }))
  assert.equal(seen, '⏳ Captioning running · 12 / 40 · captioning Stop')
})

test('a phase puts its wait in the running line and omits the help paragraph', () => {
  const markup = html({ ...WRITING, cancelled: true })
  assert.doesNotMatch(markup, /<p\b/)
  assert.match(markup, /aria-live="polite"> · Finishing a batch of 200 rows/)
})

test('a phase without a wait still confirms Stop', () => {
  const markup = html({ ...WRITING, cancelled: true, stop_wait: null })
  assert.match(markup, /disabled=""[^>]*>Stopping<\/button>/)
})

test('Launch all shows a compact grouping count with new and legacy details', () => {
  const grouping = {
    ...WRITING, kind: 'pipeline', done: 0, total: 0,
    pipeline: { index: 2, total_steps: 8, current: 'score' },
  }
  for (const [detail, count] of [
    ['Grouping styles · 581 images', '581 images'],
    ['writing the style grouping over 581 image(s)', '581 images'],
    ['grouping styles over 1 image(s) — Stop now keeps scores', '1 image'],
  ]) {
    const markup = html({ ...grouping, detail })
    assert.equal(text(markup), `⏳ Launch all · 3/8 · Score · ${count} Stop`)
    assert.match(markup, /role="progressbar"/)
    assert.doesNotMatch(markup, /Legacy stop cost|<p\b/)
  }
  assert.equal(text(html({ ...grouping, detail: 'step 3/8: score' })),
    '⏳ Launch all · 3/8 · Score Stop')
})
