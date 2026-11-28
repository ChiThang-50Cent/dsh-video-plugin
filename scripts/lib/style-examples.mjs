/**
 * Reference scenes (recipes) of a visual style: `examples/manifest.json` maps each scene to the beats it
 * teaches, the subject domain of its placeholder content and a golden contact sheet rendered from it.
 * A recipe teaches grammar, never content: its content lives in `export const params` (read through
 * `api.params`) and is neutral placeholder material from its `domain`, never from an episode. A style is
 * usable for production when every beat in `BEATS` has references from at least two domains, one reference
 * is narrated (consumes `api.cue`), every golden sheet was rendered from the current scene and style,
 * `check-visual-style.mjs` passed for the current package and, unless the episode is autonomous, the user
 * approved that package.
 *
 * manifest: { schemaVersion: 1, examples: [{ id, file, beats: [beat], domain, teaches, variant: { param: value },
 *   refs?: [path], cues?: { cueId: sec }, golden: { file, frames: [sec], sourceSha256, styleSha256 } }] }
 * `variant` overrides some params for a stress render (longer labels, more or fewer items) that must also
 * lay out cleanly. `cues` stands in for an episode's resolved cues, so a narrated reference renders without
 * an episode.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { BEAT_IDS, isBeat } from './beats.mjs'

export const MANIFEST = 'examples/manifest.json'
export const CHECK_FILE = 'check.json'
export const APPROVAL_FILE = 'approval.json'
const ID = /^[a-z][a-z0-9-]{0,63}$/
/** Domains a beat's references must span, so a worker sees what they share rather than one example's content. */
export const MIN_DOMAINS_PER_BEAT = 2

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const inside = (dir, file) => file.startsWith(`${dir}${path.sep}`)
const readJson = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return undefined }
}

/** Manifest entries with absolute paths, plus every structural problem. Never throws. */
export function readStyleExamples(styleDir) {
  const dir = path.resolve(styleDir)
  const file = path.join(dir, MANIFEST)
  const errors = []
  if (!fs.existsSync(file)) return { entries: [], errors: [`${MANIFEST} is missing`] }
  const manifest = readJson(file)
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.examples)) return { entries: [], errors: [`${MANIFEST} must be { schemaVersion: 1, examples: [] }`] }
  const seen = new Set()
  const entries = []
  for (const [index, raw] of manifest.examples.entries()) {
    const label = `examples[${index}]${typeof raw?.id === 'string' ? ` (${raw.id})` : ''}`
    if (typeof raw?.id !== 'string' || !ID.test(raw.id)) { errors.push(`${label}: id must be a lowercase slug`); continue }
    if (seen.has(raw.id)) errors.push(`${label}: duplicate id`)
    seen.add(raw.id)
    const source = typeof raw.file === 'string' ? path.resolve(dir, 'examples', raw.file) : null
    if (!source || !inside(path.join(dir, 'examples'), source) || !source.endsWith('.mjs') || !fs.existsSync(source)) errors.push(`${label}: file must name an existing examples/*.mjs`)
    if (!Array.isArray(raw.beats) || raw.beats.length === 0 || !raw.beats.every(isBeat)) errors.push(`${label}: beats must list beat ids from ${BEAT_IDS.join(', ')}`)
    if (raw.cues !== undefined && !(raw.cues && typeof raw.cues === 'object' && !Array.isArray(raw.cues) && Object.keys(raw.cues).length > 0 && Object.values(raw.cues).every((value) => Number.isFinite(value) && value >= 0))) errors.push(`${label}: cues must map cue ids to scene seconds`)
    if (typeof raw.domain !== 'string' || !ID.test(raw.domain)) errors.push(`${label}: domain must be a lowercase slug naming the subject of its placeholder content`)
    if (typeof raw.teaches !== 'string' || !raw.teaches.trim()) errors.push(`${label}: teaches must say which grammar the scene demonstrates`)
    if (!(raw.variant && typeof raw.variant === 'object' && !Array.isArray(raw.variant) && Object.keys(raw.variant).length > 0)) errors.push(`${label}: variant must override at least one param for the stress render`)
    const refs = Array.isArray(raw.refs) ? raw.refs.map((ref) => path.resolve(dir, ref)) : []
    if (raw.refs !== undefined && (!Array.isArray(raw.refs) || refs.some((ref) => !inside(dir, ref) || !fs.existsSync(ref)))) errors.push(`${label}: refs must name existing files inside the style`)
    const golden = raw.golden && typeof raw.golden.file === 'string' ? { ...raw.golden, file: path.resolve(dir, 'examples', raw.golden.file) } : null
    if (golden && !inside(path.join(dir, 'examples'), golden.file)) errors.push(`${label}: golden.file must be inside examples/`)
    entries.push({ id: raw.id, file: source, beats: Array.isArray(raw.beats) ? raw.beats : [], domain: typeof raw.domain === 'string' ? raw.domain : null, teaches: typeof raw.teaches === 'string' ? raw.teaches : null, variant: raw.variant ?? null, refs, cues: raw.cues ?? null, golden })
  }
  return { entries, errors }
}

