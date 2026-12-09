export const BANK_ARCHIVE_FILTERS = ['Active', 'Archived', 'All']

export function normalizeBankArchiveFilter(value) {
  return BANK_ARCHIVE_FILTERS.includes(value) ? value : 'Active'
}

export function nextBankArchiveFilter(value) {
  const index = BANK_ARCHIVE_FILTERS.indexOf(normalizeBankArchiveFilter(value))
  return BANK_ARCHIVE_FILTERS[(index + 1) % BANK_ARCHIVE_FILTERS.length]
}

export function filterBanksByArchive(banks, filter) {
  if (filter === 'All') return banks
  return banks.filter((bank) => !!bank.archived === (filter === 'Archived'))
}
