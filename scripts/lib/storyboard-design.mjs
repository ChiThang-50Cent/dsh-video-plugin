import { loadLanguagePack, episodeLanguage } from './language.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { isBeat, BEAT_IDS } from './beats.mjs'
import { MANIFEST, exampleForBeat } from './style-examples.mjs'
import { resolveVisualStyle } from './render/theme.mjs'
import { episodeDataRoot } from './episode-artifacts.mjs'
import { CUE_BUILDS, DRAWS, DRAW_PRIMITIVES } from './visual-cues.mjs'

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const words = value => typeof value === 'string' ? (value.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) : []
const normalized = value => typeof value === 'string' ? value.normalize('NFC').toLowerCase().trim().replace(/\s+/gu, ' ') : ''
const trigrams = tokens => tokens.slice(0, -2).map((_, i) => tokens.slice(i, i + 3).join(' '))

// Only treat quoted text next to a label or drawing term as an intended label.
const quotedText = /"([^"\n]+)"|“([^”\n]+)”|‘([^’\n]+)’|«([^»\n]+)»|'([^'\n]+)'/gu
const pixelGeometry = /(?:\b\d+(?:\.\d+)?\s*px\b|\b[xy]\s*=\s*-?\d+(?:\.\d+)?(?![\d%]|\.\d)|\(\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*\))/iu

function drawnLabels(prose, labelTerms) {
  if (typeof prose !== 'string') return []
  return [...prose.matchAll(quotedText)].filter(match => {
    const start = Math.max(0, match.index - 40)
    const end = Math.min(prose.length, match.index + match[0].length + 40)
    return labelTerms.test(prose.slice(start, end))
  }).map(match => match.slice(1).find(Boolean))
}

function checkProse(add, field, prose, allowed, cueId, labelTerms) {
  if (typeof prose !== 'string') return
  if (pixelGeometry.test(prose)) add('pixelGeometry', `${field} uses pixel coordinates; describe placement as percentages of the frame relative to the safe area.`, cueId)
  if (field === 'visualSpec' || field === 'expectedVisual') {
    for (const label of drawnLabels(prose, labelTerms)) {
      if (!allowed.has(normalized(label))) add('drawnLabel', `${field} draws ${JSON.stringify(label)} but it is missing from onScreenText.`, cueId)
    }
  }
}

function echoes(value, narration) {
  const tokens = words(value)
  if (tokens.length < 4) return false
  const source = new Set(trigrams(words(narration)))
  const candidate = trigrams(tokens)
  return candidate.filter(item => source.has(item)).length / candidate.length >= 0.5
}

