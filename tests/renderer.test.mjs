import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { createEngine, guardMemory } from '../scripts/lib/render/engine.mjs'
import { selectEncoder, encoderArgs } from '../scripts/lib/render/encoder.mjs'

const require = createRequire(import.meta.url)
function installed(name) {
  try { require.resolve(name); return true } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') return false
    throw error
  }
}
const hasSkia = installed('skia-canvas')
const hasMathJax = installed('@mathjax/src/js/mathjax.js')

function pixels(ctx, width, height) {
  return Buffer.from(ctx.getImageData(0, 0, width, height).data)
}

test('RAM guard accepts the threshold and rejects insufficient or invalid limits', () => {
  assert.deepEqual(guardMemory(64, 64 * 1048576), { availableMiB: 64, minFreeMiB: 64 })
  assert.throws(() => guardMemory(64, 63 * 1048576), /insufficient.*RAM/i)
  assert.throws(() => guardMemory(-1, 1048576), /non-negative/i)
})

test('engine selection defaults to CPU and rejects unknown engines', { skip: !hasSkia && 'skia-canvas is not installed' }, () => {
  for (const requested of ['auto', 'cpu']) {
    const result = createEngine(64, 48, requested)
    try {
      assert.equal(result.requested, requested)
      assert.ok(requested === 'cpu' ? result.details.renderer === 'CPU' : ['CPU', 'GPU'].includes(result.details.renderer))
      assert.ok(result.reason)
    } finally { result.canvas.dispose() }
  }
  const defaultEngine = createEngine(64, 48)
  try { assert.equal(defaultEngine.details.renderer, 'CPU') } finally { defaultEngine.canvas.dispose() }
  assert.throws(() => createEngine(64, 48, 'bogus'), /unknown.*engine/i)
})

test('explicit GPU requires an actual GPU renderer rather than silently falling back', { skip: !hasSkia && 'skia-canvas is not installed' }, () => {
  let result
  try { result = createEngine(64, 48, 'gpu') } catch (error) {
    assert.match(error.message, /GPU.*(?:requested|renderer)/i)
    return
  }
  try { assert.equal(result.details.renderer, 'GPU') } finally { result.canvas.dispose() }
})

test('GPU fallback is detected and auto records CPU fallback details', () => {
  class CpuFallbackCanvas {
    engine = { renderer: 'CPU', error: 'Vulkan unavailable' }
    getContext() { return { fillRect() {}, getImageData() {} } }
    dispose() {}
  }
  const options = { Canvas: CpuFallbackCanvas }
  assert.throws(() => createEngine(64, 48, 'gpu', options), /GPU.*CPU/i)
  const auto = createEngine(64, 48, 'auto', options)
  try {
    assert.equal(auto.details.renderer, 'CPU')
    assert.match(auto.reason, /GPU.*(?:unavailable|CPU)/i)
    assert.match(JSON.stringify(auto.gpuDetails ?? auto.details), /Vulkan unavailable/)
  } finally { auto.canvas.dispose() }
})

test('GPU initialization errors fail explicitly and auto records the error', () => {
  class FailingGpuCanvas {
    set gpu(value) { this.useGpu = value }
    get engine() { return { renderer: 'CPU' } }
    getContext() {
      if (this.useGpu) throw new Error('Vulkan initialization failed')
      return { fillRect() {}, getImageData() {} }
    }
    dispose() {}
  }
  const options = { Canvas: FailingGpuCanvas }
  assert.throws(() => createEngine(64, 48, 'gpu', options), /GPU.*Vulkan initialization failed/i)
  const auto = createEngine(64, 48, 'auto', options)
  try {
    assert.equal(auto.details.renderer, 'CPU')
    assert.match(auto.reason, /Vulkan initialization failed/)
    assert.match(String(auto.gpuError), /Vulkan initialization failed/)
  } finally { auto.canvas.dispose() }
})

