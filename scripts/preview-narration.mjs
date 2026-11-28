#!/usr/bin/env node
/**
 * Joins the synthesized narration into one file a person can listen to before any visual work,
 * with a cue sheet (start time, clip id, speech check, text) to point at a clip by time.
 *
 * Usage: node scripts/preview-narration.mjs <episode-dir> [--gap <sec>] [--paragraph-gap <sec>] [--json]
 *        node scripts/preview-narration.mjs <episode-dir> --approve [--by <name>]   (user only, interactive)
 * Writes review/narration-preview.m4a and review/narration-preview.md in the episode; --approve writes qa/approval.json.
 * Pauses default to the episode pacing (scripts/lib/pacing.mjs), the same the timeline uses: `gapSec` between
 * segments and `sceneGapSec` before a paragraph start, the storyboard's usual scene boundary.
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import readline from 'node:readline/promises'
import { approvalState, writeApproval } from './lib/approval.mjs'
import { spokenView } from './lib/spoken-view.mjs'
import { spokenLengthBudget } from './lib/duration.mjs'
import { resolvePacing } from './lib/pacing.mjs'

const USAGE = 'Usage: node scripts/preview-narration.mjs <episode-dir> [--gap <sec>] [--paragraph-gap <sec>] [--json] | <episode-dir> --approve [--by <name>]'

const readJson = (file, label) => {
  if (!fs.existsSync(file)) throw new Error(`${label} is missing: ${file}`)
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

const clock = (sec) => `${Math.floor(sec / 60)}:${(sec % 60).toFixed(1).padStart(4, '0')}`

export function previewNarration(episode, options = {}) {
  const pacing = resolvePacing(path.resolve(episode))
  const gap = options.gap ?? pacing.gapSec
  const paragraphGap = options.paragraphGap ?? pacing.sceneGapSec
  const root = path.resolve(episode)
  const segments = readJson(path.join(root, 'audio', 'segments.json'), 'audio/segments.json').segments
  const manifest = readJson(path.join(root, 'audio', 'manifest.json'), 'audio/manifest.json (run synthesize-narration first)')
  const speechFile = path.join(root, 'qa', 'speech.json')
  const speech = fs.existsSync(speechFile) ? readJson(speechFile, 'qa/speech.json').segments : []
  const chunks = new Map(manifest.chunks.map((chunk) => [chunk.id, chunk]))
  const rows = []
  let at = 0
  for (const [index, segment] of segments.entries()) {
    const chunk = chunks.get(segment.id)
    if (!chunk) throw new Error(`${segment.id} has no synthesized clip; run synthesize-narration first`)
    const file = path.join(root, chunk.path)
    const sha256 = createHash('sha256').update(fs.readFileSync(file)).digest('hex')
    if (sha256 !== chunk.sha256) throw new Error(`${chunk.path} changed after synthesis; re-run synthesize-narration`)
    const check = speech.find((row) => row.id === segment.id && row.sha256 === sha256)
    const pause = index === segments.length - 1 ? 0 : segments[index + 1].paragraphStart ? paragraphGap : gap
    rows.push({ id: segment.id, file, startSec: at, durationSec: chunk.durationSec, pauseSec: pause, speech: check ? (check.accepted ? 'ACCEPTED' : check.status) : 'UNCHECKED', text: segment.text })
    at += chunk.durationSec + pause
  }
  const outDir = path.join(root, 'review')
  fs.mkdirSync(outDir, { recursive: true })
  const audio = path.join(outDir, 'narration-preview.m4a')
  const inputs = rows.flatMap((row) => ['-i', row.file])
  const pads = rows.map((row, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=mono,apad=pad_dur=${row.pauseSec}[a${i}]`)
  const filter = `${pads.join(';')};${rows.map((_, i) => `[a${i}]`).join('')}concat=n=${rows.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[out]`
  const run = spawnSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', filter, '-map', '[out]', '-c:a', 'aac', '-b:a', '128k', audio], { encoding: 'utf8', timeout: 600_000 })
  if (run.status !== 0) throw new Error(`ffmpeg failed: ${run.stderr || run.error?.message}`)
  const flagged = rows.filter((row) => row.speech !== 'PASS' && row.speech !== 'ACCEPTED')
  const lengthBudget = spokenLengthBudget(root)
  const sheet = [
    '# Narration preview',
    '',
    `Audio: \`review/narration-preview.m4a\` (${clock(at)}). Voice: ${manifest.engine?.voicePackage ?? manifest.engine?.voice ?? 'unknown'}, tempo ${manifest.engine?.settings?.tempo ?? 1}.`,
    `Estimated spoken length: ${Math.round(lengthBudget.estimateSec)}s${lengthBudget.targetSec === null ? '' : ` / ${lengthBudget.targetSec}s target`} (${lengthBudget.paceSource}).`,
    flagged.length ? `Speech check flagged: ${flagged.map((row) => `${row.id} at ${clock(row.startSec)} (${row.speech})`).join(', ')}.` : 'Speech check: every clip PASS.',
    '',
    '| Start | Clip | Speech check | Text |',
    '|---|---|---|---|',
    ...rows.map((row) => `| ${clock(row.startSec)} | ${row.id} | ${row.speech} | ${row.text.replace(/\s+/g, ' ').replace(/\|/g, '\\|')} |`),
    '',
  ].join('\n')
  fs.writeFileSync(path.join(outDir, 'narration-preview.md'), sheet)
  return { audio, cueSheet: path.join(outDir, 'narration-preview.md'), durationSec: at, lengthBudget, flagged: flagged.map((row) => row.id), clips: rows.map(({ file, ...row }) => row) }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const value = (flag, fallback) => {
    const i = args.indexOf(flag)
    if (i === -1) return fallback
    const n = Number(args[i + 1])
    if (!Number.isFinite(n) || n < 0 || n > 5) { console.error(`${flag} must be 0..5 seconds\n${USAGE}`); process.exit(2) }
    return n
  }
  const episode = args.find((arg, i) => !arg.startsWith('--') && !['--gap', '--paragraph-gap', '--by'].includes(args[i - 1]))
  if (!episode) { console.error(USAGE); process.exit(2) }
  if (args.includes('--spoken')) {
    try {
      const root = path.resolve(episode)
      const mapFile = path.join(root, 'throughline-map.json')
      const view = spokenView(fs.readFileSync(path.join(root, 'narration.md'), 'utf8'), fs.existsSync(mapFile) ? readJson(mapFile, 'throughline-map.json') : undefined)
      view.lengthBudget = spokenLengthBudget(root)
      if (args.includes('--json')) console.log(JSON.stringify(view, null, 2))
      else {
        if (view.lengthBudget.words) console.log(`Estimated spoken length: ${Math.round(view.lengthBudget.estimateSec)}s${view.lengthBudget.targetSec === null ? '' : ` / ${view.lengthBudget.targetSec}s target`} (${view.lengthBudget.paceSource})`)
        for (const paragraph of view.paragraphs) {
          const bridge = view.bridges.find((item) => item.to === paragraph.sectionId && view.paragraphs.find((p) => p.sectionId === item.to)?.index === paragraph.index)
          if (bridge) console.log(`BRIDGE ${bridge.from} → ${bridge.to}\n  ${bridge.before}\n  ${bridge.after}`)
          // The student reports per section ID; the unheaded preamble is otherwise easy to miss.
          console.log(`¶${paragraph.index}${paragraph.sectionId ? ` [${paragraph.sectionId}]` : ''} ${paragraph.text}`)
        }
      }
    } catch (error) { console.error(error.message); process.exitCode = 1 }
    process.exit()
  }
  if (args.includes('--approve')) {
    try {
      if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Only the user may approve, in an interactive terminal, after listening to review/narration-preview.m4a.')
      const byIndex = args.indexOf('--by')
      const by = byIndex === -1 ? 'user' : args[byIndex + 1]
      if (!by?.trim() || by.startsWith('--')) throw new Error('--by requires a name')
      const root = path.resolve(episode)
      if (approvalState(root).ok) { console.log('Already approved for the current narration and audio.'); process.exit(0) }
      const input = readline.createInterface({ input: process.stdin, output: process.stdout })
      let answer
      try { answer = await input.question('Approve the current narration and voice? Type approve: ') } finally { input.close() }
      if (answer.trim() !== 'approve') throw new Error('approval cancelled')
      console.log(`Approved: ${JSON.stringify(writeApproval(root, by))}`)
    } catch (error) {
      console.error(error.message)
      process.exit(1)
    }
    process.exit(0)
  }
  try {
    const result = previewNarration(episode, { gap: value('--gap', undefined), paragraphGap: value('--paragraph-gap', undefined) })
    if (args.includes('--json')) console.log(JSON.stringify(result, null, 2))
    else console.log(`${result.audio} (${clock(result.durationSec)})\nEstimated spoken length: ${Math.round(result.lengthBudget.estimateSec)}s${result.lengthBudget.targetSec === null ? '' : ` / ${result.lengthBudget.targetSec}s target`} (${result.lengthBudget.paceSource})\n${result.cueSheet}${result.flagged.length ? `\nflagged: ${result.flagged.join(', ')}` : ''}`)
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
