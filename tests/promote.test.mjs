import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { promoteScene } from '../scripts/promote-scene.mjs'

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'video-studio-promote-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const episode = path.join(root, 'projects', 'demo', 'episodes', 'ep-001')
  fs.mkdirSync(path.join(episode, 'scenes'), { recursive: true })
  fs.mkdirSync(path.join(episode, 'qa'), { recursive: true })
  fs.writeFileSync(path.join(episode, 'scenes', 's01.mjs'), 'export const meta = { id: "s01", width: 160, height: 90, fps: 10, durationSec: 2 }; export function draw(ctx) { ctx.fillRect(0, 0, 10, 10) }\n')
  fs.writeFileSync(path.join(episode, 'production.json'), JSON.stringify({ mode: 'silent' }))
  fs.writeFileSync(path.join(episode, 'storyboard.json'), JSON.stringify({ scenes: [{ id: 's01', source: 'scenes/s01.mjs', beat: 'title' }] }))
  fs.writeFileSync(path.join(episode, 'timeline.json'), JSON.stringify({ scenes: [{ id: 's01', durationSec: 2 }] }))
  fs.writeFileSync(path.join(episode, 'preview.png'), 'PNGDATA')
  fs.writeFileSync(path.join(episode, 'qa', 's01.json'), JSON.stringify([{ id: 's01', issues: [], warnings: [] }]))
  return { root, episode, files: { scene: path.join(episode, 'scenes', 's01.mjs'), preview: path.join(episode, 'preview.png'), qa: path.join(episode, 'qa', 's01.json') } }
}

test('the first scene promotes successfully into an empty library', (t) => {
  const { root, files } = setup(t)
  const result = promoteScene({
    id: 'intro-template', scene: files.scene, preview: files.preview, qa: files.qa,
    backend: 'browser', version: 2, tags: 'intro,title', purpose: 'Opening title card', beat: 'title', dataRoot: root,
  })
  assert.equal(result.ok, true, result.errors.join('\n'))
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'library', 'catalog.json'), 'utf8'))
  assert.equal(catalog.entries.length, 1)
  const entry = catalog.entries[0]
  assert.equal(entry.id, 'intro-template')
  assert.equal(entry.sourceSceneId, 's01')
  assert.equal(entry.templateVersion, 2)
  assert.equal(entry.backend, 'browser')
  assert.equal(entry.qaStatus, 'PASS')
  assert.match(entry.sourceSha256, /^[a-f0-9]{64}$/)
  assert.match(entry.previewSha256, /^[a-f0-9]{64}$/)
  assert.match(entry.qaSha256, /^[a-f0-9]{64}$/)
  assert.ok(fs.existsSync(path.join(root, entry.sourcePath)))
  assert.ok(fs.existsSync(path.join(root, entry.preview)))
  assert.ok(fs.existsSync(path.join(root, entry.qaReportPath)))
  assert.equal(entry.beat, 'title')
  assert.equal(entry.visualStyle, 'default')
  assert.ok(fs.existsSync(path.join(root, entry.golden)))
  assert.equal(entry.backendCompatibility.renderer, 'browser')
})

test('invalid or contradictory QA is rejected without touching the catalog', (t) => {
  const { root, episode, files } = setup(t)
  fs.mkdirSync(path.join(root, 'library'), { recursive: true })
  const catalogPath = path.join(root, 'library', 'catalog.json')
  fs.writeFileSync(catalogPath, JSON.stringify({ schemaVersion: 1, entries: [] }, null, 2))
  const before = fs.readFileSync(catalogPath, 'utf8')
  const badQa = path.join(episode, 'qa', 'bad.json')
  fs.writeFileSync(badQa, JSON.stringify({ status: 'PASS', result: 'FAIL', blockers: ['clip'] }))
  const result = promoteScene({ id: 'bad-template', scene: files.scene, preview: files.preview, qa: badQa, beat: 'title', dataRoot: root })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /contradictory|non-empty blockers|not PASS/)
  assert.equal(fs.readFileSync(catalogPath, 'utf8'), before)
  assert.equal(fs.existsSync(path.join(root, 'library', 'scenes', 'bad-template')), false)
})

test('duplicate ids are rejected and the catalog stays byte-identical', (t) => {
  const { root, files } = setup(t)
  const first = promoteScene({ id: 'intro-template', scene: files.scene, preview: files.preview, qa: files.qa, beat: 'title', dataRoot: root })
  assert.equal(first.ok, true, first.errors.join('\n'))
  const catalogPath = path.join(root, 'library', 'catalog.json')
  const before = fs.readFileSync(catalogPath, 'utf8')
  const second = promoteScene({ id: 'intro-template', scene: files.scene, preview: files.preview, qa: files.qa, beat: 'title', dataRoot: root })
  assert.equal(second.ok, false)
  assert.match(second.errors.join('\n'), /already exists|refusing to overwrite/)
  assert.equal(fs.readFileSync(catalogPath, 'utf8'), before)
})

test('inputs outside projects or with the wrong shape are rejected', (t) => {
  const { root } = setup(t)
  const outside = path.join(root, 'outside.mjs')
  fs.writeFileSync(outside, 'x')
  const result = promoteScene({ id: 'outside-template', scene: outside, preview: outside, qa: outside, beat: 'title', dataRoot: root })
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /inside .*projects/)
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'library', 'catalog.json'), 'utf8'))
  assert.equal(catalog.entries.length, 0)
})

