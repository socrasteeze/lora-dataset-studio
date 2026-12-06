import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from '@babel/parser'
import traverseModule from '@babel/traverse'
import postcss from 'postcss'
import { fieldClass } from '../src/components/common/controls.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const traverse = traverseModule.default
const nonTextTypes = ['checkbox', 'radio', 'hidden', 'range', 'file', 'button', 'submit', 'reset', 'image', 'color']

test('editable controls override small text sizes on coarse pointers and narrow screens', () => {
  const css = postcss.parse(read('../src/index.css'))
  const queries = ['(max-width: 1023px)', '(pointer: coarse)']
  const rules = css.nodes.filter((node) => node.name === 'media' &&
    node.params.split(/\s*,\s*/).sort().join(', ') === queries.join(', '))
  const controls = rules.flatMap((rule) => rule.nodes).find((rule) =>
    rule.nodes?.some((decl) => decl.prop === 'font-size' && decl.value === '16px' && decl.important))
  assert.ok(controls, 'expected an unlayered mobile 16px rule with !important')
  const scope = ':root body :is('
  assert.equal(controls.selectors.length, 1)
  assert.ok(controls.selector.startsWith(scope) && controls.selector.endsWith(')'), 'expected one shared high-specificity selector')
  const selectors = postcss.list.comma(controls.selector.slice(scope.length, -1))
  for (const selector of ['select', 'textarea', '[contenteditable]:not([contenteditable="false"])']) {
    assert.ok(selectors.includes(selector), `missing ${selector}`)
  }
  const input = selectors.find((selector) => selector.startsWith('input:not('))
  assert.ok(input, 'expected an input selector with non-text exclusions')
  assert.ok(!selectors.includes('input'), 'bare input also matches non-text controls')
  for (const type of nonTextTypes) {
    assert.ok(input.includes(`[type="${type}"]`), `expected to exclude ${type} inputs`)
  }
})

test('the viewport caps focus scaling and exposes safe-area insets without user-scalable=no', () => {
  const viewport = read('../index.html').match(/<meta\s+name="viewport"\s+content="([^"]+)"/i)?.[1]
  assert.equal(viewport, 'width=device-width, initial-scale=1.0, maximum-scale=1, viewport-fit=cover')
  assert.doesNotMatch(viewport, /user-scalable\s*=\s*no/i)
})

// Follow static class fragments and inline style objects without evaluating the JSX.
function staticParts(value, seen = []) {
  if (!value?.node) return []
  const parts = (values) => values.flatMap((part) => staticParts(part, seen))
  if (value.isIdentifier()) {
    const binding = value.scope.getBinding(value.node.name)
    if (binding?.kind === 'const' && !seen.includes(binding)) {
      return staticParts(binding.path.get('init'), [...seen, binding])
    }
    return []
  }
  if (value.isTemplateLiteral()) return [...value.get('quasis'), ...parts(value.get('expressions'))]
  if (value.isConditionalExpression()) return parts([value.get('consequent'), value.get('alternate')])
  if (value.isLogicalExpression({ operator: '&&' })) return parts([value.get('right')])
  if (value.isLogicalExpression() || value.isBinaryExpression({ operator: '+' })) {
    return parts([value.get('left'), value.get('right')])
  }
  if (value.isCallExpression() && /^(cx|clsx|classNames)$/.test(value.node.callee.name)) {
    return parts(value.get('arguments'))
  }
  return [value]
}

function under16(value) {
  if (typeof value === 'number') return value < 16
  if (typeof value !== 'string') return false
  const match = value.trim().match(/^(-?(?:\d+\.?\d*|\.\d+))(px|rem|em|pt|%)$/i)
  if (!match) return false
  const pixelsPerUnit = { px: 1, rem: 16, em: 16, pt: 4 / 3, '%': 0.16 }
  return Number(match[1]) * pixelsPerUnit[match[2].toLowerCase()] < 16
}

function literalValue({ node }) {
  return node.type === 'TemplateElement' ? node.value.cooked : node.value
}

