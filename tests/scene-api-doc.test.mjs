import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const doc = read('skills/video-scene-code/api.md')

test('scene reference mentions every draw API function', () => {
  const components = read('scripts/lib/render/components.mjs')
  const returned = components.match(/return\s*\{\s*easing:\s*\{([^}]+)\},([^}]+)\}\s*;\s*\}\s*$/)
  assert.ok(returned, 'find createComponents return object')
  const members = `${returned[1]},${returned[2]}`.split(',').map(s => s.trim()).filter(Boolean)
  const renderer = read('scripts/render-scene.mjs')
  const assigned = [...renderer.matchAll(/api\.(\w+)\s*=\s*cues\.(\w+)/g)].map(match => match[1])
  assert.ok(assigned.includes('cue'), 'find renderer cue function')
  for (const name of [...members.filter(name => name !== 'theme'), ...assigned]) {
    assert.match(doc, new RegExp(`\\b${name}\\b`), `missing API function ${name}`)
  }
})

test('scene reference mentions every layout issue and warning type', () => {
  const checker = read('scripts/check-layout.mjs')
  const types = [...checker.matchAll(/\btype:\s*['"]([^'"]+)['"]/g)].map(match => match[1])
  assert.ok(types.length > 0, 'find checker types')
  for (const type of new Set(types)) assert.ok(doc.includes(`\`${type}\``), `missing layout type ${type}`)
})
