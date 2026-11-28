#!/usr/bin/env node
/**
 * Promote one accepted scene as a COPY/PATCH example in the shared library.
 *
 * Safety properties:
 *   - works with an empty/absent library (no ENOENT on first promotion);
 *   - copies into a staging directory and renames it atomically;
 *   - writes the catalog through a temporary file and never leaves a partial
 *     entry after a failure;
 *   - rejects non-PASS, contradictory or evidence-free QA reports, id
 *     collisions, symlink escapes and files outside this studio's projects;
 *   - records source/preview/QA hashes, template version, backend compatibility
 *     and the source episode.
 *
 * Usage:
 *   node scripts/promote-scene.mjs <catalog-id> <scene-code> <preview> <qa-report>
 *        --beat <id> [--backend <renderer>] [--version <n>] [--purpose <text>] [--tags a,b] [--json]
 *        [--data-root <dir>]
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { runBounded } from './lib/bounded.mjs'
import { builtinModules } from 'node:module'
import { codeRoot as defaultCodeRoot, ensureWorkspace, resolveDataRoot, resolveStudioPaths } from './studio-paths.mjs'
import { sha256File } from './lib/narration-model.mjs'
import { isBeat } from './lib/beats.mjs'
import { findEpisodeRoot, resolveVisualStyle } from './lib/render/theme.mjs'
import { rowFails } from './lib/cue-review.mjs'

const ID = /^[a-z][a-z0-9-]{3,}$/
const SOURCE_EXT = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.html', '.css', '.json', '.vue', '.svelte', '.py'])
const PREVIEW_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.mp4', '.webm'])

function parseArgs(argv) {
  const args = {
    id: undefined, scene: undefined, preview: undefined, qa: undefined,
    backend: undefined, version: undefined, purpose: undefined, tags: undefined, beat: undefined,
    json: false, dataRoot: undefined,
  }
  const positional = []
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    const need = () => {
      index += 1
      if (argv[index] === undefined) throw new Error(`${value} needs a value`)
      return argv[index]
    }
    if (value === '--beat') args.beat = need()
    else if (value === '--backend') args.backend = need()
    else if (value === '--version') args.version = need()
    else if (value === '--purpose') args.purpose = need()
    else if (value === '--tags') args.tags = need()
    else if (value === '--data-root') args.dataRoot = need()
    else if (value === '--json') args.json = true
    else if (value.startsWith('--')) throw new Error(`unknown option: ${value}`)
    else positional.push(value)
  }
  ;[args.id, args.scene, args.preview, args.qa] = positional
  return args
}

function realpathInside(root, file) {
  const realRoot = fs.realpathSync(root)
  const real = fs.realpathSync(file)
  if (real !== realRoot && !real.startsWith(`${realRoot}${path.sep}`)) return undefined
  return real
}

function importClosure(root, source) {
  const seen = new Set(), builtins = new Set(builtinModules.map(name => name.replace(/^node:/, '')))
  function visit(file) {
    const real = realpathInside(root, file)
    if (!real || !fs.statSync(real).isFile()) throw new Error(`import escapes scenes directory: ${file}`)
    if (seen.has(real)) return
    seen.add(real)
    if (!/\.(?:mjs|js|cjs)$/.test(real)) return
    const text = fs.readFileSync(real, 'utf8')
    const staticImports = /\b(?:import|export)\s+(?:[^'";]*?\s+from\s*)?['"]([^'"]+)['"]/g
    const dynamicImports = /\b(?:import|require)\s*\(\s*([^)]*)\)/g
    const specs = [...text.matchAll(staticImports)].map(match => match[1])
    for (const match of text.matchAll(dynamicImports)) {
      const literal = match[1].match(/^(['"])([^'"]+)\1\s*$/)
      if (!literal) throw new Error(`nonliteral import in ${real}`)
      specs.push(literal[2])
    }
    for (const spec of specs) {
      if (spec.startsWith('node:') && builtins.has(spec.slice(5))) continue
      if (!spec.startsWith('./') && !spec.startsWith('../')) throw new Error(`unsupported import ${spec} in ${real}`)
      visit(path.resolve(path.dirname(real), spec))
    }
  }
  visit(source)
  return [...seen]
}

function validateQa(qa, id, errors, projectsRoot, qaDir) {
  if (qa === null || typeof qa !== 'object' || Array.isArray(qa)) {
    errors.push('QA report must be a JSON object')
    return
  }
  const statuses = []
  if (qa.status !== undefined) statuses.push(String(qa.status).toUpperCase())
  if (qa.result !== undefined) statuses.push(String(qa.result).toUpperCase())
  if (qa.verdict !== undefined) statuses.push(String(qa.verdict).toUpperCase())
  if (statuses.length === 0) errors.push('QA report has no status/result/verdict')
  const passes = statuses.filter((status) => status === 'PASS').length
  if (passes === 0) errors.push(`QA report is not PASS (${statuses.join(', ') || 'missing'})`)
  if (passes > 0 && passes !== statuses.length) errors.push(`QA report has contradictory verdicts: ${statuses.join(', ')}`)
  if (qa.ok === false) errors.push('QA report has ok: false')
  if (qa.failed > 0) errors.push(`QA report has ${qa.failed} failed check(s)`)
  for (const field of ['blockers', 'errors', 'failures']) {
    if (Array.isArray(qa[field]) && qa[field].length > 0) errors.push(`QA report has non-empty ${field}`)
  }
  if (qa.sceneId !== undefined && qa.sceneId !== id) errors.push(`QA sceneId ${JSON.stringify(qa.sceneId)} does not match ${id}`)
  if (qa.id !== undefined && qa.id !== id) errors.push(`QA id ${JSON.stringify(qa.id)} does not match ${id}`)
  if (projectsRoot !== undefined) {
    for (const field of ['evidencePaths', 'previewPaths', 'codePaths']) {
      if (qa[field] === undefined) continue
      if (!Array.isArray(qa[field])) {
        errors.push(`QA ${field} must be an array when present`)
        continue
      }
      for (const [index, relative] of qa[field].entries()) {
        if (typeof relative !== 'string' || relative.length === 0) {
          errors.push(`QA ${field}[${index}] must be a non-empty path`)
          continue
        }
        const dataRoot = path.dirname(projectsRoot)
        const candidates = [
          path.resolve(dataRoot, relative),
          path.resolve(projectsRoot, relative),
          ...(qaDir === undefined ? [] : [path.resolve(qaDir, relative), path.resolve(path.dirname(qaDir), relative)]),
          path.resolve(relative),
        ]
        const absolute = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile())
        if (absolute === undefined) {
          errors.push(`QA ${field}[${index}] references a missing file: ${relative}`)
          continue
        }
        if (realpathInside(projectsRoot, absolute) === undefined) errors.push(`QA ${field}[${index}] escapes the projects directory: ${relative}`)
      }
    }
  }
}

function readCatalog(file, errors) {
  if (!fs.existsSync(file)) return { schemaVersion: 1, entries: [] }
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    errors.push(`library catalog is not readable JSON: ${error.message}`)
    return undefined
  }
  if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) {
    errors.push('library catalog must be an object with an entries array')
    return undefined
  }
  return parsed
}

function writeJsonAtomic(file, value) {
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`)
  fs.renameSync(temp, file)
}

/**
 * @param {{
 *   id: string, scene: string, preview: string, qa: string,
 *   backend?: string, version?: string|number, purpose?: string, tags?: string,
 *   dataRoot?: string, codeRoot?: string
 * }} options
 */
