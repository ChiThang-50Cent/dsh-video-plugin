#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline/promises'
import { storyboardApprovalState, writeStoryboardApproval } from './lib/storyboard-approval.mjs'
import { resolveFrame } from './lib/frame.mjs'

const args = process.argv.slice(2)
const episode = args.find((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--by')
if (!episode || args.some(arg => arg.startsWith('--') && !['--approve', '--by'].includes(arg)) || (args.includes('--by') && !args.includes('--approve'))) {
  console.error('Usage: node scripts/preview-storyboard.mjs <episode> [--approve [--by <name>]]')
  process.exit(2)
}
const root = path.resolve(episode)
try {
  if (args.includes('--approve')) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Only the user may approve the storyboard in an interactive terminal.')
    const index = args.indexOf('--by')
    const by = index < 0 ? 'user' : args[index + 1]
    if (!by?.trim() || by.startsWith('--')) throw new Error('--by requires a name')
    if (storyboardApprovalState(root).ok) console.log('Already approved for the current storyboard.')
    else {
      const input = readline.createInterface({ input: process.stdin, output: process.stdout })
      let answer
      try { answer = await input.question('Approve the current storyboard? Type approve: ') } finally { input.close() }
      if (answer.trim() !== 'approve') throw new Error('approval cancelled')
      console.log(`Approved: ${JSON.stringify(writeStoryboardApproval(root, by))}`)
    }
  } else {
    const storyboard = JSON.parse(fs.readFileSync(path.join(root, 'storyboard.json'), 'utf8'))
    let cues = null
    try { cues = JSON.parse(fs.readFileSync(path.join(root, 'visual-cues.json'), 'utf8')) } catch {}
    const frame = resolveFrame(root)
    const { top, bottom, left, right } = frame.safe
    const lines = ['# Storyboard preview', '', '## Frame', '', `${frame.width}×${frame.height}@${frame.fps}, ${frame.platform}`, `Safe margins px: top ${top}, bottom ${bottom}, left ${left}, right ${right}`, `Centre x = ${frame.centerX}`, '']
    for (const scene of storyboard.scenes ?? []) {
      lines.push(`## ${scene.id}`, '', `Hero: ${scene.hero ?? ''}`, '', `Visual specification: ${scene.visualSpec ?? ''}`, '')
      for (const cue of scene.cues ?? []) {
        const timed = cues?.scenes?.find(item => item.id === scene.id)?.cues?.find(item => item.id === cue.id)
        lines.push(`- ${cue.id} — time: ${timed?.timeSec ?? cue.timeSec ?? 'unresolved'} s; segment: ${cue.segmentId ?? 'none'}`, `  - Drawn change: ${cue.expectedVisual ?? ''}`, `  - On-screen text: ${JSON.stringify(cue.onScreenText ?? [])}`, `  - Draws: ${JSON.stringify(cue.draws ?? [])}${cue.build ? `; build: ${cue.build}` : ''}`)
      }
      lines.push('')
    }
    const output = path.join(root, 'review/storyboard-preview.md')
    fs.mkdirSync(path.dirname(output), { recursive: true })
    fs.writeFileSync(output, `${lines.join('\n')}\n`)
    console.log(output)
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
