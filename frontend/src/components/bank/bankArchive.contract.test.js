import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const page = read('../../pages/BankPage.jsx')
const workspace = read('./BankWorkspace.jsx')
const toggles = read('./BankReadOnlyToggle.jsx')

test('bank list uses one equal-width row for sort, archive view and selection', () => {
  const row = page.match(/<div className="grid min-w-0 grid-cols-3 gap-2 lg:col-start-3">([\s\S]*?)<\/div>/)?.[1]
  assert.ok(row)
  assert.deepEqual(row.match(/<(?:Select|Button)\b/g), ['<Select', '<Button', '<Button'])
  assert.match(row, /value=\{sort\}[\s\S]*onClick=\{cycleArchiveFilter\}[\s\S]*className="truncate whitespace-nowrap">\{archiveFilter\} \{archiveBanks.length\}[\s\S]*Select Banks/)
  assert.match(page, /localStorage.getItem\(ARCHIVE_FILTER_KEY\)/)
  assert.match(page, /localStorage.setItem\(ARCHIVE_FILTER_KEY, next\)/)
  assert.match(page, /Find among \$\{archiveBanks.length\}/)
  assert.match(page, /\{visibleBanks.length\} of \{archiveBanks.length\}/)
  assert.match(page, /sortBanks\(archiveBanks.filter\(\(b\) => bankMatches\(b, query\)\), sort\)/)
  assert.match(page, /composeBankList\(visibleBanks,/)
  assert.match(page, /selectedBankRows = archiveBanks.filter\(/)
  assert.match(page, /archiveBanks.length === 0 \? `No \$\{archiveFilter.toLowerCase\(\)\} banks.`/)
})

test('bank header keeps the Back button and truncated name above two pressed toggles', () => {
  const header = workspace.match(/<header data-probe-chrome="header"[\s\S]*?<\/header>/)?.[0]
  assert.ok(header)
  assert.match(header, /flex min-w-0 flex-nowrap items-center[^"]*">\s*<Button[^>]*noShrink onClick=\{onBack\}/)
  assert.match(header, /<h1[^>]*min-w-0[^>]*>[\s\S]*?<span className="min-w-0 truncate"[^>]*>\{payload\?\.name/)
  assert.match(header, /<\/h1>\s*<\/div>\s*<div className="grid min-w-0 grid-cols-2[^"]*">\s*<BankReadOnlyToggle[\s\S]*?compact \/>\s*<BankArchivedToggle/)
  assert.doesNotMatch(workspace, /<Identity(?:Filter|Tools|Undo)\b/)
  assert.equal(toggles.match(/aria-pressed=\{checked\}/g).length, 2)
  assert.equal(toggles.match(/checked \? PRESSED_CLASS/g).length, 2)
  assert.match(toggles, /compact \? 'Read-only' : 'Read-only Source'/)
  assert.match(toggles, /checked \? 'Archived' : 'Archive'/)
})

test('a newly finished successful promotion offers the archive action once', () => {
  const completion = workspace.match(/const act = payload\?\.activity([\s\S]*?)return undefined/)?.[1]
  assert.ok(completion)
  assert.match(completion, /act\?\.finished && announcedActivityAt.current !== undefined\s*&& act.started_at !== announcedActivityAt.current/)
  assert.match(completion, /announcedActivityAt.current = act.started_at \?\? null[\s\S]*!act.error && !act.cancelled && !payload.archived/)
  assert.match(completion, /act.kind === 'promote' \|\| act.kind === 'bank_promote'/)
  assert.match(completion, /setShowArchivePrompt\(true\)/)
  assert.match(workspace, /onStarted=\{\(\) => \{ setPromoteOpen\(false\); refreshPayload\(\); refreshImages\(\) \}\}/)
  assert.match(workspace, /showArchivePrompt && !payload\?\.archived[\s\S]*?Archive this bank\?/)
  assert.match(workspace, /onClick=\{\(\) => changeArchived\(true\)\}>Archive<\/Button>/)
  assert.match(workspace, /onClick=\{\(\) => setShowArchivePrompt\(false\)\}>Not now<\/Button>/)
  assert.match(workspace, /patchJson\(`\/api\/bank\/\$\{bankId\}\/archived`, \{ archived \}\)/)
  assert.match(workspace, /if \(result.archived\) setShowArchivePrompt\(false\)/)
  assert.match(workspace, /toast.success\(result.archived \? 'Bank archived.'/)
})
