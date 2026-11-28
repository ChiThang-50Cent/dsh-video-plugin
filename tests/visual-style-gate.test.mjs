import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { BEAT_IDS } from '../scripts/lib/beats.mjs'
import { styleState } from '../scripts/lib/style-examples.mjs'
import { checkVisualStyle } from '../scripts/check-visual-style.mjs'
import { checkLayout } from '../scripts/check-layout.mjs'
import { renderStyleExamples } from '../scripts/render-style-examples.mjs'
import { writeStyleSheet } from '../scripts/preview-visual-style.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const HEADER = '// Use when: x\n// Avoid when: x\n// Keep: x\n// Change: x\n'
// A recipe whose label comes from params; `x` moves it, so a variant can push it out of the frame.
const RECIPE = `${HEADER}export const meta = { id: 'test', width: 320, height: 180, fps: 10, durationSec: 2 }\nexport const params = { label: 'Ba con mèo đen', x: 20 }\nexport function draw(ctx, t, api) { ctx.fillRect(20, 20, 100, 100); api.tracked(api.params.label, api.params.x, 160, { size: 20 }) }\n`
const entry = (id, beats, domain, extra = {}) => ({ id, file: `${id}.mjs`, beats, domain, teaches: 'grammar', variant: { x: 30 }, ...extra })
function fixture(t) {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-style-gate-'))
  t.after(() => fs.rmSync(dataRoot, { recursive: true, force: true }))
  const dir = path.join(dataRoot, 'library/visual-styles/test-style')
  fs.mkdirSync(path.join(dir, 'examples'), { recursive: true })
  const style = JSON.parse(fs.readFileSync(path.join(root, 'library/visual-styles/default/style.json'), 'utf8'))
  style.id = 'test-style'
  fs.writeFileSync(path.join(dir, 'style.json'), JSON.stringify(style))
  fs.writeFileSync(path.join(dir, 'notes.md'), '## Frame\n\n## Type\n\n## Diagrams and data\n\n## Motion grammar\n\n## Do not\n')
  for (const id of ['test', 'other']) fs.writeFileSync(path.join(dir, `examples/${id}.mjs`), RECIPE)
  writeManifest(dir, [entry('test', BEAT_IDS, 'zoology', { cues: { a: 0 } }), entry('other', BEAT_IDS, 'cooking')])
  return { dataRoot, dir }
}
const writeManifest = (dir, examples) => fs.writeFileSync(path.join(dir, 'examples/manifest.json'), JSON.stringify({ schemaVersion: 1, examples }))

test('checker records missing coverage, narration, golden, notes and reference rights', async t => {
  const { dataRoot, dir } = fixture(t)
  fs.writeFileSync(path.join(dir, 'notes.md'), '## Frame\n')
  fs.mkdirSync(path.join(dir, 'refs'))
  writeManifest(dir, [{ id: 'test', file: 'test.mjs', beats: ['title'] }])
  const result = await checkVisualStyle('test-style', { dataRoot })
  assert.equal(result.ok, false)
  for (const text of ['beat build needs references from 2 domains (has none)', 'no narrated reference', 'no golden sheet', 'missing section: type', 'rights note', 'domain must be', 'teaches must', 'variant must']) assert.ok(result.issues.some(issue => issue.includes(text)), text)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'check.json'))), result)
  assert.equal(styleState(dir).checked, false)
})

test('a beat taught twice in one domain is thin; header, params and the variant layout are checked', async t => {
  const { dataRoot, dir } = fixture(t)
  writeManifest(dir, [entry('test', BEAT_IDS, 'zoology', { cues: { a: 0 } }), entry('other', ['title'], 'zoology', { variant: { x: 280, size: 3 } })])
  fs.writeFileSync(path.join(dir, 'examples/other.mjs'), RECIPE.replace('// Keep: x\n', ''))
  await renderStyleExamples('test-style', { dataRoot })
  const issues = (await checkVisualStyle('test-style', { dataRoot })).issues
  assert.ok(issues.includes('beat title needs references from 2 domains (has zoology)'), issues.join('\n'))
  assert.ok(issues.includes('other: header comment is missing "Keep:"'))
  assert.ok(issues.includes('other: variant overrides unknown param size'))
  assert.ok(issues.some(issue => issue.startsWith('other: variant layout outside-frame')), issues.join('\n'))
  assert.ok(!issues.some(issue => issue.startsWith('test: ')), issues.join('\n'))
})

