// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ToastProvider } from '../src/components/common/Toast.jsx'
import DatasetListPanel from '../src/components/dataset/DatasetListPanel.jsx'
import { DatasetTrainedAction } from '../src/components/dataset/DatasetTrainedControls.jsx'
import { sortDatasetImages } from '../src/utils/gridSort.js'

let host, root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  localStorage.clear()
  vi.unstubAllGlobals()
})

function render(content) {
  act(() => root.render(<MemoryRouter><ToastProvider>{content}</ToastProvider></MemoryRouter>))
}

test('changing the saved library order returns to page one before slicing', () => {
  const datasets = Array.from({ length: 25 }, (_, id) => ({ id: id + 1, name: `Set ${id + 1}` }))
  localStorage.setItem('datasetLibrarySort', 'oldest')
  render(<DatasetListPanel datasets={datasets} />)
  const sort = host.querySelector('[aria-label="Sort datasets"]')
  expect(sort.value).toBe('oldest')
  act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Next').click())
  expect(host.textContent).toContain('page 2 of 2')
  act(() => {
    sort.value = 'name_desc'
    sort.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(localStorage.getItem('datasetLibrarySort')).toBe('name_desc')
  expect(host.textContent).toContain('page 1 of 2')
  expect(host.querySelector('.library-card button').getAttribute('aria-label')).toBe('Open the dataset Set 25')
})

test('image name and age sorts use the original rows', () => {
  const rows = [{ id: 2, filename: 'a.png' }, { id: 1, filename: 'B.png' }]
  expect(sortDatasetImages(rows, 'added_asc')).toEqual([rows[1], rows[0]])
  expect(sortDatasetImages(rows, 'name_asc')).toEqual(rows)
  expect(sortDatasetImages(rows, 'name_desc')).toEqual([rows[1], rows[0]])
})

test('cards mark and unmark directly, and the workspace unmarks without a dialog', async () => {
  const update = vi.fn()
  const row = { id: 1, name: 'Set 1', trained: false }
  const card = (dataset) => <DatasetListPanel datasets={[dataset]} onUpdateTrained={update} />
  render(card(row))
  await act(async () => host.querySelector('[title="Mark Trained"]').click())
  expect(update).toHaveBeenCalledWith(1, { trained: true })
  const marked = { ...row, trained: true }
  render(card(marked))
  expect(host.querySelector('.library-card')).toBeNull()
  act(() => host.querySelector('[aria-label^="Active 0"]').click())
  await act(async () => host.querySelector('[title="Unmark"]').click())
  expect(update).toHaveBeenLastCalledWith(1, { trained: false })
  render(<DatasetTrainedAction dataset={marked} updateTrained={update} />)
  await act(async () => host.querySelector('[title="Unmark"]').click())
  expect(update).toHaveBeenLastCalledWith({ trained: false })
})
