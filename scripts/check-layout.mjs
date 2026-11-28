#!/usr/bin/env node
/**
 * Find frame, text overlap, text-on-shape, pane containment, legibility,
 * text-only, narration-echo, copied-reference and cue/visual synchronization
 * defects. Raw canvas text is not measured.
 *
 * Usage:
 *   node scripts/check-layout.mjs <scene.mjs>... [--every <seconds>] [--visual-style <id>] [--params <json>] [--json]
 *
 * Samples every 0.1 s by default. Foreground means alpha >= 0.15 and no
 * blur; defects lasting at least two samples are reported. Text boxes may not
 * overlap by more than 1 px. Filled shapes covering over 15% of a text box, and strokes whose path
 * runs through a text's glyphs, are reported, excluding component backgrounds, panes and highlights. Onsets separated by at most 0.5 s
 * are clustered; each cue must have an onset in [-0.3, +0.8] s (CUE_LATE_SEC)
 * and each onset cluster must contain an onset in a cue's window. These are
 * heuristic checks. Exit code 1 indicates issues; static holds and unexplained
 * onsets are warnings.
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createEngine } from './lib/render/engine.mjs'
import { createComponents } from './lib/render/components.mjs'
import { findEpisodeRoot, loadTheme, resolveVisualStyle } from './lib/render/theme.mjs'
import { sceneCueContext } from './lib/render/cues.mjs'
import { CUE_LATE_SEC, DRAW_PRIMITIVES } from './lib/visual-cues.mjs'
import { exampleForFile, readStyleExamples } from './lib/style-examples.mjs'
import { resolveFrame } from './lib/frame.mjs'
import { noteAttempt } from './lib/attempts.mjs'
import { recordIssue, waived } from './lib/issues.mjs'

const USAGE = 'Usage: node scripts/check-layout.mjs <scene.mjs>... [--every <seconds>] [--visual-style <id>] [--params <json>] [--episode-dir <episode> --scene-id <id>] [--json]'
const VISIBLE = 0.15
const OPAQUE = 0.6
const STATIC_HOLD = 8
// Minimum foreground size at 1080p: body copy (api.text) under 28 px and tracked labels under 20 px are
// unreadable on a phone.
const MIN_TEXT_PX = { body: 28, other: 20 }
// A cue fails timing when less than this share of its new visual is complete (opaque and at 90% of its size) by CUE_LATE_SEC;
// a fade or stroke that starts on time but is still faint or partial reads late.
const CUE_PRESENT_SHARE = 0.5
// Minimum weight of a text onset, as a share of the frame, so a late label still counts.
const LABEL_WEIGHT = 0.002
// Body copy with no formula or drawn shape for this long is a slide, not a picture. Headlines and labels
// alone (a title card, one hero number) are not.
const TEXT_ONLY_SEC = 6
// Drawn shapes count as a visual when together they span at least this share of the frame (a staircase of
// small unit cells counts as one drawing).
const VISUAL_AREA = 0.005
// At a narrated cue's settled frame, a smaller drawing is unlikely to carry the visual idea.
const CUE_VISUAL_AREA = 0.04
// Body copy of at least ECHO_WORDS words whose word trigrams are mostly spoken in the scene repeats the
// narration instead of showing it. A headline may restate the key phrase.
const ECHO_WORDS = 6
const ECHO_SHARE = 0.5
const EDGE = 2
// A drawn label of at least this many words identical (case and punctuation aside) to a string literal in one of
// the style's reference scenes was copied from a recipe whose content is placeholder; references teach grammar.
const COPY_WORDS = 3

const words = (value) => String(value).normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
const trigrams = (list) => list.slice(2).map((word, i) => `${list[i]} ${list[i + 1]} ${word}`)

const area = (b) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0)
const intersection = (a, b) => area({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) })
const name = (item) => item.label === null ? item.kind : `${item.kind} "${item.label.length > 40 ? `${item.label.slice(0, 37)}...` : item.label}"`
// Board math (api.board math/transform/derivation) records as text with per-term `parts` so text checks
// still apply to it, but it is a formula on screen, not words.
const isFormula = (item) => item.kind === 'formula' || (item.kind === 'text' && Array.isArray(item.parts))

/** Phrases of COPY_WORDS or more words written as string literals in the style's reference scenes. */
function referencePhrases(styleDir) {
  const phrases = new Set()
  for (const entry of readStyleExamples(styleDir).entries) {
    if (!entry.file || !fs.existsSync(entry.file)) continue
    for (const match of fs.readFileSync(entry.file, 'utf8').matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
      const list = words(match[2])
      if (list.length >= COPY_WORDS) phrases.add(list.join(' '))
    }
  }
  return phrases
}