test('encoder selection uses the real probe result and reports fallback', () => {
  const success = () => ({ available: true })
  const failure = () => ({ available: false, detail: 'GPU unavailable' })
  assert.equal(selectEncoder('auto', { probe: success }).encoder, 'h264_nvenc')
  const fallback = selectEncoder('auto', { probe: failure })
  assert.equal(fallback.encoder, 'libx264')
  assert.match(fallback.reason, /GPU unavailable/)
  assert.throws(() => selectEncoder('h264_nvenc', { probe: failure }), /NVENC unavailable/)
  assert.equal(selectEncoder('libx264', { probe: () => { throw new Error('must not probe') } }).encoder, 'libx264')
  assert.throws(() => selectEncoder('other'), /unknown.*encoder/i)
  const cpuArgs = encoderArgs('libx264', { threads: 2 })
  assert.equal(cpuArgs[cpuArgs.indexOf('-threads') + 1], '2')
  assert.ok(cpuArgs.includes('yuv420p'))
  assert.ok(encoderArgs('h264_nvenc').includes('h264_nvenc'))
  assert.throws(() => encoderArgs('libx264', { threads: 0 }), /threads/)
})

test('canvas and formula render deterministic pixels with a meaningful bounding box', { skip: !(hasSkia && hasMathJax) && 'skia-canvas or MathJax is not installed' }, async () => {
  const { createComponents } = await import('../scripts/lib/render/components.mjs')
  const render = () => {
    const { canvas, ctx } = createEngine(320, 120, 'cpu')
    try {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 320, 120)
      const api = createComponents(ctx)
      const box = api.formula('x^2 + y^2 = z^2', 20, 60, { size: 24, color: '#000' })
      for (const key of ['x', 'y', 'width', 'height', 'baseline']) assert.ok(Number.isFinite(box[key]), `${key}: ${box[key]}`)
      assert.ok(box.width > 0 && box.height > 0)
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 320 && box.y + box.height <= 120)
      const data = pixels(ctx, 320, 120)
      let ink = false
      for (let y = Math.floor(box.y); y < Math.ceil(box.y + box.height); y++) {
        for (let x = Math.floor(box.x); x < Math.ceil(box.x + box.width); x++) {
          const index = (y * 320 + x) * 4
          if (data[index] < 200 || data[index + 1] < 200 || data[index + 2] < 200) ink = true
        }
      }
      assert.ok(ink, 'formula bounding box should contain visible pixels')
      return { box, hash: createHash('sha256').update(data).digest('hex') }
    } finally { canvas.dispose() }
  }
  assert.deepEqual(render(), render())
})

test('cinematic finish is identical for the same frame and moves its grain between frames', { skip: !hasSkia && 'skia-canvas is not installed' }, async () => {
  const { createComponents } = await import('../scripts/lib/render/components.mjs')
  const theme = { colors: { background: '#101114', panel: '#202226', ink: '#ffffff' }, tokens: { backdrop: 'studio', light: '231,196,141', vignette: 0.5, grain: 0.3 } }
  const frame = (t) => {
    const { canvas, ctx } = createEngine(160, 90, 'cpu')
    try {
      const api = createComponents(ctx, { theme })
      api.backdrop()
      api.finish(t)
      return createHash('sha256').update(pixels(ctx, 160, 90)).digest('hex')
    } finally { canvas.dispose() }
  }
  assert.equal(frame(1), frame(1))
  assert.notEqual(frame(1), frame(1.5))
})

