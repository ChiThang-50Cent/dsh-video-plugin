#!/usr/bin/env node
import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import { Canvas } from 'skia-canvas'
import { createEngine, guardMemory } from './lib/render/engine.mjs'
import { selectEncoder, encoderArgs } from './lib/render/encoder.mjs'
import { createComponents } from './lib/render/components.mjs'
import { writeReport } from './lib/render/report.mjs'
import { findEpisodeRoot, loadTheme, resolveVisualStyle } from './lib/render/theme.mjs'
import { sha256FileStream } from './lib/narration-model.mjs'
import { sceneCueContext } from './lib/render/cues.mjs'
import { resolveFrame } from './lib/frame.mjs'
import { CUE_LATE_SEC } from './lib/visual-cues.mjs'
import { recordingContext } from './check-layout.mjs'

function validateMeta(meta) {
  if (!meta || typeof meta.id !== 'string' || !meta.id.trim()) throw new Error('scene meta.id must be a non-empty string')
  for (const key of ['width', 'height', 'fps', 'durationSec']) {
    if (!Number.isFinite(meta[key]) || meta[key] <= 0) throw new Error(`scene meta.${key} must be positive and finite`)
  }
  if (!Number.isSafeInteger(meta.width) || !Number.isSafeInteger(meta.height)) throw new Error('scene width and height must be positive integers')
}

function startEncoder(args, encoder, timeoutMs) {
  const child = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] })
  let priorityError = null
  if (encoder === 'libx264' && child.pid) {
    try { os.setPriority(child.pid, 10) } catch (error) { priorityError = error.message }
  }
  let stderr = '', spawnError, timedOut = false
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-65536) })
  child.stdin.on('error', () => {})
  child.on('error', error => { spawnError = error })
  const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL') }, timeoutMs)
  const done = new Promise(resolve => child.on('close', (code, signal) => {
    clearTimeout(timer)
    resolve({ code, signal, stderr, spawnError, timedOut })
  }))
  return { child, done, priorityError }
}

function encoderError(result) {
  return new Error(`FFmpeg ${result.timedOut ? 'timed out' : result.spawnError?.message || `failed (${result.signal || result.code})`}${result.stderr.trim() ? `: ${result.stderr.trim()}` : ''}`)
}

