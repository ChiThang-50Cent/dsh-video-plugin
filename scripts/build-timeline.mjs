#!/usr/bin/env node
/**
 * Build timeline.json from the storyboard and the measured audio, so scene
 * timing is never hand-computed.
 *
 * Usage:
 *   node scripts/build-timeline.mjs <episode-dir> [--fps 30] [--tail 0.8] [--gap 0.35] [--scene-gap 0.8] [--json]
 *
 * Every storyboard scene lists its `narrationSegments`; taken in storyboard
 * order they must cover the audio manifest chunks exactly, in manifest order.
 * Between two segments the renderer plays `--gap` seconds of added silence
 * (`--scene-gap` when the next segment opens a new scene), on top of the quiet
 * edges of the clips, so paragraphs breathe; a scene's `pauseAfter`
 * `{ "<segment-id>": seconds }` overrides the pause after one of its segments
 * (a beat to let a result sink in). `audio.segments[]` records where each clip
 * starts. A scene runs from its first segment's start to the next scene's
 * first segment, so it holds through the pause; the last scene runs `--tail`
 * seconds past the audio. Starts and durations are whole frames divided by
 * fps, so scenes are contiguous by construction. Each scene's `keyframes` are
 * the start times of its segments after the first, relative to the scene: the
 * beats a scene animates on. `pacing: { gapSec, sceneGapSec }` in
 * production.json, else the series project.json, sets the default gaps for a
 * series (scripts/lib/pacing.mjs); the flags override both. Silent and text-only
 * episodes are timed in the storyboard; this tool is for narrated audio.
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolvePacing } from './lib/pacing.mjs'

const USAGE = 'Usage: node scripts/build-timeline.mjs <episode-dir> [--fps 30] [--tail 0.8] [--gap 0.35] [--scene-gap 0.8] [--json]'

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))

export function buildTimeline(episodeDir, options = {}) {
  const root = path.resolve(episodeDir)
  const pacing = resolvePacing(root)
  const fps = options.fps ?? 30
  const tail = options.tail ?? 0.8
  const gap = options.gap ?? pacing.gapSec
  const sceneGap = options.sceneGap ?? pacing.sceneGapSec
  if (!Number.isInteger(fps) || fps <= 0) throw new Error('--fps must be a positive integer')
  if (!(tail >= 0)) throw new Error('--tail must be zero or more seconds')
  if (!(gap >= 0) || !(sceneGap >= 0)) throw new Error('--gap and --scene-gap must be zero or more seconds')
  const storyboard = readJson(path.join(root, 'storyboard.json'))
  const audio = readJson(path.join(root, 'audio', 'manifest.json'))
  if (audio.stale === true) throw new Error('audio/manifest.json is stale; synthesize and measure the audio first')
  const chunks = Array.isArray(audio.chunks) ? audio.chunks : []
  if (chunks.length === 0) throw new Error('audio/manifest.json has no measured chunks')
  const order = chunks.map((chunk, index) => {
    const id = chunk.segmentId ?? chunk.id
    if (!Number.isFinite(chunk.durationSec) || chunk.durationSec <= 0) throw new Error(`audio chunk ${id ?? index + 1} has no measured durationSec`)
    return { id, durationSec: chunk.durationSec }
  })
  const scenes = Array.isArray(storyboard.scenes) ? storyboard.scenes : []
  if (scenes.length === 0) throw new Error('storyboard.json has no scenes')
  const previous = fs.existsSync(path.join(root, 'timeline.json')) ? readJson(path.join(root, 'timeline.json')) : {}

  let next = 0
  let audioEnd = 0
  const firstStarts = []
  const segmentStarts = []
  const placed = []
  for (const scene of scenes) {
    if (typeof scene.source !== 'string' || !scene.source.endsWith('.mjs')) throw new Error(`storyboard scene ${scene.id} needs an episode-relative .mjs source`)
    const segments = scene.narrationSegments
    if (!Array.isArray(segments) || segments.length === 0) throw new Error(`storyboard scene ${scene.id} lists no narrationSegments`)
    const pauses = scene.pauseAfter ?? {}
    for (const [id, seconds] of Object.entries(pauses)) {
      if (!segments.includes(id)) throw new Error(`storyboard scene ${scene.id} pauseAfter names ${id}, which is not one of its narrationSegments`)
      if (!(Number.isFinite(seconds) && seconds >= 0 && seconds <= 5)) throw new Error(`storyboard scene ${scene.id} pauseAfter ${id} must be 0 to 5 seconds`)
    }
    const starts = []
    for (const [segmentIndex, id] of segments.entries()) {
      const chunk = order[next]
      if (!chunk) throw new Error(`storyboard scene ${scene.id} uses ${id}, but the audio manifest has no chunks left`)
      if (chunk.id !== id) throw new Error(`storyboard scene ${scene.id} uses ${id} where the audio manifest plays ${chunk.id}; scenes must take segments in manifest order`)
      if (placed.length > 0) {
        const before = placed[placed.length - 1]
        audioEnd = Number((audioEnd + (before.pauseAfter ?? (segmentIndex === 0 ? sceneGap : gap))).toFixed(3))
      }
      starts.push(audioEnd)
      placed.push({ id, startSec: audioEnd, pauseAfter: pauses[id] })
      audioEnd += chunk.durationSec
      next += 1
    }
    firstStarts.push(starts[0])
    segmentStarts.push(starts)
  }
  if (next !== order.length) throw new Error(`audio segments ${order.slice(next).map((chunk) => chunk.id).join(', ')} belong to no storyboard scene`)
  const ends = firstStarts.slice(1).map((start) => Math.round(start * fps))
  ends.push(Math.ceil((audioEnd + tail) * fps))

  let startFrame = 0
  const timed = scenes.map((scene, index) => {
    const endFrame = ends[index]
    if (endFrame <= startFrame) throw new Error(`scene ${scene.id} is shorter than one frame`)
    const startSec = startFrame / fps
    const durationSec = (endFrame - startFrame) / fps
    startFrame = endFrame
    const keyframes = segmentStarts[index].slice(1).map((time) => Number((time - startSec).toFixed(3)))
    return { id: scene.id, source: scene.source, startSec, durationSec, narrationSegments: [...scene.narrationSegments], keyframes }
  })
  return {
    schemaVersion: 1,
    durationSec: startFrame / fps,
    fps,
    ...(audio.narrationSha256 ? { narrationSha256: audio.narrationSha256 } : {}),
    ...(previous.finalOutput ? { finalOutput: previous.finalOutput } : {}),
    audio: { gapSec: gap, sceneGapSec: sceneGap, segments: placed.map(({ id, startSec }) => ({ id, startSec })) },
    scenes: timed,
  }
}

function parseArgs(argv) {
  const args = { json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    const need = () => {
      const next = argv[index + 1]
      if (next === undefined) throw new Error(`${value} needs a value`)
      index += 1
      return Number(next)
    }
    if (value === '--json') args.json = true
    else if (value === '--fps') args.fps = need()
    else if (value === '--tail') args.tail = need()
    else if (value === '--gap') args.gap = need()
    else if (value === '--scene-gap') args.sceneGap = need()
    else if (value.startsWith('--') || args.episode) throw new Error(`unexpected argument: ${value}`)
    else args.episode = value
  }
  if (!args.episode) throw new Error('give the episode directory')
  return args
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const args = parseArgs(process.argv.slice(2))
    const timeline = buildTimeline(args.episode, args)
    fs.writeFileSync(path.join(path.resolve(args.episode), 'timeline.json'), `${JSON.stringify(timeline, null, 2)}\n`)
    if (args.json) console.log(JSON.stringify(timeline, null, 2))
    else {
      console.log(`timeline.json: ${timeline.scenes.length} scenes, ${timeline.durationSec.toFixed(3)} s at ${timeline.fps} fps`)
      for (const scene of timeline.scenes) console.log(`  ${scene.id} ${scene.startSec.toFixed(3)} + ${scene.durationSec.toFixed(3)} s`)
    }
  } catch (error) {
    console.error(`build-timeline: ${error.message}\n${USAGE}`)
    process.exitCode = 1
  }
}