function smallTextClass(token) {
  const match = token.match(/(?:^|:)!?(text-(?:2xs|xs|sm)|(?:text-)?\[[^\]]+\])(?:\/[^\s]+)?$/)
  if (!match || /(?:^|:)(?:placeholder|before|after|file|first-letter|first-line|selection|marker):/.test(token)) return false
  if (!match[1].includes('[')) return true
  const size = match[1].match(/^(?:text-\[(?:length:)?|\[font-size:)([^\]]+)\]$/)?.[1]
  return under16(size)
}

function smallControls(source) {
  const lines = []
  const ast = parse(source, { sourceType: 'unambiguous', plugins: ['jsx'], attachComment: false })
  traverse(ast, {
    JSXOpeningElement(path) {
      const tag = path.node.name.name
      const attribute = (name) => {
        const value = path.get('attributes').find((attr) => attr.node.name?.name === name)?.get('value')
        return value?.isJSXExpressionContainer() ? value.get('expression') : value
      }
      const editable = attribute('contentEditable') ?? attribute('contenteditable')
      if (!/^(input|select|textarea|Input|Select|Textarea|PasswordInput)$/.test(tag) &&
          (!editable || [false, 'false'].includes(editable.node?.value))) return
      if (/^(input|Input)$/.test(tag) && nonTextTypes.includes(String(attribute('type')?.node?.value).toLowerCase())) return
      const disabled = attribute('disabled')
      if (disabled && (!disabled.node || disabled.node.value === true || disabled.isStringLiteral())) return

      const smallClass = staticParts(attribute('className')).map(literalValue)
        .some((text) => typeof text === 'string' && text.split(/\s+/).some(smallTextClass))
      const smallStyle = staticParts(attribute('style')).some((style) => style.isObjectExpression() &&
        style.get('properties').some((property) => property.isObjectProperty() &&
          ['fontSize', 'font-size'].includes(property.node.key.name ?? property.node.key.value) &&
          staticParts(property.get('value')).map(literalValue).some(under16)))
      if (smallClass || smallStyle) lines.push(path.node.loc.start.line)
    },
  })
  return lines
}

test('the size scan handles multiline JSX, interpolated classes and inline font sizes', () => {
  const source = [
    "const compact = 'lg:!text-xs/4'",
    "const smallStyle = { fontSize: '0.875rem' }",
    'const fields = <>',
    '  <input onChange={(event) => change(event.target.value)}',
    '    className={`${fieldClass()} ${compact}`} />',
    "  <Select style={dense ? smallStyle : { fontSize: 16 }} />",
    '  <div contentEditable className="text-2xs" />',
    '  <textarea style={{ fontSize: dense ? 14 : `15px` }} />',
    '  <input className="text-[15px]" />',
    '  <input type="file" className="text-sm" />',
    '  <Input className={`${fieldClass()} font-mono`} />',
    '  <input className="text-base placeholder:text-xs" />',
    '  <div contentEditable={false} className="text-xs" />',
    '</>',
  ].join('\n')
  assert.deepEqual(smallControls(source), [4, 6, 7, 8, 9])
})

test('typable controls declare no font size below 16px', () => {
  assert.ok(fieldClass().split(/\s+/).includes('text-base'))
  const css = postcss.parse(read('../src/index.css'))
  const training = css.nodes.find((node) => node.selector === '.training-controls select')
  const size = training?.nodes.find((node) => node.prop === 'font-size')?.value
  assert.ok(['1rem', '16px'].includes(size), 'training selects must use a 16px font size')
  const src = fileURLToPath(new URL('../src/', import.meta.url))
  const hits = []
  for (const entry of readdirSync(src, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.(?:[cm]?js|jsx)$/.test(entry.name) || /\.(?:test|spec)\./.test(entry.name)) continue
    const path = join(entry.parentPath, entry.name)
    const source = readFileSync(path, 'utf8')
    if (!source.includes('<')) continue
    for (const line of smallControls(source)) hits.push(`${relative(src, path).replaceAll('\\', '/')}:${line}`)
  }
  assert.equal(hits.length, 0, hits.join('\n'))
})