export async function renderScene(scenePath, options = {}) {
  const started = Date.now()
  const stageStarted = performance.now()
  const timings = { setupMs: 0, snapshotsMs: 0, drawMs: 0, pixelReadMs: 0, pipeMs: 0, encodeMs: 0, hashMs: 0 }
  const memory = guardMemory(options.minFreeMemMiB ?? 1024)
  const sceneFile = path.resolve(scenePath)
  const style = resolveVisualStyle({ episodeRoot: options.episodeDir ?? findEpisodeRoot(sceneFile), id: options.visualStyle, dataRoot: options.dataRoot })
  const theme = await loadTheme(style)
  const { meta, draw, params } = await import(pathToFileURL(sceneFile).href)
  validateMeta(meta)
  if (typeof draw !== 'function') throw new Error('scene must export draw(ctx, t, api)')
  const cues = sceneCueContext(sceneFile, meta, options)
  const snapshotsOnly = options.snapshotsOnly === true || (!options.out && options.snapshotsOnly !== false)
  const cueRows = cues?.scene?.cues ?? []
  const defaultFrames = []
  // The default sheet has one row per cue: the cue, its deadline and the end of its span, the moments a cue
  // reviewer judges (starts to read, readable by CUE_LATE_SEC, full idea shown), so the author sees every cue.
  if (snapshotsOnly && options.frames === undefined && options.frame === undefined) {
    for (const [index, cue] of cueRows.entries()) {
      const spanEnd = Math.max(cue.timeSec, (cueRows[index + 1]?.timeSec ?? meta.durationSec) - 0.2)
      for (const time of [cue.timeSec, cue.timeSec + CUE_LATE_SEC, spanEnd]) defaultFrames.push({ time: Math.max(0, Math.min(time, meta.durationSec - 1e-6)), cueIds: [cue.id] })
    }
  }
  const defaultTimes = defaultFrames.map(frame => frame.time)
  const times = options.frames ?? (options.frame !== undefined ? [options.frame] : snapshotsOnly ? (defaultTimes.length ? defaultTimes : [0, meta.durationSec * 0.25, meta.durationSec * 0.5, meta.durationSec * 0.75]) : [])
  if (!Array.isArray(times) || times.some(t => !Number.isFinite(t) || t < 0 || t >= meta.durationSec)) throw new Error('frame times must be finite and within the scene duration')
  const sheetFrames = times.map((time, i) => {
    if (times === defaultTimes) return { time, cueIds: defaultFrames[i].cueIds }
    const cue = [...cueRows].reverse().find(row => row.timeSec <= time)
    return { time, cueIds: cue ? [cue.id] : [] }
  })
  if (options.boxes !== undefined && (!Number.isFinite(options.boxes) || options.boxes < 0 || options.boxes >= meta.durationSec)) throw new Error('box time must be within the scene duration')
  options.framesDir ??= path.resolve(path.dirname(sceneFile), '..', 'work', meta.id, 'frames')
  if (snapshotsOnly && options.frame === undefined && options.boxes === undefined) options.contactSheet ??= path.join(options.framesDir, 'contact-sheet.png')
  const timeoutMs = options.timeoutMs ?? 30 * 60 * 1000
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) throw new Error('timeoutMs must be a positive integer')
  const engine = createEngine(meta.width, meta.height, options.engine ?? 'cpu')
  let sheet, proc
  try {
    const { canvas, ctx } = engine
    if (options.boxes !== undefined) {
      const layout = [], recorder = recordingContext(ctx, layout)
      const api = createComponents(recorder.ctx, { theme, bodyFont: options.bodyFont ?? theme.bodyFont, layout, frame: resolveFrame(options.episodeDir ?? findEpisodeRoot(sceneFile), meta), withoutShapes: recorder.withoutShapes })
      for (const key of ['text', 'tracked', 'formula', 'formulaRow', 'pane', 'backdrop', 'light', 'finish', 'highlight']) api[key] = recorder.withoutShapes(api[key])
      api.board.strike = recorder.withoutShapes(api.board.strike)
      if (cues) api.cue = cues.cue
      api.params = { ...params, ...options.params }
      draw(recorder.ctx, options.boxes, api)
      return { meta, time: options.boxes, boxes: layout }
    }
    const api = createComponents(ctx, { ...options.components, theme, bodyFont: options.bodyFont ?? theme.bodyFont, frame: resolveFrame(options.episodeDir ?? findEpisodeRoot(sceneFile), meta) })
    if (cues) api.cue = cues.cue
    api.params = { ...params, ...options.params }
    timings.setupMs = performance.now() - stageStarted
    const paint = t => {
      const start = performance.now()
      ctx.reset()
      const result = draw(ctx, t, api)
      timings.drawMs += performance.now() - start
      if (result && typeof result.then === 'function') throw new Error('scene draw must be synchronous')
    }
    const frames = []
    const snapshotsStarted = performance.now()
    if (times.length) {
      await fs.mkdir(options.framesDir, { recursive: true })
      const columns = Math.min(3, times.length), rows = Math.ceil(times.length / columns)
      const cellWidth = Math.min(meta.width, 480), cellHeight = Math.max(1, Math.round(cellWidth * meta.height / meta.width))
      if (options.contactSheet) {
        sheet = new Canvas(cellWidth * columns, cellHeight * rows, { gpu: false })
      }
      for (let i = 0; i < times.length; i++) {
        paint(times[i])
        if (options.frame !== undefined || options.frames !== undefined) {
          const filename = path.resolve(options.framesDir, `frame-${String(i + 1).padStart(3, '0')}.png`)
          const png = await canvas.toBuffer('png')
          await fs.writeFile(filename, png)
          frames.push({ time: times[i], path: filename, sha256: createHash('sha256').update(png).digest('hex') })
        }
        if (sheet) {
          const sheetCtx = sheet.getContext('2d')
          const x = (i % columns) * cellWidth, y = Math.floor(i / columns) * cellHeight
          sheetCtx.drawImage(canvas, x, y, cellWidth, cellHeight)
          const fontSize = Math.max(10, Math.min(16, Math.round(cellWidth / 30)))
          sheetCtx.fillStyle = 'rgba(0,0,0,0.8)'
          sheetCtx.fillRect(x, y, cellWidth, fontSize + 8)
          sheetCtx.font = `${fontSize}px sans-serif`
          sheetCtx.fillStyle = '#fff'
          sheetCtx.textBaseline = 'top'
          sheetCtx.fillText(`${times[i].toFixed(2)}s${sheetFrames[i].cueIds.length ? ` · ${sheetFrames[i].cueIds.join(', ')}` : ''}`, x + 4, y + 4, cellWidth - 8)
        }
      }
      if (sheet) {
        await fs.mkdir(path.dirname(path.resolve(options.contactSheet)), { recursive: true })
        await sheet.toFile(path.resolve(options.contactSheet))
      }
    }
    timings.snapshotsMs = performance.now() - snapshotsStarted
    let encoder = null
    let output = null
    let outputSha256 = null
    let priorityError = null
    if (!snapshotsOnly) {
      if (meta.width % 2 || meta.height % 2) throw new Error('H.264 yuv420p output requires even width and height')
      encoder = selectEncoder(options.encoder ?? 'auto')
      output = path.resolve(options.out)
      await fs.mkdir(path.dirname(output), { recursive: true })
      const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${meta.width}x${meta.height}`, '-framerate', String(meta.fps), '-i', 'pipe:0', '-an', ...encoderArgs(encoder.encoder, { threads: options.threads }), output]
      const encodeStarted = performance.now()
      proc = startEncoder(args, encoder.encoder, timeoutMs)
      priorityError = proc.priorityError
      let writeError
      try {
        const count = Math.ceil(meta.durationSec * meta.fps)
        for (let i = 0; i < count; i++) {
          paint(i / meta.fps)
          const readStarted = performance.now()
          const pixels = ctx.getImageData(0, 0, meta.width, meta.height).data
          timings.pixelReadMs += performance.now() - readStarted
          const pipeStarted = performance.now()
          await new Promise((resolve, reject) => proc.child.stdin.write(Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength), error => error ? reject(error) : resolve()))
          timings.pipeMs += performance.now() - pipeStarted
        }
        proc.child.stdin.end()
        cues?.assertUsed()
      } catch (error) {
        writeError = error
        proc.child.stdin.destroy()
        if (error.code !== 'EPIPE' && error.code !== 'ERR_STREAM_DESTROYED') proc.child.kill('SIGKILL')
      }
      const result = await proc.done
      proc = null
      if (writeError && writeError.code !== 'EPIPE' && writeError.code !== 'ERR_STREAM_DESTROYED') throw writeError
      if (result.code !== 0 || result.spawnError || result.timedOut) throw encoderError(result)
      if (writeError) throw writeError
      timings.encodeMs = performance.now() - encodeStarted
      const hashStarted = performance.now()
      outputSha256 = sha256FileStream(output)
      timings.hashMs = performance.now() - hashStarted
    }
    const report = { schemaVersion: 1, scene: sceneFile, meta, output, outputSha256, cueInputSha256: cues?.document?.inputSha256 ?? null, cueUsage: cues?.usedIds() ?? [], style: { id: style.id, sha256: style.sha256, source: style.source }, engine: { requested: engine.requested, details: engine.details, gpuDetails: engine.gpuDetails, gpuError: engine.gpuError, reason: engine.reason }, encoder, priorityError, memory, frames, contactSheet: options.contactSheet ? path.resolve(options.contactSheet) : null, sheetFrames: options.contactSheet ? sheetFrames : [], snapshotsOnly, timings, elapsedMs: Date.now() - started }
    if (output) await writeReport(`${output}.render.json`, report)
    return report
  } finally {
    if (proc) { proc.child.stdin.destroy(); proc.child.kill('SIGKILL'); await proc.done }
    sheet?.dispose()
    engine.canvas.dispose()
  }
}

function parseArgs(args) {
  const scene = args.shift()
  if (!scene || scene.startsWith('--')) throw new Error('Usage: render-scene.mjs <scene.mjs> --out <mp4> [--engine cpu|gpu|auto] [--encoder auto|h264_nvenc|libx264] [--threads n] [--visual-style id] [--body-font family] [--params json] [--frames seconds,... --frames-dir dir] [--contact-sheet png] [--min-free-mem-mib n] [--snapshots-only] [--json]')
  const options = {}
  const names = { '--out': 'out', '--engine': 'engine', '--encoder': 'encoder', '--threads': 'threads', '--visual-style': 'visualStyle', '--body-font': 'bodyFont', '--params': 'params', '--frames': 'frames', '--frame': 'frame', '--boxes': 'boxes', '--frames-dir': 'framesDir', '--contact-sheet': 'contactSheet', '--min-free-mem-mib': 'minFreeMemMiB', '--episode-dir': 'episodeDir', '--scene-id': 'sceneId' }
  while (args.length) {
    const flag = args.shift()
    if (flag === '--json') { options.json = true; continue }
    if (flag === '--snapshots-only') { options.snapshotsOnly = true; continue }
    const key = names[flag]
    if (!key || !args.length || args[0].startsWith('--')) throw new Error(`Unknown option or missing value: ${flag}`)
    const value = args.shift()
    options[key] = key === 'frames' ? value.split(',').map(item => item.trim() === '' ? NaN : Number(item)) : key === 'params' ? JSON.parse(value) : ['threads', 'minFreeMemMiB', 'frame', 'boxes'].includes(key) ? Number(value) : value
  }
  return { scene, options }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const { scene, options } = parseArgs(process.argv.slice(2))
    const report = await renderScene(scene, options)
    console.log(options.json || report.boxes ? JSON.stringify(report, null, 2) : [`Rendered ${report.meta.id}`, report.output, report.output && `${report.output}.render.json`, report.contactSheet, ...report.frames.map(frame => frame.path)].filter(Boolean).join('\n'))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