test('an episode scene that draws a phrase from a reference is flagged; the reference itself is not', async t => {
  const { dataRoot, dir } = fixture(t)
  const scene = path.join(dataRoot, 'scene.mjs')
  fs.writeFileSync(scene, RECIPE.replace("'Ba con mèo đen'", "'ba con  MÈO đen'"))
  const copied = await checkLayout(scene, { visualStyle: 'test-style', dataRoot })
  assert.ok(copied.issues.some(issue => issue.type === 'copied-reference'))
  const own = await checkLayout(scene, { visualStyle: 'test-style', dataRoot, params: { label: 'Hai con chó trắng' } })
  assert.ok(!own.issues.some(issue => issue.type === 'copied-reference'))
  const reference = await checkLayout(path.join(dir, 'examples/test.mjs'), { visualStyle: 'test-style', dataRoot })
  assert.ok(!reference.issues.some(issue => issue.type === 'copied-reference'))
})

test('renders golden snapshots and reports staleness after source changes', async t => {
  const { dataRoot, dir } = fixture(t)
  assert.deepEqual(await renderStyleExamples('test-style', { dataRoot, only: ['test'] }), ['test'])
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'examples/manifest.json')))
  assert.equal(manifest.examples[0].golden.frames.length, 6)
  assert.ok(fs.existsSync(path.join(dir, 'examples/test.png')))
  fs.appendFileSync(path.join(dir, 'examples/test.mjs'), '\n// changed\n')
  const result = await checkVisualStyle('test-style', { dataRoot })
  assert.ok(result.issues.some(issue => issue.includes('scene changed since its golden sheet')))
})

test('golden freshness binds cue values and frame times', async t => {
  const { dataRoot, dir } = fixture(t)
  await renderStyleExamples('test-style', { dataRoot, only: ['test'] })
  const { readStyleExamples, goldenProblem } = await import('../scripts/lib/style-examples.mjs')
  const { resolveVisualStyle } = await import('../scripts/lib/render/theme.mjs')
  const hash = resolveVisualStyle({ id: 'test-style', dataRoot }).sha256
  const manifestPath = path.join(dir, 'examples/manifest.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath))
  const problem = () => goldenProblem(readStyleExamples(dir).entries[0], hash)
  assert.equal(problem(), null)
  manifest.examples[0].cues.a = 0.5
  fs.writeFileSync(manifestPath, JSON.stringify(manifest))
  assert.match(problem(), /render inputs changed/)
  manifest.examples[0].cues.a = 0
  manifest.examples[0].golden.frames[0] = 0.2
  fs.writeFileSync(manifestPath, JSON.stringify(manifest))
  assert.match(problem(), /render inputs changed/)
})

test('preview writes a beat sheet without changing package identity and refuses non-TTY approval', t => {
  const { dataRoot, dir } = fixture(t)
  const before = styleState(dir).packageSha256
  const sheet = writeStyleSheet(dir)
  assert.equal(styleState(dir).packageSha256, before)
  const text = fs.readFileSync(sheet, 'utf8')
  for (const beat of BEAT_IDS) assert.ok(text.includes(`| ${beat} |`))
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/preview-visual-style.mjs'), 'test-style', '--data-root', dataRoot, '--approve'], { encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /interactive terminal/)
  assert.equal(fs.existsSync(path.join(dir, 'approval.json')), false)
})

test('checks and approvals bind to current package bytes', t => {
  const { dir } = fixture(t)
  const packageSha256 = styleState(dir).packageSha256
  fs.writeFileSync(path.join(dir, 'check.json'), JSON.stringify({ schemaVersion: 1, packageSha256, ok: true, issues: [] }))
  fs.writeFileSync(path.join(dir, 'approval.json'), JSON.stringify({ schemaVersion: 1, packageSha256, by: 'user' }))
  assert.equal(styleState(dir).approved, true)
  fs.appendFileSync(path.join(dir, 'notes.md'), '\nChanged.\n')
  assert.equal(styleState(dir).checked, false)
  assert.equal(styleState(dir).approved, false)
})

test('invalid style is recorded in the check receipt', async t => {
  const { dataRoot, dir } = fixture(t)
  fs.writeFileSync(path.join(dir, 'style.json'), '{')
  const result = await checkVisualStyle('test-style', { dataRoot })
  assert.equal(result.ok, false)
  assert.ok(result.issues.some(issue => issue.includes('visual style')))
})