test('recede leaves level 0 untouched and shrinks and dims deeper levels', { skip: !hasSkia && 'skia-canvas is not installed' }, async () => {
  const { createComponents } = await import('../scripts/lib/render/components.mjs')
  const theme = { colors: { background: '#000000' }, motion: { recedeScale: 0.5, recedeBlur: 0 }, tokens: {} }
  const draw = (level) => {
    const { canvas, ctx } = createEngine(100, 100, 'cpu')
    try {
      const api = createComponents(ctx, { theme })
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 100, 100)
      const square = () => { ctx.fillStyle = '#fff'; ctx.fillRect(10, 10, 80, 80) }
      if (level == null) square(); else api.recede(level, square)
      const data = pixels(ctx, 100, 100)
      return { data, corner: data[(15 * 100 + 15) * 4], centre: data[(50 * 100 + 50) * 4] }
    } finally { canvas.dispose() }
  }
  assert.deepEqual(draw(0).data, draw().data)
  const deep = draw(1)
  assert.equal(deep.corner, 0, 'scaled to half around the centre, the square no longer reaches (15, 15)')
  assert.ok(deep.centre > 150 && deep.centre < 210, `dimmed to ~0.7: ${deep.centre}`)
})

test('boxed formula leaves its interior transparent and draws its border', { skip: !(hasSkia && hasMathJax) && 'skia-canvas or MathJax is not installed' }, async () => {
  const { drawFormula } = await import('../scripts/lib/render/formula.mjs')
  const { canvas, ctx } = createEngine(400, 250, 'cpu')
  try {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 400, 250)
    const box = drawFormula(ctx, '\\boxed{x}', 20, 20, { size: 120, color: '#000' })
    const data = pixels(ctx, 400, 250)
    const x = Math.floor(box.x + box.width * 0.15)
    const center = Math.floor(box.y + box.height / 2)
    assert.equal(data[(center * 400 + x) * 4], 255, 'box interior should remain background')
    let border = false
    for (let y = Math.floor(box.y); y < center; y++) {
      if (data[(y * 400 + x) * 4] < 100) border = true
    }
    assert.ok(border, 'box border should be ink')
  } finally { canvas.dispose() }
})

test('formula centres on x and shrinks to maxWidth', { skip: !(hasSkia && hasMathJax) && 'skia-canvas or MathJax is not installed' }, async () => {
  const { createComponents } = await import('../scripts/lib/render/components.mjs')
  const { canvas, ctx } = createEngine(640, 200, 'cpu')
  try {
    const api = createComponents(ctx)
    const natural = api.measureFormula('40^2 + 40 + 41 = 1681', { size: 60 })
    const box = api.formula('40^2 + 40 + 41 = 1681', 320, 20, { size: 60, align: 'center', maxWidth: natural.width / 2 })
    assert.ok(Math.abs(box.width - natural.width / 2) < 1, `${box.width} vs ${natural.width / 2}`)
    assert.ok(Math.abs(box.x + box.width / 2 - 320) < 1)
    const right = api.formula('x', 600, 20, { size: 60, align: 'right' })
    assert.ok(Math.abs(right.x + right.width - 600) < 1)
  } finally { canvas.dispose() }
})

test('layout check flags overlap, overflow and pane spill including crossfades', { skip: !(hasSkia && hasMathJax) && 'skia-canvas or MathJax is not installed' }, async () => {
  const { createComponents } = await import('../scripts/lib/render/components.mjs')
  const { layoutIssues } = await import('../scripts/check-layout.mjs')
  const { canvas, ctx } = createEngine(800, 400, 'cpu')
  try {
    const layout = []
    const api = createComponents(ctx, { layout })
    const issues = (paint) => { layout.length = 0; ctx.reset(); paint(); return layoutIssues(layout, 800, 400).map((issue) => issue.type).sort() }
    assert.deepEqual(issues(() => { api.text('caption', 100, 100, { size: 40 }); api.text('label', 600, 300, { size: 40 }) }), [])
    assert.deepEqual(issues(() => { api.formula('= 41^2', 100, 70, { size: 60 }); api.text('KHONG CON LA SO', 100, 100, { size: 30 }) }), ['overlap'])
    assert.deepEqual(issues(() => { ctx.globalAlpha = 0.5; api.text('old', 100, 100, { size: 40 }); api.text('new', 100, 100, { size: 40 }) }), ['overlap'])
    assert.deepEqual(issues(() => { api.formula('1681 = 41^2', 700, 100, { size: 60 }) }), ['outside-frame'])
    assert.deepEqual(issues(() => { api.pane(50, 50, 200, 100); api.text('a long caption that runs on', 70, 110, { size: 30 }) }), ['spills-out-of-pane'])
    assert.deepEqual(issues(() => { api.pane(50, 50, 400, 100); api.formula('n^2 + n + 41', 250, 70, { size: 40, align: 'center', maxWidth: 360 }) }), [])
  } finally { canvas.dispose() }
})

