import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveFrame } from '../scripts/lib/frame.mjs'
import { createComponents } from '../scripts/lib/render/components.mjs'

for (const [platform, width, height] of [['reels', 1080, 1920], ['none', 1920, 1080]]) {
  test(`grid and compositions fit ${platform} safe area`, t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'anchor-grid-'))
    t.after(() => fs.rmSync(root, { recursive: true, force: true }))
    fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ frame: { width, height, fps: 30, platform } }))
    const frame = resolveFrame(root, { width, height, fps: 30 })
    const api = createComponents({ canvas: { width, height } }, { frame })
    const inside = box => {
      assert.ok(box.x >= frame.safe.left && box.y >= frame.safe.top)
      assert.ok(box.x + box.width <= width - frame.safe.right + 1e-9)
      assert.ok(box.y + box.height <= height - frame.safe.bottom + 1e-9)
    }
    assert.equal(api.grid.length, 6)
    for (const row of api.grid) { assert.equal(row.length, 6); row.forEach(inside) }
    const centre = api.anchor(2, 0, { span: { cols: 2 } })
    assert.equal(centre.x + centre.width / 2, width / 2)
    for (const composition of Object.values(api.layouts)) Object.values(composition()).forEach(inside)
    assert.deepEqual(api.anchor(0, 0), api.grid[0][0])
    assert.throws(() => api.anchor(5, 0, { span: { cols: 2 } }), RangeError)
    assert.throws(() => api.anchor(0.5, 0), RangeError)
  })
}