// Only the checker uses this proxy. Path coordinates are captured at command
// time in device space, including transforms changed during path construction.
export function recordingContext(ctx, layout) {
  let bounds = null, suppressed = 0, shapeIndex = 0, inked = 0
  // Device-space segments of the current path, so a stroke is judged by where its ink runs, not its bounds.
  let segments = [], last = null, start = null
  const device = (x, y) => {
    const m = ctx.getTransform()
    return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]
  }
  const point = (x, y) => {
    const [px, py] = device(x, y)
    if (!Number.isFinite(px) || !Number.isFinite(py)) return
    if (!bounds) bounds = { x0: px, y0: py, x1: px, y1: py }
    else { bounds.x0 = Math.min(bounds.x0, px); bounds.y0 = Math.min(bounds.y0, py); bounds.x1 = Math.max(bounds.x1, px); bounds.y1 = Math.max(bounds.y1, py) }
  }
  const moveTo = (x, y) => { point(x, y); last = start = device(x, y) }
  const lineTo = (x, y) => {
    point(x, y)
    const next = device(x, y)
    if (last) segments.push([...last, ...next])
    else start = next
    last = next
  }
  const rectangle = (x, y, w, h) => {
    moveTo(x, y); lineTo(x + w, y); lineTo(x + w, y + h); lineTo(x, y + h); lineTo(x, y)
  }
  const curve = (sample, count) => { for (let i = 1; i <= count; i++) lineTo(...sample(i / count)) }
  const arc = (x, y, rx, ry, rotation, a0, a1, ccw) => {
    let sweep = a1 - a0
    if (!ccw && sweep < 0) sweep = (sweep % (2 * Math.PI)) + 2 * Math.PI
    if (ccw && sweep > 0) sweep = (sweep % (2 * Math.PI)) - 2 * Math.PI
    sweep = Math.max(-2 * Math.PI, Math.min(2 * Math.PI, sweep))
    const at = (a) => [x + rx * Math.cos(a) * Math.cos(rotation) - ry * Math.sin(a) * Math.sin(rotation), y + rx * Math.cos(a) * Math.sin(rotation) + ry * Math.sin(a) * Math.cos(rotation)]
    const first = at(a0)
    if (last) lineTo(...first); else moveTo(...first)
    curve((u) => at(a0 + sweep * u), Math.max(8, Math.ceil(Math.abs(sweep) / (Math.PI / 24))))
  }
  const record = (box, stroke = false) => {
    if (suppressed || !box) return
    const label = String(shapeIndex++)
    const m = ctx.getTransform(), scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))
    const pad = stroke ? ctx.lineWidth * scale / 2 : 0
    const b = { x0: box.x0 - pad, y0: box.y0 - pad, x1: box.x1 + pad, y1: box.y1 + pad }
    if (!area(b) || (b.x0 <= 0 && b.y0 <= 0 && b.x1 >= ctx.canvas.width && b.y1 >= ctx.canvas.height)) return
    const style = stroke ? ctx.strokeStyle : ctx.fillStyle
    const rgba = typeof style === 'string' && style.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/i)
    const alpha = ctx.globalAlpha * (rgba ? Number(rgba[1]) : style === 'transparent' ? 0 : 1)
    const source = new Error().stack?.split('\n').find(line => /(?:scenes|examples)\/.*\.mjs:\d+:\d+/.test(line))?.trim() ?? 'unknown source'
    layout.push({ kind: 'shape', label, ...b, alpha, blurred: (ctx.filter ?? 'none') !== 'none', scale, source, ...(stroke ? { stroke: { pad, segments: [...segments] } } : {}) })
  }
  const proxy = new Proxy(ctx, {
    get(target, key) {
      const value = target[key]
      if (typeof value !== 'function') return value
      return (...args) => {
        // Every visible paint counts, shapes suppressed from layout included, so a primitive's call can tell whether it drew.
        if (['fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'drawImage'].includes(key) && target.globalAlpha > 0.02) inked++
        if (key === 'beginPath') { bounds = null; segments = []; last = start = null }
        else if (key === 'rect' || key === 'roundRect') rectangle(...args)
        else if (key === 'moveTo') moveTo(...args)
        else if (key === 'lineTo') lineTo(...args)
        else if (key === 'closePath') { if (last && start) lineTo(...invert(start)) }
        else if (key === 'bezierCurveTo' || key === 'quadraticCurveTo') {
          const from = last ? invert(last) : [args[0], args[1]]
          const points = [from]
          for (let i = 0; i < args.length; i += 2) points.push([args[i], args[i + 1]])
          curve((u) => bezier(points, u), 12)
        } else if (key === 'arc') arc(args[0], args[1], args[2], args[2], 0, args[3], args[4], args[5])
        else if (key === 'ellipse') arc(...args)
        else if (key === 'fillRect' || key === 'strokeRect') {
          const saved = { bounds, segments, last, start }
          bounds = null; segments = []; last = start = null
          rectangle(...args)
          record(bounds, key === 'strokeRect')
          ;({ bounds, segments, last, start } = saved)
        } else if (key === 'fill' || key === 'stroke') record(bounds, key === 'stroke')
        return value.apply(target, args)
      }
    },
    set(target, key, value) { target[key] = value; return true },
  })
  // Path commands take user-space points; `last` is kept in device space.
  function invert([px, py]) {
    const m = ctx.getTransform(), det = m.a * m.d - m.b * m.c
    if (!det) return [px, py]
    return [(m.d * (px - m.e) - m.c * (py - m.f)) / det, (-m.b * (px - m.e) + m.a * (py - m.f)) / det]
  }
  return {
    ctx: proxy,
    inked: () => inked,
    reset() { bounds = null; shapeIndex = 0; segments = []; last = start = null },
    withoutShapes(fn) {
      return (...args) => { suppressed++; try { return fn(...args) } finally { suppressed-- } }
    },
  }
}

function bezier(points, u) {
  let list = points
  while (list.length > 1) list = list.slice(1).map((p, i) => [list[i][0] + (p[0] - list[i][0]) * u, list[i][1] + (p[1] - list[i][1]) * u])
  return list[0]
}

// Whether segment (x1, y1)-(x2, y2) passes through box b (Liang–Barsky clipping).
function segmentHitsBox([x1, y1, x2, y2], b) {
  let t0 = 0, t1 = 1
  const dx = x2 - x1, dy = y2 - y1
  for (const [p, q] of [[-dx, x1 - b.x0], [dx, b.x1 - x1], [-dy, y1 - b.y0], [dy, b.y1 - y1]]) {
    if (p === 0) { if (q < 0) return false; continue }
    const r = q / p
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r }
    else { if (r < t0) return false; if (r < t1) t1 = r }
  }
  return true
}
/** Defects in one frame's recorded boxes; each has a stable `key` for grouping across frames. */
export function layoutIssues(items, width, height, safe = { top: 0, bottom: 0, left: 0, right: 0 }) {
  const seen = new Set()
  const visible = items.filter((item) => item.alpha >= VISIBLE && !item.blurred).filter((item) => {
    const key = `${item.kind}|${item.label}|${Math.round(item.x0)}|${Math.round(item.y0)}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const texts = visible.filter((item) => item.kind === 'text' || item.kind === 'formula')
  const panes = visible.filter((item) => item.kind === 'pane')
  const shapes = visible.filter((item) => item.kind === 'shape')
  const issues = []
  for (const item of texts) {
    if (item.x0 < -EDGE || item.y0 < -EDGE || item.x1 > width + EDGE || item.y1 > height + EDGE) {
      issues.push({ key: `frame|${item.kind}|${item.label}`, type: 'outside-frame', message: `${name(item)} extends outside the ${width}x${height} frame (box ${Math.round(item.x0)},${Math.round(item.y0)} to ${Math.round(item.x1)},${Math.round(item.y1)})` })
    }
    if ((safe.top || safe.bottom || safe.left || safe.right) && (item.x0 < safe.left - EDGE || item.y0 < safe.top - EDGE || item.x1 > width - safe.right + EDGE || item.y1 > height - safe.bottom + EDGE)) {
      issues.push({ key: `safe|${item.kind}|${item.label}`, type: 'outside-safe-area', message: `${name(item)} extends into a platform safe margin` })
    }
    const cx = (item.x0 + item.x1) / 2, cy = (item.y0 + item.y1) / 2
    for (const pane of panes) {
      const holds = cx > pane.x0 && cx < pane.x1 && cy > pane.y0 && cy < pane.y1
      const inside = item.x0 >= pane.x0 - EDGE && item.y0 >= pane.y0 - EDGE && item.x1 <= pane.x1 + EDGE && item.y1 <= pane.y1 + EDGE
      if (holds && !inside) {
        issues.push({ key: `pane|${item.kind}|${item.label}|${Math.round(pane.x0)}|${Math.round(pane.y0)}`, type: 'spills-out-of-pane', message: `${name(item)} spills out of the pane at ${Math.round(pane.x0)},${Math.round(pane.y0)} ${Math.round(pane.x1 - pane.x0)}x${Math.round(pane.y1 - pane.y0)}` })
      }
    }
  }
  const solid = texts
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i], b = solid[j]
      const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
      if (w > 1 && h > 1) issues.push({ key: `overlap|${a.kind}|${a.label}|${b.kind}|${b.label}`, type: 'overlap', message: `${name(a)} overlaps ${name(b)} (${Math.round(w)}x${Math.round(h)} px); keep a gap between text boxes` })
    }
  }
  for (const text of texts) {
    // A stroke may enclose, underline or point at text, but its ink must not run through the glyphs. Judged
    // per segment, so splitting a stroke into many short paths does not hide it. Text with term boxes is judged
    // per term, so a ring around one term of an expression is fine.
    const inner = (text.parts ?? [text]).map((part) => {
      const ih = (part.y1 - part.y0) * 0.15, iw = Math.min(ih, (part.x1 - part.x0) * 0.25)
      return { x0: part.x0 + iw, y0: part.y0 + ih, x1: part.x1 - iw, y1: part.y1 - ih }
    })
    const crossing = new Map()
    for (const shape of shapes) {
      if (shape.stroke) {
        const pad = shape.stroke.pad
        const hits = inner.map((box) => ({ x0: box.x0 - pad, y0: box.y0 - pad, x1: box.x1 + pad, y1: box.y1 + pad }))
        if (shape.stroke.segments.some((segment) => hits.some((hit) => segmentHitsBox(segment, hit)))) crossing.set(shape.source ?? shape.label, shape)
        continue
      }
      const shared = intersection(text, shape) / area(text)
      if (shared > 0.15) issues.push({ key: `shape|${text.kind}|${text.label}|${shape.source ?? shape.label}|${shape.label}`, type: 'over-shape', message: `${name(text)} overlaps shape ${shape.label} (${Math.round(shared * 100)}% of the text box), bbox ${[shape.x0, shape.y0, shape.x1, shape.y1].map(Math.round).join(',')}, alpha ${shape.alpha.toFixed(2)}, ${shape.source ?? 'unknown source'}` })
    }
    for (const [source, shape] of crossing) issues.push({ key: `stroke|${text.kind}|${text.label}|${source}`, type: 'over-shape', message: `${name(text)} has a stroke running through its glyphs (${shape.source ?? 'unknown source'}); keep lines, rings and arrows clear of text (api.board.ring encloses with clearance; api.board.strike is the deliberate cross-out)` })
  }
  return issues
}

/** Draw a scene every `every` seconds and group its defects into time spans. */
export async function checkLayout(scenePath, options = {}) {
  const sceneFile = path.resolve(scenePath)
  const style = resolveVisualStyle({ episodeRoot: options.episodeDir ?? findEpisodeRoot(sceneFile), id: options.visualStyle, dataRoot: options.dataRoot })
  const theme = await loadTheme(style)
  const { meta, draw, params } = await import(pathToFileURL(sceneFile).href)
  const frame = resolveFrame(options.episodeDir ?? findEpisodeRoot(sceneFile), meta)
  const cues = sceneCueContext(sceneFile, meta, options)
  const every = options.every ?? 0.1
  if (!Number.isFinite(every) || !(every > 0)) throw new Error('--every must be a positive number of seconds')
  const engine = createEngine(meta.width, meta.height, 'cpu')
  const open = new Map()
  const spans = []
  const holds = []
  let hold = null
  const small = new Map()
  const onsets = []
  // Alpha and size of every visible item per sample, so a cue's visual is judged when it is complete, not when it starts.
  const series = new Map()
  let previous = new Set()
  const textOnly = []
  let wordsOnly = null
  const cueVisualWarnings = []
  const shown = new Map()
  const drawn = new Map()
  const minPx = (item) => (item.role === 'body' ? MIN_TEXT_PX.body : MIN_TEXT_PX.other) * Math.min(meta.width, meta.height) / 1080
  const visualArea = VISUAL_AREA * meta.width * meta.height
  let samples = 0, offCentre = 0
  // Which board primitives painted something in each sample, so a cue's declared draws can be verified.
  let frameDraws = new Map()
  const drawSamples = []
  try {
    const layout = []
    const recorder = recordingContext(engine.ctx, layout)
    const api = createComponents(recorder.ctx, { theme, bodyFont: theme.bodyFont, layout, frame, withoutShapes: recorder.withoutShapes })
    for (const key of ['text', 'tracked', 'formula', 'formulaRow', 'pane', 'backdrop', 'light', 'finish', 'highlight']) api[key] = recorder.withoutShapes(api[key])
    api.board.strike = recorder.withoutShapes(api.board.strike)
    for (const name of DRAW_PRIMITIVES) {
      const primitive = api.board[name]
      if (typeof primitive !== 'function') continue
      api.board[name] = (...args) => {
        const before = recorder.inked()
        try { return primitive(...args) } finally { if (recorder.inked() > before) frameDraws.set(name, (frameDraws.get(name) ?? 0) + 1) }
      }
    }
    if (cues) api.cue = cues.cue
    api.params = { ...params, ...options.params }
    for (let step = 0; step * every < meta.durationSec; step++) {
      const t = step * every
      layout.length = 0
      engine.ctx.reset()
      recorder.reset()
      frameDraws = new Map()
      draw(recorder.ctx, t, api)
      drawSamples.push({ t, counts: frameDraws })
      if (cues) {
        // A label already on screen appearing again elsewhere (a second "−1" in a table) is a new onset.
        const visible = layout.filter(item => item.kind !== 'pane' && item.alpha >= VISIBLE && !item.blurred)
        const count = new Map()
        const keyed = visible.map(item => { const base = `${item.kind}|${item.label}`; const n = count.get(base) ?? 0; count.set(base, n + 1); return [n ? `${base}#${n + 1}` : base, item] })
        const current = new Set(keyed.map(([key]) => key))
        for (const [key, item] of keyed) {
          if (!previous.has(key)) onsets.push({ time: t, key, item })
          const samples = series.get(key) ?? []
          // A shape around other visible items (a surround, a box) frames them; it is an accent, not the idea.
          const encloses = item.kind === 'shape' && visible.some(other => other !== item && other.x0 >= item.x0 - 1 && other.y0 >= item.y0 - 1 && other.x1 <= item.x1 + 1 && other.y1 <= item.y1 + 1 && area(other) < 0.9 * area(item))
          samples.push({ t, alpha: item.alpha, area: area(item), box: [item.x0, item.y0, item.x1, item.y1], encloses })
          series.set(key, samples)
        }
        previous = current
      }
      const signature = layout.map((item) => `${item.kind}|${item.label}|${Math.round(item.x0)}|${Math.round(item.y0)}|${Math.round(item.x1)}|${Math.round(item.y1)}|${item.alpha.toFixed(2)}`).join('\n')
      if (hold && hold.signature === signature) hold.to = t
      else holds.push(hold = { signature, from: t, to: t })
      for (const item of layout) {
        if (item.kind === 'text' && item.label && item.alpha >= VISIBLE && !drawn.has(item.label)) drawn.set(item.label, t)
        // Shrunk by recede (scale < 0.95) means pushed back on purpose; only foreground text must be readable.
        if (item.kind !== 'text' || item.blurred || item.scale < 0.95 || item.alpha < OPAQUE) continue
        if (item.role === 'body') {
          const seen = shown.get(item.label) ?? { label: item.label, from: t }
          seen.to = t
          shown.set(item.label, seen)
        }
        if (!(item.fontPx < minPx(item))) continue
        const entry = small.get(item.label) ?? { label: item.label, fontPx: item.fontPx, minPx: minPx(item), from: t, to: t }
        entry.to = t
        entry.fontPx = Math.min(entry.fontPx, item.fontPx)
        small.set(item.label, entry)
      }
      const foreground = layout.filter((item) => item.alpha >= VISIBLE && !item.blurred)
      samples++
      if (frame.orientation === 'portrait' && foreground.length) {
        const left = Math.min(...foreground.map(item => item.x0)), right = Math.max(...foreground.map(item => item.x1))
        if (Math.abs((left + right) / 2 - frame.centerX) > frame.width * 0.04) offCentre++
      }
      const hasWords = foreground.some((item) => item.kind === 'text' && item.role === 'body')
      const shapes = foreground.filter((item) => item.kind === 'shape')
      const extent = shapes.length && area({ x0: Math.min(...shapes.map((s) => s.x0)), y0: Math.min(...shapes.map((s) => s.y0)), x1: Math.max(...shapes.map((s) => s.x1)), y1: Math.max(...shapes.map((s) => s.y1)) })
      const hasVisual = foreground.some(isFormula) || extent >= visualArea
      if (hasWords && !hasVisual) {
        if (wordsOnly && wordsOnly.step === step - 1) { wordsOnly.to = t; wordsOnly.step = step }
        else textOnly.push(wordsOnly = { from: t, to: t, step })
      }
      for (const issue of layoutIssues(layout, meta.width, meta.height, frame.safe)) {
        const span = open.get(issue.key)
        if (span) { span.to = t; span.step = step; span.frames++ }
        else {
          const next = { type: issue.type, message: issue.message, from: t, to: t, step, frames: 1 }
          open.set(issue.key, next)
          spans.push(next)
        }
      }
    }
    // Sample exact cue times independently of --every; examples have no episode cue document. These extra
    // draws must not add to the last sample's primitive counts.
    frameDraws = new Map()
    if (cues?.document) for (const [index, cue] of cues.scene.cues.entries()) {
      const deadline = Math.min(cue.timeSec + CUE_LATE_SEC, meta.durationSec - 1e-6)
      layout.length = 0
      engine.ctx.reset()
      recorder.reset()
      draw(recorder.ctx, deadline, api)
      const labels = (cue.onScreenText ?? []).filter(text => typeof text === 'string' && text.trim())
      const normalize = value => String(value).normalize('NFKC').toLocaleLowerCase().replace(/[−–—]/g, '-').replace(/\s+/g, '')
      const visibleText = item => (item.kind === 'text' || item.kind === 'formula') && item.alpha >= VISIBLE && labels.some(text => normalize(item.label) === normalize(text))
      const end = Math.min(cues.scene.cues[index + 1]?.timeSec ?? Infinity, cue.timeSec + 7)
      const later = onsets.find(onset => onset.time > deadline && onset.time < end && visibleText(onset.item))
      if (labels.length && !layout.some(visibleText) && later) {
        cueVisualWarnings.push({ type: 'late-text', message: `cue "${cue.id}" has no declared text visible at ${deadline.toFixed(2)}s; first recorded text appears at ${later.time.toFixed(2)}s`, from: Number(deadline.toFixed(2)), to: Number(later.time.toFixed(2)) })
      }
      const t = cue.timeSec + 1
      if (t >= meta.durationSec) continue
      layout.length = 0
      engine.ctx.reset()
      recorder.reset()
      draw(recorder.ctx, t, api)
      const visuals = layout.filter(item => (item.kind === 'shape' || isFormula(item)) && item.alpha >= VISIBLE && !item.blurred)
      const extent = visuals.length ? area({ x0: Math.min(...visuals.map(item => item.x0)), y0: Math.min(...visuals.map(item => item.y0)), x1: Math.max(...visuals.map(item => item.x1)), y1: Math.max(...visuals.map(item => item.y1)) }) : 0
      if (extent < CUE_VISUAL_AREA * meta.width * meta.height) {
        cueVisualWarnings.push({ type: 'small-cue-visual', message: `cue "${cue.id}" has foreground shapes and formulas spanning less than 4% of the frame one second later`, from: Number(t.toFixed(2)), to: Number(t.toFixed(2)) })
      }
    }
  } finally {
    engine.canvas.dispose()
  }
  const issues = spans.filter((span) => span.to - span.from >= every - 1e-9)
    .map(({ type, message, from, to, frames }) => ({ type, message, from: Number(from.toFixed(2)), to: Number(to.toFixed(2)), frames }))
  for (const span of textOnly) {
    const end = Math.min(meta.durationSec, span.to + every)
    if (end - span.from >= TEXT_ONLY_SEC - 1e-9) issues.push({ type: 'text-only', message: `only words on screen for ${(end - span.from).toFixed(1)} s, no formula, diagram or object; show the idea instead of writing it`, from: Number(span.from.toFixed(2)), to: Number(end.toFixed(2)) })
  }
  for (const entry of small.values()) issues.push({ type: 'small-text', message: `text "${entry.label}" is ${Math.round(entry.fontPx)} px, under ${Math.round(entry.minPx)} px at this resolution; viewers will not read it`, from: Number(entry.from.toFixed(2)), to: Number(entry.to.toFixed(2)) })
  const warnings = holds.filter((span) => span.to - span.from >= STATIC_HOLD)
    .map(({ from, to }) => ({ type: 'static-hold', message: `nothing drawn changes for ${(to - from).toFixed(1)} s; if the narration moves on, advance the visual (build, highlight, transform), never add narration text or ambient motion`, from: Number(from.toFixed(2)), to: Number(to.toFixed(2)) }))
  warnings.push(...cueVisualWarnings)
  if (samples && offCentre / samples >= 0.5) warnings.push({ type: 'off-centre', message: 'foreground bounds are more than 4% of frame width from centre in at least half of samples', from: 0, to: Number(meta.durationSec.toFixed(2)) })
  if (cues) {
    const root = options.episodeDir ?? findEpisodeRoot(sceneFile)
    if (root) {
      const segmentIds = new Set(cues.scene.cues.map((cue) => cue.segmentId))
      const segments = JSON.parse(fs.readFileSync(path.join(root, 'audio', 'segments.json'), 'utf8')).segments
      const spoken = new Set(segments.filter((segment) => segmentIds.has(segment.id)).flatMap((segment) => trigrams(words(segment.text))))
      for (const entry of shown.values()) {
        const own = trigrams(words(entry.label))
        if (own.length < ECHO_WORDS - 2) continue
        const share = own.filter((gram) => spoken.has(gram)).length / own.length
        if (share >= ECHO_SHARE) issues.push({ type: 'narration-echo', message: `text "${entry.label.length > 60 ? `${entry.label.slice(0, 57)}...` : entry.label}" repeats the narration (${Math.round(share * 100)}% of its phrases are spoken); the voice already says it, so show it or cut it to a label`, from: Number(entry.from.toFixed(2)), to: Number(entry.to.toFixed(2)) })
      }
    }
    const matches = (cue, onset) => onset.time >= cue.timeSec - 0.3 - 1e-9 && onset.time <= cue.timeSec + CUE_LATE_SEC + 1e-9
    for (const [index, cue] of cues.scene.cues.entries()) {
      if (!onsets.some(onset => matches(cue, onset))) issues.push({ type: 'cue-without-visual', message: `cue "${cue.id}" has no visual onset nearby`, from: cue.timeSec, to: cue.timeSec })
      // Share of the cue's new visual complete by the deadline: opaque, full size and settled where it ends up
      // (a morph in flight is not yet readable). Only what is still on screen before the next cue counts; a
      // passing intermediate step is not the idea. Text counts at least a small label's weight, and so does a
      // frame drawn around other items, whatever its bounds.
      const until = (cues.scene.cues[index + 1]?.timeSec ?? meta.durationSec) - 0.3
      const settle = 0.01 * Math.min(meta.width, meta.height)
      const label = LABEL_WEIGHT * meta.width * meta.height
      const lastSample = Math.max(...drawSamples.filter(sample => sample.t < until).map(sample => sample.t))
      const fresh = onsets.filter(onset => onset.time >= cue.timeSec - 0.3 - 1e-9 && onset.time < until).map(onset => {
        const samples = series.get(onset.key).filter(sample => sample.t >= onset.time - 1e-9 && sample.t < until)
        const size = Math.min(Math.max(...samples.map(sample => sample.area)), meta.width * meta.height)
        const end = samples.at(-1).box
        const complete = samples.find(sample => sample.alpha >= OPAQUE && sample.area >= 0.9 * size - 1e-9 && sample.box.every((edge, i) => Math.abs(edge - end[i]) <= settle))?.t ?? Infinity
        const accent = samples.some(sample => sample.encloses)
        const persists = samples.at(-1).t >= lastSample - 1e-9
        return { complete, weight: !persists ? 0 : onset.item.kind === 'shape' ? (accent ? label : size) : Math.max(size, label) }
      })
      const total = fresh.reduce((sum, visual) => sum + visual.weight, 0)
      const present = fresh.filter(visual => visual.complete <= cue.timeSec + CUE_LATE_SEC + 1e-9).reduce((sum, visual) => sum + visual.weight, 0)
      if (cue.build !== 'sequential' && total && present / total < CUE_PRESENT_SHARE) {
        const late = fresh.map(visual => visual.complete).filter(time => time > cue.timeSec + CUE_LATE_SEC + 1e-9)
        const done = late.filter(Number.isFinite)
        const from = done.length ? Math.min(...done) : until, to = done.length ? Math.max(...done) : until
        const range = `${done.length ? `completes from ${from.toFixed(2)}s to ${to.toFixed(2)}s` : ''}${done.length && done.length < late.length ? ' or ' : ''}${done.length < late.length ? 'is never opaque at full size before the next cue' : ''}`
        issues.push({ type: 'late-cue-visual', message: `cue "${cue.id}" shows only ${Math.round(100 * present / total)}% of its new visual complete (opaque, full size) by ${CUE_LATE_SEC} s after the cue; the rest ${range}. Draw the idea at the cue, or set build: "sequential" on the cue in storyboard.json when it is meant to build up step by step`, from: Number(from.toFixed(2)), to: Number(to.toFixed(2)) })
      }
      // A declared primitive must newly appear during the cue: its paint count rises at some sample in the window.
      // A declared fade: something opaque just before the window drops to 70% of that opacity, or goes, inside it.
      const drawStart = cue.timeSec - 0.3 - 1e-9
      const drawEnd = cues.scene.cues[index + 1]?.timeSec ?? meta.durationSec
      const windowTimes = drawSamples.filter(sample => sample.t >= drawStart && sample.t < drawEnd).map(sample => sample.t)
      const fades = () => [...series.values()].some(samples => {
        const before = samples.filter(sample => sample.t < drawStart).at(-1)
        if (!before || before.alpha < OPAQUE || before.t < drawStart - every - 1e-9) return false
        return windowTimes.some(time => { const now = samples.find(sample => Math.abs(sample.t - time) < 1e-9); return !now || now.alpha <= 0.7 * before.alpha })
      })
      for (const name of cue.draws ?? []) {
        const appears = name === 'fade' ? fades() : drawSamples.some((sample, i) => sample.t >= drawStart && sample.t < drawEnd && (sample.counts.get(name) ?? 0) > (drawSamples[i - 1]?.counts.get(name) ?? 0))
        const promise = name === 'fade' ? 'nothing on screen before the cue fades or dims' : `no new api.board.${name} is drawn`
        if (!appears) issues.push({ type: 'cue-missing-draw', message: `cue "${cue.id}" declares draws "${name}" but ${promise} between ${Math.max(0, cue.timeSec - 0.3).toFixed(2)}s and ${drawEnd.toFixed(2)}s; draw what the storyboard promises, or correct the cue's draws and expectedVisual`, from: cue.timeSec, to: Number(drawEnd.toFixed(2)) })
      }
    }
    const clusters = []
    for (const onset of onsets) {
      const last = clusters[clusters.length - 1]
      if (last && onset.time - last[last.length - 1].time <= 0.5 + 1e-9) last.push(onset)
      else clusters.push([onset])
    }
    for (const cluster of clusters) {
      if (!cluster.some(onset => cues.scene.cues.some(cue => matches(cue, onset)))) {
        const from = Number(cluster[0].time.toFixed(2)), to = Number(cluster[cluster.length - 1].time.toFixed(2))
        const item = cluster[0].item
        warnings.push({ type: 'visual-without-cue', message: `visual onset cluster (${cluster[0].key}) has no nearby cue; bbox ${[item.x0, item.y0, item.x1, item.y1].map(Math.round).join(',')}, alpha ${item.alpha.toFixed(2)}, ${item.source ?? 'text/formula'}`, from, to })
      }
    }
  }
  const phrases = exampleForFile(sceneFile) ? new Set() : referencePhrases(style.dir)
  for (const [label, from] of drawn) {
    if (words(label).length >= COPY_WORDS && phrases.has(words(label).join(' '))) issues.push({ type: 'copied-reference', message: `text "${label.length > 60 ? `${label.slice(0, 57)}...` : label}" is copied from a ${style.id} reference scene; references are placeholders, so write this episode's own content`, from: Number(from.toFixed(2)), to: Number(from.toFixed(2)) })
  }
  const summary = Object.groupBy([...issues, ...warnings], item => item.type)
  return { scene: sceneFile, id: meta.id, durationSec: meta.durationSec, every, style: style.id, issues, warnings, summary: Object.fromEntries(Object.entries(summary).map(([type, entries]) => [type, entries.length])) }
}

