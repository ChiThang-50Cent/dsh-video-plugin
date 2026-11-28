import { applyOverrides } from '../../scripts/lib/speech-text.mjs'

export const VIETNAMESE_LETTER_NAMES = {
  b: 'bê', c: 'xê', d: 'đê', f: 'ép', g: 'giê', h: 'hát', j: 'gi', k: 'ca', l: 'lờ', m: 'mờ', n: 'nờ',
  p: 'pê', q: 'quy', r: 'rờ', s: 'ét', t: 'tê', v: 'vê', w: 'vê kép', x: 'ích', z: 'dét',
}
const LETTER = /(?<![\p{L}\p{N}])([A-Za-z])(?![\p{L}\p{N}])/gu
const PROVENANCE = 'scripts/spell-letters.mjs (Vietnamese letter names)'
const JUSTIFICATION = 'The speech engine reads a lone Latin letter the English way; the Vietnamese letter name keeps the same symbol.'

/** Returns the segments document with letter overrides added, and the ids it changed. */
export function spellLetters(document, names = VIETNAMESE_LETTER_NAMES) {
  const changed = []
  const segments = document.segments.map((segment) => {
    const existing = Array.isArray(segment.pronunciation?.overrides) ? segment.pronunciation.overrides : []
    const covered = new Set(existing.filter((override) => override.kind === 'letter').map((override) => override.from))
    const letters = [...new Set([...String(segment.text).matchAll(LETTER)].map((match) => match[1]))]
    const added = letters.filter((letter) => !covered.has(letter) && names[letter.toLowerCase()] !== undefined)
      .map((letter) => ({ from: letter, to: names[letter.toLowerCase()], kind: 'letter', risk: 'low', provenance: PROVENANCE, justification: JUSTIFICATION }))
    if (added.length === 0) return segment
    const overrides = [...existing, ...added]
    const result = applyOverrides(segment.text, overrides)
    if (!result.ok) throw new Error(`segment ${segment.id}: ${result.error}`)
    changed.push({ id: segment.id, letters: added.map((override) => `${override.from}→${override.to}`) })
    return { ...segment, spokenText: result.spoken, pronunciation: { ...segment.pronunciation, version: 1, overrides } }
  })
  return { document: { ...document, segments }, changed }
}

