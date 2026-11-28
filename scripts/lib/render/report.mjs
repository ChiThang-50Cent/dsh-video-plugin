import fs from 'node:fs/promises'
import path from 'node:path'
import { runBounded } from '../bounded.mjs'

export function measureMasterStreams(file, timeoutMs = 300_000) {
  const result = runBounded('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-f', 'streamhash', '-hash', 'sha256', '-'], { timeoutMs, retries: 0 })
  if (!result.ok) throw new Error(`cannot measure master streams: ${result.timedOut ? 'timed out' : result.errorCode ?? result.stderr}`)
  const hashes = result.stdout.trim()
  if (!/^0,v,SHA256=[a-f0-9]{64}(?:\r?\n1,a,SHA256=[a-f0-9]{64})?$/i.test(hashes)) throw new Error('ffmpeg returned invalid master stream hashes')
  return hashes
}

export async function writeReport(filename, report) {
  await fs.mkdir(path.dirname(path.resolve(filename)), { recursive: true })
  await fs.writeFile(filename, `${JSON.stringify(report, null, 2)}\n`)
}
