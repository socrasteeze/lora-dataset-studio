import assert from 'node:assert/strict'
import test from 'node:test'
import { filterBanksByArchive, nextBankArchiveFilter, normalizeBankArchiveFilter } from './bankArchiveFilter.js'

test('the bank archive filter defaults to Active and cycles through all three views', () => {
  assert.equal(normalizeBankArchiveFilter(null), 'Active')
  assert.equal(normalizeBankArchiveFilter('unknown'), 'Active')
  assert.equal(normalizeBankArchiveFilter('Archived'), 'Archived')
  assert.equal(nextBankArchiveFilter('Active'), 'Archived')
  assert.equal(nextBankArchiveFilter('Archived'), 'All')
  assert.equal(nextBankArchiveFilter('All'), 'Active')
})

test('archive views keep their own banks and treat legacy banks as active', () => {
  const active = { id: 1, archived: false }
  const archived = { id: 2, archived: true }
  const legacy = { id: 3 }
  const banks = [active, archived, legacy]
  assert.deepEqual(filterBanksByArchive(banks, 'Active'), [active, legacy])
  assert.deepEqual(filterBanksByArchive(banks, 'Archived'), [archived])
  assert.deepEqual(filterBanksByArchive(banks, 'All'), [active, archived, legacy])
  assert.deepEqual(filterBanksByArchive([archived], 'Active'), [])
})
