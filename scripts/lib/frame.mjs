import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

// Safe margins as fractions of the frame (top/bottom of height, left/right of width).
// reels: organic Reels UI (top bar, caption block, right button column), kept symmetric so content centres on width/2.
// reels-ads: Meta's ad guidance for Stories/Reels (14% top, 35% bottom, 6% sides).
const SAFE_PRESETS = {
  none: { top: 0, bottom: 0, left: 0, right: 0 },
  reels: { top: 0.125, bottom: 0.24, left: 0.13, right: 0.13 },
  'reels-ads': { top: 0.14, bottom: 0.35, left: 0.06, right: 0.06 },
}

export function resolveFrame(episodeRoot, meta) {
  const file = episodeRoot && path.join(episodeRoot, 'production.json')
  const production = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  const source = production.frame ?? meta ?? { width: 1920, height: 1080, fps: 30 }
  const { width, height, fps } = source
  const platform = production.frame?.platform ?? 'none'
  const preset = SAFE_PRESETS[platform]
  if (!preset) throw new Error(`production.json frame.platform must be one of ${Object.keys(SAFE_PRESETS).join(', ')}`)
  const safe = production.frame?.safe ?? { top: Math.round(height * preset.top), bottom: Math.round(height * preset.bottom), left: Math.round(width * preset.left), right: Math.round(width * preset.right) }
  return { width, height, fps, platform, orientation: height > width ? 'portrait' : 'landscape', centerX: width / 2, safe }
}

export function storyboardEntrySha256(entry) {
  const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value
  return createHash('sha256').update(JSON.stringify(sorted(entry))).digest('hex')
}
