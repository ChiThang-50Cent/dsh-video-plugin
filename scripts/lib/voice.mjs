/**
 * Voice packages: reusable narrator voices under `<dataRoot>/library/voices/<id>/`.
 *
 * A package is `voice.json` plus, for a cloned voice, a reference recording
 * and its exact transcript (a built-in engine voice uses `providerVoice`
 * instead); `notes.md` records what the voice suits and its rights. The active
 * voice is chosen per episode: `production.json.voicePackage` overrides
 * `project.json.voicePackage`. Nothing is substituted when none is selected: a
 * voice is a deliberate choice, and silently changing speaker is a defect.
 *
 * The package hash covers only what changes the sound (provider, provider voice,
 * tempo, language, reference transcript and reference bytes), so renaming a
 * voice or editing its notes does not invalidate synthesized audio.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { episodeContext, episodeDataRoot, readLabeledJson } from './episode-artifacts.mjs'

export const VOICE_ID = /^[a-z][a-z0-9-]{0,63}$/

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const nonEmpty = (value) => typeof value === 'string' && value.trim().length > 0

/** Every structural problem in a parsed voice.json; empty when usable. */
export function voicePackageErrors(voice, packageDir) {
  const errors = []
  if (!isObject(voice)) return ['voice.json must be an object']
  if (voice.schemaVersion !== 1) errors.push('schemaVersion must be 1')
  if (typeof voice.id !== 'string' || !VOICE_ID.test(voice.id)) errors.push('id must be a lowercase slug')
  if (!nonEmpty(voice.provider)) errors.push('provider is required')
  if (!nonEmpty(voice.language)) errors.push('language is required')
  if (!nonEmpty(voice.rights)) errors.push('rights is required: whose voice it is and how it may be used')
  if (voice.providerVoice !== undefined && !nonEmpty(voice.providerVoice)) errors.push('providerVoice must be a non-empty string')
  if (voice.tempo !== undefined && !(Number.isFinite(voice.tempo) && voice.tempo >= 0.5 && voice.tempo <= 2)) errors.push('tempo must be a number from 0.5 to 2')
  if (voice.reference === undefined) {
    if (voice.providerVoice === undefined) errors.push('a voice needs a reference recording or a providerVoice')
  } else if (!isObject(voice.reference)) errors.push('reference must be an object')
  else {
    if (!nonEmpty(voice.reference.text)) errors.push('reference.text (exact transcript of the recording) is required')
    const relative = voice.reference.file
    if (!nonEmpty(relative) || path.isAbsolute(relative)) errors.push('reference.file must be a package-relative path')
    else {
      const dir = fs.existsSync(packageDir) ? fs.realpathSync(packageDir) : path.resolve(packageDir)
      const file = path.resolve(dir, relative)
      if (!file.startsWith(`${dir}${path.sep}`)) errors.push('reference.file escapes the voice package')
      else if (!fs.existsSync(file)) errors.push(`reference.file not found: ${relative}`)
      else if (!fs.realpathSync(file).startsWith(`${dir}${path.sep}`)) errors.push('reference.file escapes the voice package')
      else if (!fs.statSync(file).isFile()) errors.push(`reference.file is not a file: ${relative}`)
    }
  }
  return errors
}

/** Directory for `id` inside the workspace library; voices are never bundled. */
export function voicePackageDir(id, dataRoot) {
  if (typeof id !== 'string' || !VOICE_ID.test(id)) throw new Error(`voice package id must be a lowercase slug: ${JSON.stringify(id)}`)
  if (!dataRoot) throw new Error('voice packages live in a workspace data root; none was resolved')
  return path.join(dataRoot, 'library', 'voices', id)
}