test('promotion rejects warnings and imports outside the scene directory', (t) => {
  const { root, files } = setup(t)
  fs.writeFileSync(files.qa, JSON.stringify([{ id: 's01', issues: [], warnings: [{ type: 'static-hold' }] }]))
  assert.equal(promoteScene({ id: 'warning-scene', scene: files.scene, preview: files.preview, qa: files.qa, beat: 'title', dataRoot: root }).ok, false)
  fs.writeFileSync(files.qa, JSON.stringify([{ id: 's01', issues: [], warnings: [] }]))
  fs.writeFileSync(files.scene, 'import "../outside.mjs"\n')
  assert.equal(promoteScene({ id: 'escape-scene', scene: files.scene, preview: files.preview, qa: files.qa, beat: 'title', dataRoot: root }).ok, false)
})

test('silent and text-only promotion checks current source instead of trusting stale QA', (t) => {
  for (const mode of ['silent', 'text-only']) {
    const { root, episode, files } = setup(t)
    fs.writeFileSync(path.join(episode, 'production.json'), JSON.stringify({ mode }))
    fs.writeFileSync(files.scene, `export const meta = { id: 's01', width: 160, height: 90, fps: 10, durationSec: 2 }; export function draw(ctx, t, api) { api.text('first', 20, 50, { size: 20 }); api.text('second', 20, 50, { size: 20 }) }`)
    const result = promoteScene({ id: 'stale-report', scene: files.scene, preview: files.preview, qa: files.qa, beat: 'title', dataRoot: root })
    assert.equal(result.ok, false)
    assert.match(result.errors.join('\n'), /current scene requires check-layout/)
    assert.equal(fs.existsSync(path.join(root, 'library', 'scenes', 'stale-report')), false)
  }
})

test('golden render failure removes staging and releases the catalog lock', (t) => {
  const { root, files } = setup(t)
  fs.writeFileSync(files.scene, `export const meta = { id: 's01', width: 160, height: 90, fps: 10, durationSec: 2 }; export function draw(ctx) { if (process.argv[1].includes('render-scene')) throw new Error('render failure'); ctx.fillRect(0, 0, 10, 10) }`)
  assert.throws(() => promoteScene({ id: 'failed-render', scene: files.scene, preview: files.preview, qa: files.qa, beat: 'title', dataRoot: root }), /golden render failed/)
  assert.equal(fs.existsSync(path.join(root, 'library', '.staging', 'failed-render')), false)
  assert.equal(fs.existsSync(path.join(root, 'library', '.catalog.lock')), false)
  assert.equal(fs.existsSync(path.join(root, 'library', 'scenes', 'failed-render')), false)
})

test('promotion copies transitive imports and requires a matching beat', t => {
  const { root, episode, files } = setup(t)
  const scenes = path.join(episode, 'scenes')
  fs.mkdirSync(path.join(scenes, 'parts'))
  fs.writeFileSync(path.join(scenes, 'parts', 'shape.mjs'), 'export { side } from "./value.mjs"\n')
  fs.writeFileSync(path.join(scenes, 'parts', 'value.mjs'), 'export const side = 10\n')
  fs.writeFileSync(files.scene, 'import { side } from "./parts/shape.mjs"; export const meta = { id: "s01", width: 160, height: 90, fps: 10, durationSec: 2 }; export function draw(ctx) { ctx.fillRect(0, 0, side, side) }\n')
  const options = { scene: files.scene, preview: files.preview, qa: files.qa, dataRoot: root }
  assert.equal(promoteScene({ ...options, id: 'wrong-beat', beat: 'build' }).ok, false)
  const result = promoteScene({ ...options, id: 'import-example', beat: 'title' })
  assert.equal(result.ok, true, result.errors.join('\n'))
  assert.ok(fs.existsSync(path.join(root, 'library/scenes/import-example/source/parts/value.mjs')))
})

test('concurrent CLI promotions retain both catalog entries', async (t) => {
  const { root, files } = setup(t)
  const cli = path.resolve('scripts/promote-scene.mjs')
  const run = (id) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, id, files.scene, files.preview, files.qa, '--beat', 'title', '--data-root', root])
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk })
    child.stderr.on('data', (chunk) => { output += chunk })
    child.on('error', reject)
    child.on('close', (status) => resolve({ status, output }))
  })
  const results = await Promise.all([run('example-one'), run('example-two')])
  for (const result of results) assert.equal(result.status, 0, result.output)
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'library', 'catalog.json'), 'utf8'))
  assert.deepEqual(catalog.entries.map((entry) => entry.id).sort(), ['example-one', 'example-two'])
})

test('concurrent promotions refuse a stale lock until manually removed', async (t) => {
  const { root, files } = setup(t)
  const library = path.join(root, 'library')
  fs.mkdirSync(library, { recursive: true })
  const lock = path.join(library, '.catalog.lock')
  const stale = JSON.stringify({ pid: 2147483647, host: os.hostname(), createdAt: new Date(0).toISOString() })
  fs.writeFileSync(lock, stale)
  const cli = path.resolve('scripts/promote-scene.mjs')
  const run = (id) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, id, files.scene, files.preview, files.qa, '--beat', 'title', '--data-root', root])
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk })
    child.stderr.on('data', (chunk) => { output += chunk })
    child.on('error', reject)
    child.on('close', (status) => resolve({ status, output }))
  })
  const refused = await Promise.all([run('example-one'), run('example-two')])
  for (const result of refused) {
    assert.notEqual(result.status, 0)
    assert.match(result.output, /remove.*lock/i)
  }
  assert.equal(fs.readFileSync(lock, 'utf8'), stale)
  fs.unlinkSync(lock)
  const results = await Promise.all([run('example-one'), run('example-two')])
  for (const result of results) assert.equal(result.status, 0, result.output)
  const catalog = JSON.parse(fs.readFileSync(path.join(library, 'catalog.json'), 'utf8'))
  assert.deepEqual(catalog.entries.map((entry) => entry.id).sort(), ['example-one', 'example-two'])
})
