import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseNarration } from '../scripts/lib/narration-model.mjs'
import { lintParsed, narrationStyleRules } from '../scripts/lint-narration.mjs'
import { episodeLanguage, loadLanguagePack } from '../scripts/lib/language.mjs'

test('English and unknown languages do not inherit Vietnamese house rules or letter readings', t => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'language-pack-'))
  t.after(() => fs.rmSync(data, { recursive: true, force: true }))
  const project = path.join(data, 'projects', 'series')
  const root = path.join(project, 'episodes', 'episode')
  fs.mkdirSync(root, { recursive: true })
  fs.writeFileSync(path.join(project, 'project.json'), JSON.stringify({ language: 'en' }))
  const prose = 'Mình hứa hai điều. Đây là **đáp án**. Vạch trừ hai.'
  assert.equal(episodeLanguage(root), 'en')
  assert.deepEqual(narrationStyleRules(root), [])
  const parsed = parseNarration(prose)
  assert.deepEqual(lintParsed(parsed, { language: episodeLanguage(root) }).errors, [])
  assert.ok(lintParsed(parsed, { language: 'vi' }).errors.some(error => error.includes('meta-promise')))
  assert.equal(loadLanguagePack('unknown').id, 'neutral')
  const document = { segments: [{ id: 'one', text: 'n plus b' }] }
  assert.deepEqual(loadLanguagePack('en').spellLetters(document), { document, changed: [] })
})