/** Beats whose references span fewer than MIN_DOMAINS_PER_BEAT domains (with the domains they have), and whether any reference is narrated. */
export function coverage(entries) {
  const thinBeats = BEAT_IDS.map((beat) => ({ beat, domains: [...new Set(entries.filter((entry) => entry.beats.includes(beat)).map((entry) => entry.domain).filter(Boolean))] }))
    .filter((item) => item.domains.length < MIN_DOMAINS_PER_BEAT)
  return { thinBeats, narrated: entries.some((entry) => entry.cues) }
}

/** Hash the manifest inputs used to paint a golden sheet. */
export const goldenInputSha256 = (cues, frames) => createHash('sha256')
  .update(JSON.stringify({ cues: cues ?? null, frames })).digest('hex')

/** Why an entry's golden sheet is not the current rendering of its scene under `styleSha256`; null when fresh. */
export function goldenProblem(entry, styleSha256) {
  if (!entry.golden) return 'no golden sheet; run render-style-examples.mjs'
  if (!fs.existsSync(entry.golden.file)) return `golden sheet ${path.basename(entry.golden.file)} is missing; run render-style-examples.mjs`
  if (!entry.file || !fs.existsSync(entry.file) || entry.golden.sourceSha256 !== sha256(entry.file)) return 'scene changed since its golden sheet; run render-style-examples.mjs'
  if (entry.golden.styleSha256 !== styleSha256) return 'style changed since its golden sheet; run render-style-examples.mjs'
  if (!Array.isArray(entry.golden.frames) || entry.golden.inputSha256 !== goldenInputSha256(entry.cues, entry.golden.frames)) return 'render inputs changed since its golden sheet; run render-style-examples.mjs'
  return null
}

/** First reference that teaches `beat`, in manifest order, or null. */
export function exampleForBeat(styleDir, beat) {
  return examplesForBeat(styleDir, beat)[0] ?? null
}

/** Every reference that teaches `beat`, in manifest order. */
export function examplesForBeat(styleDir, beat) {
  return readStyleExamples(styleDir).entries.filter((entry) => entry.beats.includes(beat))
}

/** The first narrated reference, or null. */
export function narratedExample(styleDir) {
  return readStyleExamples(styleDir).entries.find((entry) => entry.cues) ?? null
}

/** The manifest entry whose scene file is `sceneFile`, or null. */
export function exampleForFile(sceneFile) {
  const source = fs.realpathSync(sceneFile)
  const examples = path.dirname(source)
  if (path.basename(examples) !== 'examples' || !fs.existsSync(path.join(examples, 'manifest.json'))) return null
  return readStyleExamples(path.dirname(examples)).entries.find((entry) => entry.file && fs.existsSync(entry.file) && fs.realpathSync(entry.file) === source) ?? null
}

/** Hash of every file in the package except its check and approval records and the generated `review/` sheet. */
export function stylePackageSha256(styleDir) {
  const dir = fs.realpathSync(styleDir)
  const files = []
  const walk = (current) => {
    for (const name of fs.readdirSync(current).sort()) {
      const full = path.join(current, name)
      const relative = path.relative(dir, full)
      if (relative === CHECK_FILE || relative === APPROVAL_FILE || relative === 'review') continue
      const stat = fs.statSync(full)
      if (stat.isDirectory()) walk(full)
      else if (stat.isFile()) files.push(relative)
    }
  }
  walk(dir)
  const hash = createHash('sha256')
  for (const relative of files) hash.update(relative.split(path.sep).join('/')).update('\0').update(fs.readFileSync(path.join(dir, relative))).update('\0')
  return hash.digest('hex')
}

/** Whether the current package passed check-visual-style and was approved by the user. */
export function styleState(styleDir) {
  const packageSha256 = stylePackageSha256(styleDir)
  const check = readJson(path.join(styleDir, CHECK_FILE))
  const approval = readJson(path.join(styleDir, APPROVAL_FILE))
  const checked = check?.schemaVersion === 1 && check.packageSha256 === packageSha256 && check.ok === true
  return {
    packageSha256,
    checked,
    checkIssues: check?.schemaVersion === 1 && check.packageSha256 === packageSha256 ? check.issues ?? [] : null,
    approved: checked && approval?.schemaVersion === 1 && approval.packageSha256 === packageSha256,
  }
}
