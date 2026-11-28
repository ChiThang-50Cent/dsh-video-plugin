import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveFrame, storyboardEntrySha256 } from '../scripts/lib/frame.mjs'

test('frame defaults, metadata and reels safe margins', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  assert.deepEqual(resolveFrame(root), { width: 1920, height: 1080, fps: 30, platform: 'none', orientation: 'landscape', centerX: 960, safe: { top: 0, bottom: 0, left: 0, right: 0 } })
  assert.equal(resolveFrame(root, { width: 1080, height: 1920, fps: 24 }).centerX, 540)
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ frame: { width: 1080, height: 1920, fps: 30, platform: 'reels' } }))
  assert.deepEqual(resolveFrame(root), { width: 1080, height: 1920, fps: 30, platform: 'reels', orientation: 'portrait', centerX: 540, safe: { top: 240, bottom: 461, left: 140, right: 140 } })
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ frame: { width: 1080, height: 1920, fps: 30, platform: 'reels-ads' } }))
  assert.deepEqual(resolveFrame(root).safe, { top: 269, bottom: 672, left: 65, right: 65 })
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ frame: { width: 1080, height: 1920, fps: 30, platform: 'reels', safe: { top: 200, bottom: 400, left: 100, right: 100 } } }))
  assert.deepEqual(resolveFrame(root).safe, { top: 200, bottom: 400, left: 100, right: 100 })
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ frame: { width: 1080, height: 1920, fps: 30, platform: 'tiktok' } }))
  assert.throws(() => resolveFrame(root), /frame.platform/)
})

test('storyboard hash sorts nested object keys while preserving array order', () => {
  assert.equal(storyboardEntrySha256({ b: [{ y: 2, x: 1 }], a: 0 }), storyboardEntrySha256({ a: 0, b: [{ x: 1, y: 2 }] }))
  assert.notEqual(storyboardEntrySha256({ a: [1, 2] }), storyboardEntrySha256({ a: [2, 1] }))
})