test('layout check catches strokes through glyphs even when split into short paths, and accepts board rings around a term', { skip: !hasSkia && 'skia-canvas is not installed' }, async () => {
  const { createComponents } = await import('../scripts/lib/render/components.mjs')
  const { layoutIssues, recordingContext } = await import('../scripts/check-layout.mjs')
  const { canvas, ctx } = createEngine(800, 400, 'cpu')
  try {
    const layout = []
    const recorder = recordingContext(ctx, layout)
    const api = createComponents(recorder.ctx, { layout })
    const issues = (paint) => { layout.length = 0; ctx.reset(); recorder.reset(); paint(); return layoutIssues(layout, 800, 400).map((issue) => issue.type).sort() }
    // A ring through the last term, drawn as twelve separate arcs (each with small bounds).
    assert.deepEqual(issues(() => {
      const row = api.board.math('(-1) × 0 = 0', 100, 200)
      const box = row.find('0', 1)
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2
      recorder.ctx.lineWidth = 2.5
      for (let i = 0; i < 12; i++) { recorder.ctx.beginPath(); recorder.ctx.arc(cx, cy, box.width * 0.45, (i * Math.PI) / 6, ((i + 1) * Math.PI) / 6); recorder.ctx.stroke() }
    }), ['over-shape'])
    assert.deepEqual(issues(() => {
      const row = api.board.math('(-1) × 0 = 0', 100, 200)
      api.board.ring(row.find('0', 1))
      api.board.underline(row)
      api.board.arrow({ x: 600, y: 80 }, row)
    }), [])
  } finally { canvas.dispose() }
})

test('formulaRow puts terms on one baseline, left to right, and returns their boxes', { skip: !(hasSkia && hasMathJax) && 'skia-canvas or MathJax is not installed' }, async () => {
  const { createComponents } = await import('../scripts/lib/render/components.mjs')
  const { canvas, ctx } = createEngine(900, 200, 'cpu')
  try {
    const api = createComponents(ctx)
    const row = api.formulaRow(['a^3', '-a^2b', '+ab^2', '-b^3'], 450, 120, { size: 48, align: 'center' })
    assert.equal(row.parts.length, 4)
    for (const part of row.parts) assert.ok(Math.abs(part.baseline - 120) < 0.5, `baseline ${part.baseline}`)
    for (let i = 1; i < row.parts.length; i++) assert.ok(row.parts[i].x >= row.parts[i - 1].x + row.parts[i - 1].width, 'terms must not overlap')
    assert.ok(Math.abs(row.x + row.width / 2 - 450) < 1)
  } finally { canvas.dispose() }
})

test('TeX board math sets plain words at their drawn width, diacritics or not', { skip: !(hasSkia && hasMathJax) && 'skia-canvas or MathJax is not installed' }, async () => {
  const { createBoard } = await import('../scripts/lib/render/board.mjs')
  const { canvas, ctx } = createEngine(1920, 1080, 'cpu')
  try {
    const board = createBoard(ctx, { theme: { tokens: { mathEngine: 'tex' } }, record: () => {}, frame: { width: 1920, height: 1080 } })
    const plain = board.math('tai san', 100, 200, { size: 60 }).width
    const accented = board.math('tài sản', 100, 400, { size: 60 }).width
    assert.ok(Math.abs(accented - plain) / plain < 0.1, `tài sản ${accented} vs tai san ${plain}`)
  } finally { canvas.dispose() }
})