function parseArgs(argv) {
  const args = { scenes: [], json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    const need = () => {
      const next = argv[index + 1]
      if (next === undefined) throw new Error(`${value} needs a value`)
      index += 1
      return next
    }
    if (value === '--json') args.json = true
    else if (value === '--every') args.every = Number(need())
    else if (value === '--visual-style') args.visualStyle = need()
    else if (value === '--params') args.params = JSON.parse(need())
    else if (value === '--episode-dir') args.episodeDir = need()
    else if (value === '--scene-id') args.sceneId = need()
    else if (value.startsWith('--')) throw new Error(`unexpected argument: ${value}`)
    else args.scenes.push(value)
  }
  if (args.scenes.length === 0) throw new Error('give at least one scene file')
  return args
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const args = parseArgs(process.argv.slice(2))
    const reports = []
    for (const scene of args.scenes) {
      const root = args.episodeDir ?? findEpisodeRoot(path.resolve(scene))
      const id = args.sceneId ?? (await import(pathToFileURL(path.resolve(scene)).href)).meta.id
      const report = await checkLayout(scene, args)
      if (root && report.issues.length) {
        const output = report.issues.map(issue => `${issue.type}: ${issue.message}`).sort().join('\n')
        const attempt = noteAttempt(root, { scope: `scene:${id}`, signature: output, input: fs.readFileSync(scene, 'utf8') })
        if (attempt.repeated || attempt.exhausted) {
          const quote = value => `'${String(value).replaceAll("'", "'\\''")}'`
          recordIssue(root, { stage: 'scenes and layout', gate: 'check-layout', scope: `scene:${id}`, command: [process.execPath, ...process.argv.slice(1)].map(quote).join(' '), output, attempts: attempt.attempts, reason: attempt.repeated ? 'Layout failure repeated' : 'More than five distinct layout failures' })
        }
      }
      if (root && waived(root, 'check-layout', `scene:${id}`)) {
        report.warnings.push(...report.issues)
        report.issues = []
      }
      if (root) {
        const reference = path.join(root, 'work', id, 'accepted.mjs')
        if (fs.existsSync(reference)) {
          const before = fs.readFileSync(reference, 'utf8').split('\n'), after = fs.readFileSync(scene, 'utf8').split('\n')
          const counts = new Map()
          for (const line of before) counts.set(line, (counts.get(line) ?? 0) + 1)
          let common = 0
          for (const line of after) if (counts.get(line)) { common++; counts.set(line, counts.get(line) - 1) }
          const changed = Math.max(before.length, after.length) - common
          if (changed / Math.max(before.length, after.length, 1) > 0.3) {
            report.warnings.push({ type: 'large-source-diff', message: `more than 30% of lines differ from ${reference}`, from: 0, to: 0 })
            report.summary['large-source-diff'] = 1
          }
        }
      }
      reports.push(report)
    }
    if (args.json) console.log(JSON.stringify(reports, null, 2))
    else {
      for (const report of reports) {
        console.log(`${report.id}: ${report.issues.length} issues, ${report.warnings.length} warnings`)
        for (const issue of report.issues) console.log(`  ${issue.from}-${issue.to}s ${issue.type}${issue.frames ? ` (${issue.frames} frames)` : ''}: ${issue.message}`)
        for (const warning of report.warnings) console.log(`  ${warning.from}-${warning.to}s warning ${warning.type}: ${warning.message}`)
      }
    }
    if (reports.some((report) => report.issues.length > 0)) process.exitCode = 1
  } catch (error) {
    console.error(`check-layout: ${error.message}\n${USAGE}`)
    process.exitCode = error.exitCode ?? 1
  }
}