export function promoteScene(options) {
  const errors = []
  const { id } = options
  if (!isBeat(options.beat)) errors.push('--beat must be a valid beat id')
  if (!ID.test(id ?? '')) errors.push(`catalog id must match ${ID} (lowercase, starts with a letter, at least 4 characters)`)
  const resolution = resolveDataRoot({ dataRoot: options.dataRoot, codeRoot: options.codeRoot ?? defaultCodeRoot })
  const roots = resolveStudioPaths(resolution.dataRoot, options.codeRoot ?? defaultCodeRoot)
  ensureWorkspace({ dataRoot: roots.dataRoot, codeRoot: roots.codeRoot })
  const library = roots.library
  const scenesRoot = path.join(library, 'scenes')
  const stagingRoot = path.join(library, '.staging')
  const catalogPath = path.join(library, 'catalog.json')
  fs.mkdirSync(scenesRoot, { recursive: true })
  fs.mkdirSync(stagingRoot, { recursive: true })

  const inputs = [options.scene, options.preview, options.qa]
  if (inputs.some((file) => typeof file !== 'string' || file.length === 0)) errors.push('scene, preview and QA paths are required')
  const resolved = []
  const projectsRoot = path.join(roots.dataRoot, 'projects')
  if (errors.length === 0) {
    if (!fs.existsSync(projectsRoot)) errors.push(`projects directory not found: ${projectsRoot}`)
    for (const [index, file] of inputs.entries()) {
      const absolute = path.resolve(file)
      if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
        errors.push(`input is not an existing regular file: ${absolute}`)
        continue
      }
      const real = realpathInside(projectsRoot, absolute)
      if (real === undefined) {
        errors.push(`input must resolve inside ${projectsRoot}: ${absolute}`)
        continue
      }
      const extension = path.extname(real).toLowerCase()
      const allowed = index === 0 ? SOURCE_EXT : index === 1 ? PREVIEW_EXT : new Set(['.json'])
      if (!allowed.has(extension)) errors.push(`unexpected ${index === 0 ? 'scene' : index === 1 ? 'preview' : 'QA'} extension ${extension || '(none)'} for ${path.basename(real)}`)
      resolved.push(real)
    }
  }

  let qa
  if (resolved[2] !== undefined) {
    try {
      qa = JSON.parse(fs.readFileSync(resolved[2], 'utf8'))
    } catch (error) {
      errors.push(`QA report is not readable JSON: ${error.message}`)
    }
    if (qa !== undefined && resolved[0] !== undefined && !Array.isArray(qa)) validateQa(qa, path.parse(resolved[0]).name, errors, projectsRoot, path.dirname(resolved[2]))
  }
  let episode, style, sceneId, sourceRoot, closure, timing
  if (resolved[0]) {
    try {
      episode = findEpisodeRoot(resolved[0])
      if (!episode) throw new Error('scene must belong to an episode')
      sourceRoot = path.join(episode, 'scenes')
      if (!realpathInside(sourceRoot, resolved[0])) throw new Error('scene must be inside the episode scenes directory')
      closure = importClosure(sourceRoot, resolved[0])
      const storyboard = JSON.parse(fs.readFileSync(path.join(episode, 'storyboard.json'), 'utf8'))
      const scene = storyboard.scenes.find(item => path.resolve(episode, item.source ?? `scenes/${item.id}.mjs`) === resolved[0])
      if (!scene) throw new Error('source scene is not in storyboard')
      sceneId = scene.id
      if (scene.beat !== options.beat) throw new Error('--beat does not match the storyboard scene')
      style = resolveVisualStyle({ episodeRoot: episode })
      const production = JSON.parse(fs.readFileSync(path.join(episode, 'production.json'), 'utf8'))
      timing = JSON.parse(fs.readFileSync(path.join(episode, 'timeline.json'), 'utf8')).scenes.find(item => item.id === sceneId)
      if (!timing || !Number.isFinite(timing.durationSec) || timing.durationSec <= 0) throw new Error('scene timeline duration is missing')
      if (['silent', 'text-only'].includes(production.mode)) {
        const report = Array.isArray(qa) ? qa.find(item => item.id === sceneId) : qa
        if (!report || report.id !== sceneId || !Array.isArray(report.issues) || report.issues.length || !Array.isArray(report.warnings) || report.warnings.length) throw new Error('silent scene requires check-layout with zero issues and warnings')
        const checker = pathToFileURL(path.join(defaultCodeRoot, 'scripts/check-layout.mjs')).href
        const script = `import { checkLayout } from ${JSON.stringify(checker)}; console.log(JSON.stringify(await checkLayout(process.argv[1], JSON.parse(process.argv[2]))))`
        const checked = runBounded(process.execPath, ['--input-type=module', '-e', script, resolved[0], JSON.stringify({ episodeDir: episode, sceneId, dataRoot: roots.dataRoot })], { timeoutMs: 600_000 })
        if (!checked.ok) throw new Error(`current check-layout failed: ${checked.timedOut ? 'timed out' : checked.stderr || checked.errorCode || checked.status}`)
        const current = JSON.parse(checked.stdout)
        if (current.id !== sceneId || !Array.isArray(current.issues) || current.issues.length || !Array.isArray(current.warnings) || current.warnings.length) throw new Error('current scene requires check-layout with zero issues and warnings')
      } else if (['narrated', 'mixed'].includes(production.mode)) {
        const rows = Array.isArray(qa?.rows) ? qa.rows.filter(row => row.sceneId === sceneId) : []
        const cues = scene.cues ?? []
        if (!cues.length || rows.length !== cues.length || cues.some(cue => rows.filter(row => row.cueId === cue.id).length !== 1) || rows.some(row => row.status !== 'PASS' || rowFails(row) || ['hero', 'narrationText', 'legible', 'onStyle'].some(field => row.visual?.[field] !== 'pass'))) throw new Error('every scene cue must pass review and all visual verdicts')
      } else throw new Error('unsupported production mode')
    } catch (error) { errors.push(error.message) }
  }

  const lockPath = path.join(library, '.catalog.lock')
  let lock
  const deadline = Date.now() + 30000
  let owner
  const token = randomUUID()
  while (lock === undefined) {
    try {
      lock = fs.openSync(lockPath, 'wx')
      try {
        fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, host: os.hostname(), createdAt: new Date().toISOString(), token }))
      } catch (error) {
        fs.closeSync(lock)
        fs.unlinkSync(lockPath)
        throw error
      }
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      try {
        owner = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
        if (owner.host === os.hostname() && Number.isInteger(owner.pid) && owner.pid > 0) {
          let alive = true
          try { process.kill(owner.pid, 0) } catch (probe) { if (probe.code === 'ESRCH') alive = false }
          if (!alive) throw Object.assign(new Error(`Stale catalog lock ${lockPath}; inspect and remove the lock manually only if no promotion is running`), { code: 'ESTALE' })
        }
      } catch (readError) {
        if (readError.code && readError.code !== 'ENOENT') throw readError
        owner = undefined
      }
      if (Date.now() >= deadline) throw new Error(`Timed out waiting for catalog lock ${lockPath}; owner: ${owner ? JSON.stringify(owner) : 'unknown (incomplete lock)'}; inspect and remove only if no promotion is running`)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
    }
  }
  try {
  const catalog = readCatalog(catalogPath, errors)
  if (catalog !== undefined && catalog.entries.some((entry) => entry?.id === id)) {
    errors.push(`catalog id already exists; do not overwrite an accepted version: ${id}`)
  }
  if (fs.existsSync(path.join(scenesRoot, id))) errors.push(`scene directory already exists; refusing to overwrite: library/scenes/${id}`)
  if (fs.existsSync(path.join(stagingRoot, id))) errors.push(`staging directory already exists: library/.staging/${id}`)

  if (errors.length > 0) return { ok: false, errors, warnings: [] }
  if (catalog === undefined) return { ok: false, errors: ['catalog is unreadable'], warnings: [] }

  const version = options.version === undefined ? 1 : Number(options.version)
  if (!Number.isInteger(version) || version < 1) errors.push('--version must be a positive integer')
  if (typeof options.backend === 'string' && options.backend.length > 0 && !/^[a-z0-9][a-z0-9._-]*$/i.test(options.backend)) {
    errors.push('--backend must be a simple renderer identifier')
  }
  if (errors.length > 0) return { ok: false, errors, warnings: [] }

  const staging = path.join(stagingRoot, id)
  fs.mkdirSync(staging, { recursive: false })
  const finalDir = path.join(scenesRoot, id)
  const tempCatalog = `${catalogPath}.tmp-${process.pid}-${Date.now()}`
  try {
    const sourceName = path.join('source', path.relative(sourceRoot, resolved[0]))
    const previewName = `preview${path.extname(resolved[1]).toLowerCase()}`
    for (const file of closure) {
      const target = path.join(staging, 'source', path.relative(sourceRoot, file))
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.copyFileSync(file, target)
    }
    importClosure(path.join(staging, 'source'), path.join(staging, sourceName))
    const framesDir = path.join(staging, '.frames')
    const frames = [0.1, 0.5, 0.9].map(fraction => timing.durationSec * fraction).join(',')
    const render = runBounded(process.execPath, [path.join(defaultCodeRoot, 'scripts/render-scene.mjs'), resolved[0], '--episode-dir', episode, '--scene-id', sceneId, '--snapshots-only', '--frames', frames, '--frames-dir', framesDir, '--contact-sheet', path.join(staging, 'golden.png')], { timeoutMs: 600_000 })
    if (!render.ok) throw new Error(`golden render failed: ${render.timedOut ? 'timed out' : render.stderr || render.errorCode || render.status}`)
    fs.rmSync(framesDir, { recursive: true, force: true })
    fs.copyFileSync(resolved[1], path.join(staging, previewName))
    fs.copyFileSync(resolved[2], path.join(staging, 'qa.json'))
    const hashes = {
      source: sha256File(path.join(staging, sourceName)),
      preview: sha256File(path.join(staging, previewName)),
      qa: sha256File(path.join(staging, 'qa.json')),
    }
    const backend = options.backend ?? (typeof qa?.backend === 'string' && qa.backend.length > 0 ? qa.backend : 'unknown')
    const tags = typeof options.tags === 'string'
      ? options.tags.split(',').map((tag) => tag.trim()).filter(Boolean)
      : (Array.isArray(qa?.tags) ? qa.tags.filter((tag) => typeof tag === 'string') : [])
    const entry = {
      id,
      beat: options.beat,
      visualStyle: style.id,
      styleSha256: style.sha256,
      golden: `library/scenes/${id}/golden.png`,
      sourceSceneId: path.parse(resolved[0]).name,
      category: 'accepted-example',
      purpose: options.purpose ?? (typeof qa?.purpose === 'string' ? qa.purpose : 'Describe visual intent before generalizing'),
      tags,
      backend,
      backendCompatibility: {
        renderer: backend,
        verified: qa?.backendVerified === true,
        notes: typeof qa?.backendVersion === 'string' ? `QA engine: ${qa.backendVersion}` : 'Backend compatibility inferred from the source QA report; not re-verified by promotion.',
      },
      sourcePath: `library/scenes/${id}/${sourceName}`,
      preview: `library/scenes/${id}/${previewName}`,
      qaReportPath: `library/scenes/${id}/qa.json`,
      sourceSha256: hashes.source,
      previewSha256: hashes.preview,
      qaSha256: hashes.qa,
      qaEvidence: {
        status: 'PASS',
        checks: Array.isArray(qa?.checks) ? qa.checks.length : undefined,
        evidencePaths: Array.isArray(qa?.evidencePaths) ? qa.evidencePaths : undefined,
      },
      paramSchema: null,
      limitations: ['Promoted as a COPY/PATCH reference; not yet a parameterized template', 'Preview and QA were copied from the source episode; re-verify on a different backend before reuse'],
      requirements: [],
      qaStatus: 'PASS',
      templateVersion: version,
      sourceEpisode: path.relative(roots.dataRoot, resolved[0]),
      promotedAt: new Date().toISOString(),
    }
    const nextCatalog = { ...catalog, entries: [...catalog.entries, entry] }
    fs.writeFileSync(tempCatalog, `${JSON.stringify(nextCatalog, null, 2)}\n`)
    // Commit order: scene directory first, then catalog. If the catalog rename
    // fails, remove the committed scene so the catalog can never point at a
    // half-promoted entry.
    fs.renameSync(staging, finalDir)
    try {
      fs.renameSync(tempCatalog, catalogPath)
    } catch (error) {
      fs.rmSync(finalDir, { recursive: true, force: true })
      throw error
    }
    return {
      ok: true,
      errors: [],
      warnings: entry.backendCompatibility.verified ? [] : ['backend compatibility was not verified; recorded as unverified'],
      entry,
      paths: { sceneDir: finalDir, catalog: catalogPath },
    }
  } finally {
    if (fs.existsSync(staging)) fs.rmSync(staging, { recursive: true, force: true })
    if (fs.existsSync(tempCatalog)) fs.rmSync(tempCatalog, { force: true })
  }
  } finally {
    fs.closeSync(lock)
    try {
      if (JSON.parse(fs.readFileSync(lockPath, 'utf8')).token === token) fs.unlinkSync(lockPath)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
}

function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(`Usage: node scripts/promote-scene.mjs <catalog-id> <scene-code> <preview> <qa-report> [options]\n${error.message}`)
    process.exitCode = 2
    return
  }
  if (!args.id || !args.scene || !args.preview || !args.qa) {
    console.error('Usage: node scripts/promote-scene.mjs <catalog-id> <scene-code> <preview> <qa-report> [--backend <name>] [--version <n>] [--purpose <text>] [--tags a,b] [--json] [--data-root <dir>]')
    process.exitCode = 2
    return
  }
  let result
  try {
    result = promoteScene(args)
  } catch (error) {
    console.error(`promote-scene: ${error.message}`)
    process.exitCode = 2
    return
  }
  if (args.json) console.log(JSON.stringify(result, null, 2))
  else if (result.ok) {
    console.log(`Promoted accepted example: ${args.id}`)
    console.log(`  entry: library/catalog.json`)
    for (const warning of result.warnings) console.log(`WARN: ${warning}`)
  } else {
    for (const error of result.errors) console.error(`ERROR: ${error}`)
  }
  process.exitCode = result.ok ? 0 : result.errors.some((error) => /already exists|refusing to overwrite/.test(error)) ? 3 : 1
}

if (process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url) main()
