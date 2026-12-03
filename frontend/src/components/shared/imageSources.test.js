import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { SOURCE_NAMES, isCivitaiImageUrl, jobLabel, jobRuns, sourceLink, sourceName, sourceProvider, sourceTags } from './imageSources.js'

test('source links require their exact provider and no credentials', () => {
  assert.equal(sourceLink({ platform: 'danbooru', source_url: 'https://danbooru.donmai.us/posts/1' }), 'https://danbooru.donmai.us/posts/1')
  for (const source_url of ['http://danbooru.donmai.us/posts/1', 'https://evil.test/1',
    'https://user:secret@danbooru.donmai.us/posts/1', 'https://danbooru.donmai.us:8443/posts/1']) {
    assert.equal(sourceLink({ platform: 'danbooru', source_url }), null)
  }
  assert.equal(sourceLink({ platform: 'unknown', source_url: 'https://danbooru.donmai.us/posts/1' }), null)
})

test('acquisition links support every public host while legacy credits remain bounded', () => {
  assert.equal(sourceLink({ platform: 'pixiv', acquisition: true, source_url: 'https://www.pixiv.net/artworks/1' }), 'https://www.pixiv.net/artworks/1')
  assert.equal(sourceLink({ platform: 'generic', acquisition: true, source_url: 'http://images.example.test/post/1' }), 'http://images.example.test/post/1')
  for (const source_url of ['file:///private', 'javascript:alert(1)', 'https://localhost/post',
    'http://127.0.0.1/post', 'http://0x7f000001/post', 'https://10.0.0.1/post', 'https://[::1]/post',
    'https://internal.local/post', 'https://user:secret@images.example.test/post', 'http://images.example.test:8443/post']) {
    assert.equal(sourceLink({ platform: 'generic', acquisition: true, source_url }), null)
  }
  assert.equal(sourceLink({ platform: 'pixiv', source_url: 'https://www.pixiv.net/artworks/1' }), null)
})

test('URL-based credentials follow the actual source instead of the search preset', () => {
  assert.equal(sourceProvider('', 'danbooru'), 'danbooru')
  assert.equal(sourceProvider('https://www.pixiv.net/artworks/1', 'danbooru'), 'pixiv.net')
  assert.equal(sourceProvider('https://x.com/demo/status/1'), 'twitter')
  assert.equal(sourceProvider('https://youtu.be/synthetic'), 'youtube')
  assert.equal(sourceProvider('https://user:secret@images.example.test/'), '')
  assert.equal(sourceName('pixiv.net'), 'pixiv.net')
})

test('Civitai image URLs use the preset extractor while other URLs keep their source', () => {
  assert.equal(SOURCE_NAMES.civitai, 'Civitai')
  for (const url of ['https://civitai.com/search/images?query=slate', 'https://civitai.com/images',
    ' https://www.civitai.com/images/42 ', 'https://civitai.red/images/42']) {
    assert.equal(isCivitaiImageUrl(url), true)
    assert.equal(sourceProvider(url.trim(), 'danbooru'), 'civitai')
  }
  for (const url of ['', 'https://civitai.com/models/42', 'https://example.test/images',
    'https://civitai.com.example.test/images']) {
    assert.equal(isCivitaiImageUrl(url), false)
  }
})

test('Datasets owns the hidden panel and the Civitai scan form', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const panel = read('./ImageSourcesPanel.jsx')
  const bank = read('../../pages/BankPage.jsx')
  const dataset = read('../dataset/DatasetWorkspace.jsx')
  // Keep Image Sources off the Banks page.
  assert.doesNotMatch(bank, /\bImageSourcesPanel\b/)
  assert.doesNotMatch(bank, /CivitaiPanel/)
  assert.match(dataset, /<ImageSourcesPanel datasetId=/)
  assert.match(panel, /setHidden\(data\.config\?\.image_sources\?\.hidden === true\)/)
  assert.match(panel, /if \(hidden !== false\) return null/)
  assert.match(panel, /value=\{locked \? 'None' : civitai\[key\]\} disabled=\{busy \|\| locked\}/)
  assert.match(panel, /job\?\.options\?\.auto_import === true/)
})

test('tag groups retain artists and deduplicate display tags', () => {
  assert.deepEqual(sourceTags({ tags: { general: ['blue', 'synthetic'], artist: ['synthetic', 'demo_artist'] } }), ['blue', 'synthetic', 'demo_artist'])
  assert.deepEqual(sourceTags({}), [])
})

test('restart recovery stays distinct from active work', () => {
  assert.equal(jobRuns({ state: 'interrupted' }), false)
  assert.equal(jobRuns({ state: 'queued' }), true)
  assert.equal(jobLabel({ phase: 'download', state: 'interrupted' }), 'Download: Interrupted')
})
