import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
let hasSkia = true
try { require.resolve('skia-canvas') } catch { hasSkia = false }
const options = { skip: !hasSkia && 'skia-canvas is not installed' }

async function components(t) {
  const { createEngine } = await import('../scripts/lib/render/engine.mjs')
  const { createComponents } = await import('../scripts/lib/render/components.mjs')
  const engine = createEngine(640, 360, 'cpu')
  t.after(() => engine.canvas.dispose())
  return createComponents(engine.ctx, { theme: { colors: { structure: '#c7cdd6', accent: '#e7c48d', ink: '#f2f0ec', muted: '#8a8f98' }, tokens: {} } })
}

test('bars share a baseline, scale to max and grow left to right with progress', options, async t => {
  const api = await components(t)
  const full = api.bars([1, 2, 4], { x: 0, y: 100, width: 300, height: 200 })
  for (const bar of full) assert.equal(bar.y + bar.height, 300)
  assert.deepEqual(full.map((bar) => bar.height), [50, 100, 200])
  const half = api.bars([1, 2, 4], { x: 0, y: 100, width: 300, height: 200, progress: 0.5 })
  assert.ok(half[0].height > 0 && half[2].height === 0, 'first bar has grown, last has not started')
})

test('unitBlocks stack up from the baseline, and origin top hangs columns down to complete a rectangle', options, async t => {
  const api = await components(t)
  const up = api.unitBlocks([1, 2, 3], { x: 0, y: 300, unit: 20 })
  assert.deepEqual(up.map((column) => [column.y, column.height]), [[280, 20], [260, 40], [240, 60]])
  const down = api.unitBlocks([3, 2, 1], { x: 0, y: 160, unit: 20, origin: 'top' })
  assert.deepEqual(down.map((column) => [column.y, column.height]), [[160, 60], [160, 40], [160, 20]])
  up.forEach((column, i) => assert.equal(column.height + down[i].height, 80, 'each column pair spans n + 1 units'))
})

test('tween eases numbers, arrays and objects between endpoints', options, async t => {
  const api = await components(t)
  assert.equal(api.tween(10, 20, 0), 10)
  assert.equal(api.tween(10, 20, 1), 20)
  assert.deepEqual(api.tween([0, 100], [10, 0], 1), [10, 0])
  assert.deepEqual(api.tween({ x: 0, y: 4 }, { x: 8, y: 0 }, 0.5), { x: 4, y: 2 })
})

test('the TeX board engine finds whole terms and transform follows its steps in time', options, async t => {
  const { createEngine } = await import('../scripts/lib/render/engine.mjs')
  const { createComponents } = await import('../scripts/lib/render/components.mjs')
  const engine = createEngine(1920, 1080, 'cpu')
  t.after(() => engine.canvas.dispose())
  const b = createComponents(engine.ctx, { theme: { colors: { ink: '#f2f2f2', secondary: '#648ce8', highlight: '#e8c34a' }, tokens: { mathEngine: 'tex' } } }).board
  const expression = b.math('(-1) · (-1) = 1', 960, 540, { align: 'center', tones: { '(-1)': 'secondary' } })
  const first = expression.find('(-1)'), second = expression.find('(-1)', 1), one = expression.find('1', 2)
  assert.ok(first.x + first.width < second.x, 'the two (−1) terms are separate boxes, left to right')
  assert.ok(second.x + second.width < one.x && one.x + one.width <= expression.x + expression.width + 0.5, 'the answer is the last term')
  assert.ok(Math.abs(expression.x + expression.width / 2 - 960) < 1, 'centred on x')
  const list = [{ spec: 'x + 7 = 22', at: 1 }, { spec: 'x = 22 - 7', at: 3 }, { spec: 'x = 15', at: 5 }]
  assert.equal(b.transform(list, 0.5), null)
  const end = b.transform(list, 7)
  assert.ok(end.find('15') && !end.find('22'), 'the last step is on screen')
  const frame = b.surround(end, { buff: 20 })
  assert.ok(frame.x < end.x - 19 && frame.y + frame.height > end.y + end.height + 19, 'the frame clears the result')
})
