import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { parse } = require('@babel/parser')
const repo = fileURLToPath(new URL('../..', import.meta.url))
const dash = /[\u2013\u2014]|\\u(?:201[34]|\{201[34]\})|&[mn]dash;|&#(?:821[12]|x201[34]);/i

function scanJs(node, parent, file, hits) {
  if (!node?.type) return
  const markdown = file.endsWith('/guide.js') && parent?.type === 'ObjectProperty'
    && node === parent.value && (parent.key.name ?? parent.key.value) === 'markdown'
  if (markdown) return

  // Like the ellipsis contract, ignore comments without stripping string content.
  const text = node.type === 'TemplateElement' ? node.value.cooked
    : node.type === 'StringLiteral' || node.type === 'JSXText' ? node.value : null
  if (text && dash.test(text)) hits.push(`${file}:${node.loc.start.line}`)

  for (const [key, value] of Object.entries(node)) {
    if (key === 'comments' || key.endsWith('Comments')) continue
    if (Array.isArray(value)) {
      for (const child of value) scanJs(child, node, file, hits)
    } else {
      scanJs(value, node, file, hits)
    }
  }
}

function scan(dir, hits) {
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    const file = relative(repo, path).replaceAll('\\', '/')
    if (/(?:^|\/)(?:docs|tests|fixtures|node_modules|dist)\//.test(file)) continue
    if (/\.(?:test|spec)\./.test(entry.name) || !/\.(?:[cm]?js|jsx|css)$/.test(entry.name)) continue
    const source = readFileSync(path, 'utf8')
    if (!dash.test(source)) continue
    if (entry.name.endsWith('.css')) {
      const text = source.replace(/\/\*[\s\S]*?\*\//g, '')
      if (dash.test(text)) hits.push(file)
    } else {
      const { program } = parse(source, { sourceType: 'unambiguous', plugins: ['jsx'], attachComment: false })
      scanJs(program, null, file, hits)
    }
  }
}

test('visible frontend text has no em or en dashes', () => {
  const hits = []
  scan(join(repo, 'frontend', 'src'), hits)
  const bundled = join(repo, 'bundled')
  for (const plugin of readdirSync(bundled, { withFileTypes: true })) {
    if (!plugin.isDirectory()) continue
    const folders = readdirSync(join(bundled, plugin.name), { withFileTypes: true })
    if (folders.some((folder) => folder.name === 'frontend' && folder.isDirectory())) {
      scan(join(bundled, plugin.name, 'frontend'), hits)
    }
  }
  assert.deepEqual(hits, [], hits.slice(0, 30).join('\n'))
})