/** Load and validate one package by id. */
export function loadVoicePackage(id, dataRoot) {
  const dir = voicePackageDir(id, dataRoot)
  const file = path.join(dir, 'voice.json')
  if (!fs.existsSync(file)) throw new Error(`voice package "${id}" not found; create it with scripts/new-voice.mjs`)
  const realDir = fs.realpathSync(dir)
  const library = fs.realpathSync(path.join(dataRoot, 'library', 'voices'))
  if (!realDir.startsWith(`${library}${path.sep}`)) throw new Error(`voice package "${id}" escapes the voices library`)
  const voice = readLabeledJson(file, `voice package ${id}`)
  const errors = voicePackageErrors(voice, realDir)
  if (voice.id !== undefined && voice.id !== id) errors.push(`id "${voice.id}" does not match its directory "${id}"`)
  if (errors.length) throw new Error(`voice package "${id}" is invalid: ${errors.join('; ')}`)
  const reference = voice.reference === undefined ? null : {
    path: path.resolve(realDir, voice.reference.file),
    text: voice.reference.text,
  }
  if (reference) reference.sha256 = createHash('sha256').update(fs.readFileSync(reference.path)).digest('hex')
  const sound = {
    provider: voice.provider,
    providerVoice: voice.providerVoice ?? null,
    ...(voice.tempo === undefined ? {} : { tempo: voice.tempo }),
    language: voice.language,
    reference: reference && { text: reference.text, sha256: reference.sha256 },
  }
  const sha256 = createHash('sha256').update(JSON.stringify(sound)).digest('hex')
  return { id, dir: realDir, file, voice, reference, sha256 }
}

/**
 * Resolve the voice selected for an episode (or an explicit id).
 * Returns null when nothing selects a package; callers decide whether that is allowed.
 * @param {{episodeRoot?: string|null, dataRoot?: string, id?: string}} options
 */
export function resolveVoicePackage(options = {}) {
  let id = options.id
  let dataRoot = options.dataRoot
  let source = id === undefined ? null : 'override'
  if (options.episodeRoot) {
    const projectFile = path.resolve(options.episodeRoot, '..', '..', 'project.json')
    const context = fs.existsSync(path.join(options.episodeRoot, 'production.json'))
      ? episodeContext(options.episodeRoot)
      : { dataRoot: episodeDataRoot(options.episodeRoot), production: {}, project: fs.existsSync(projectFile) ? JSON.parse(fs.readFileSync(projectFile, 'utf8')) : {} }
    dataRoot ??= context.dataRoot
    if (id === undefined && context.production.voicePackage !== undefined) { id = context.production.voicePackage; source = 'production.json' }
    else if (id === undefined && context.project.voicePackage !== undefined) { id = context.project.voicePackage; source = 'project.json' }
  }
  if (id === undefined) return null
  return { ...loadVoicePackage(id, dataRoot), source }
}

export function resolveTempo(options, packageTempo) {
  const file = options.episode && path.join(path.resolve(options.episode), 'production.json')
  const productionTempo = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).tempo : undefined
  const tempo = options.tempo ?? productionTempo ?? packageTempo ?? 1
  if (!(Number.isFinite(tempo) && tempo >= 0.5 && tempo <= 2)) throw new Error('tempo must be a number from 0.5 to 2')
  return tempo
}

/**
 * Merge a resolved package into provider options. A package supplies the
 * speaker; mixing it with an explicit reference/transcript or another provider
 * is ambiguous and rejected rather than silently preferring one.
 */
export function applyVoicePackage(options, pkg) {
  if (options.voiceReference !== undefined || options.refText !== undefined) throw new Error('use either a voice package or --voice-reference/--ref-text, not both')
  if (options.provider !== undefined && options.provider !== pkg.voice.provider) throw new Error(`voice package "${pkg.id}" is for provider ${pkg.voice.provider}, not ${options.provider}`)
  if (options.voice !== undefined && pkg.voice.providerVoice !== undefined && options.voice !== pkg.voice.providerVoice) throw new Error(`voice package "${pkg.id}" sets providerVoice ${pkg.voice.providerVoice}; --voice ${options.voice} conflicts`)
  return {
    ...options,
    provider: pkg.voice.provider,
    voice: options.voice ?? pkg.voice.providerVoice,
    voiceReference: pkg.reference?.path,
    refText: pkg.reference?.text,
    tempo: options.tempo ?? pkg.voice.tempo,
    language: options.language ?? pkg.voice.language,
  }
}