export function storyboardDesignIssues(root) {
  const { textHero, labelTerms } = loadLanguagePack(episodeLanguage(root))
  const storyboard = read(path.join(root, 'storyboard.json'))
  let production = {}, segments = []
  try { production = read(path.join(root, 'production.json')) } catch {}
  if (!['silent', 'text-only'].includes(production.mode)) {
    try { segments = read(path.join(root, 'audio/segments.json')).segments ?? [] } catch {}
  }
  const narration = new Map(segments.map(segment => [segment.id, segment.spokenText ?? segment.text ?? '']))
  let style
  try { style = resolveVisualStyle({ episodeRoot: root }) } catch {}
  let catalog = []
  try { catalog = read(path.join(episodeDataRoot(root), 'library/catalog.json')).entries ?? [] } catch {}
  const issues = []
  let previousComposition = '', compositionRun = 0
  for (const scene of storyboard.scenes ?? []) {
    const add = (type, message, cueId) => issues.push({ sceneId: scene.id, ...(cueId === undefined ? {} : { cueId }), type, message })
    if (!isBeat(scene.beat)) add('beat', `Choose a beat: ${BEAT_IDS.join(', ')}.`)
    else if (style && fs.existsSync(path.join(style.dir, MANIFEST)) && !exampleForBeat(style.dir, scene.beat)) add('beat', `Visual style ${style.id} has no reference for beat ${scene.beat}.`)
    if (['A', 'B'].includes(scene.reuseClass)) {
      const entry = catalog.find(item => item.id === scene.reuseFrom)
      if (!entry) add('reuseFrom', 'Choose an existing catalog entry for reuse.')
      else {
        if (entry.retired) add('reuseFrom', `Catalog entry ${entry.id} is retired.`)
        if (style && entry.visualStyle !== style.id) add('reuseFrom', `Catalog entry ${entry.id} uses a different visual style.`)
        if (entry.beat !== scene.beat) add('reuseFrom', `Catalog entry ${entry.id} uses a different beat.`)
      }
    }
    if (typeof scene.hero !== 'string' || !scene.hero.trim()) add('hero', 'Name the drawn object, diagram, graph or formula as the hero.')
    else if (textHero(scene.hero)) add('hero', 'Name the drawn object that should carry the idea instead.')
    const composition = normalized(scene.composition)
    if (!composition) add('composition', 'Name the scene’s composition family.')
    compositionRun = composition && composition === previousComposition ? compositionRun + 1 : composition ? 1 : 0
    previousComposition = composition
    if (compositionRun > 3) add('composition', 'Alternate composition families; no more than three consecutive scenes may share one.')
    const spec = normalized(scene.visualSpec)
    if (spec.length < 40 || (normalized(scene.visualGoal) && spec === normalized(scene.visualGoal))) add('visualSpec', 'Describe the drawing and how it changes in a detailed visualSpec, not just the visualGoal.')
    const sceneText = new Set([...(Array.isArray(scene.onScreenText) ? scene.onScreenText : []), ...(scene.cues ?? []).flatMap(cue => Array.isArray(cue.onScreenText) ? cue.onScreenText : [])].map(normalized))
    for (const field of ['visualGoal', 'hero', 'placementScale', 'composition', 'transitionFromPrevious', 'visualSpec']) {
      checkProse(add, field, scene[field], sceneText, undefined, labelTerms)
    }
    for (const cue of scene.cues ?? []) {
      const text = narration.get(cue.segmentId) ?? ''
      const visual = typeof cue.expectedVisual === 'string' ? cue.expectedVisual.trim() : ''
      checkProse(add, 'expectedVisual', visual, new Set((Array.isArray(cue.onScreenText) ? cue.onScreenText : []).map(normalized)), cue.id, labelTerms)
      if (!visual || /^(?:"[\s\S]*"|'[\s\S]*'|“[\s\S]*”|‘[\s\S]*’|«[\s\S]*»)$/u.test(visual) || echoes(visual, text)) add('expectedVisual', 'Describe the drawn change, not a quotation or the narration.', cue.id)
      if (textHero(visual)) add('expectedVisual', 'Name the drawn object that should carry the idea instead.', cue.id)
      if (!Array.isArray(cue.onScreenText)) add('onScreenText', 'List exact on-screen strings in onScreenText; use words only as labels, numbers or formulas.', cue.id)
      else for (const entry of cue.onScreenText) {
        if (typeof entry !== 'string' || words(entry).length > 6 || echoes(entry, text)) add('onScreenText', 'Replace narration or long on-screen text with short labels, numbers or formulas.', cue.id)
      }
      if (!Array.isArray(cue.draws) || cue.draws.some(name => !DRAWS.includes(name))) add('draws', `List in draws the board primitives this cue newly draws (${DRAW_PRIMITIVES.join(', ')}), and fade when something already on screen fades out or dims; use [] only when the cue changes neither. check-layout verifies each one happens during the cue.`, cue.id)
      if (cue.build !== undefined && !CUE_BUILDS.includes(cue.build)) add('build', `Set build to "sequential" only when the cue's visual is meant to build up step by step; otherwise omit it.`, cue.id)
    }
  }
  return issues
}
