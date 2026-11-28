import { loadLanguagePack } from './language.mjs'

/** Remove Markdown formatting while preserving mathematical operators. */
export function spokenMarkdown(text) {
  return String(text ?? '')
    .replace(/^\s{0,3}(?:#{1,6}\s+|(?:[-+*]|\d+[.)])\s+)/gm, '')
    .replace(/(?<![\p{L}\p{N}])(\*\*|__)(?=\S)(.+?\S|\S)\1(?![\p{L}\p{N}])/gu, '$2')
    .replace(/(?<![\p{L}\p{N}])([*_])(?=\S)([^*_\n]*?\S|\S)\1(?![\p{L}\p{N}])/gu, '$2')
    .replace(/`([^`\n]+)`/g, '$1')
}

export const SAFE_OVERRIDE_KINDS = ['number', 'symbol', 'unit', 'abbreviation', 'letter', 'name', 'operator']

/**
 * Apply declared overrides to canonical text, in order. A `letter` override
 * replaces only the standalone letter without changing letters inside words; other
 * kinds replace every occurrence of `from`.
 * @param {string} text
 * @param {Array<{ from: string, to: string, kind?: string }>} overrides
 */
export function applyOverrides(text, overrides) {
  let current = String(text)
  const applied = []
  for (const [index, override] of overrides.entries()) {
    const from = String(override?.from ?? '')
    const to = String(override?.to ?? '')
    if (from.length === 0) return { ok: false, error: `override #${index + 1} has an empty "from"` }
    if (from === to) return { ok: false, error: `override #${index + 1} does not change anything` }
    const pattern = override?.kind === 'letter'
      ? new RegExp(`(?<![\\p{L}\\p{N}])${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu')
      : null
    if (pattern ? !pattern.test(current) : !current.includes(from)) return { ok: false, error: `override #${index + 1} source ${JSON.stringify(from)} does not occur in the remaining text` }
    current = pattern ? current.replace(pattern, () => to) : current.split(from).join(to)
    applied.push({ from, to })
  }
  return { ok: true, spoken: current, applied }
}

/**
 * Apply declared overrides to canonical text and verify the result is exactly
 * the supplied spoken representation.
 * @param {string} text
 * @param {string} spokenText
 * @param {Array<{ from: string, to: string, kind?: string }>} overrides
 */
export function reconstructSpokenText(text, spokenText, overrides) {
  const result = applyOverrides(text, overrides)
  if (!result.ok) return result
  const current = result.spoken
  const applied = result.applied
  const normalize = (value) => String(value).normalize('NFC').replace(/\s+/g, ' ').trim()
  if (normalize(current) !== normalize(spokenText)) {
    return {
      ok: false,
      error: 'spokenText is not the canonical text with the declared overrides applied',
      expected: normalize(current),
      actual: normalize(spokenText),
    }
  }
  return { ok: true, spoken: current, applied }
}


export function semanticFingerprint(text, language) { return loadLanguagePack(language).pronunciation.semanticFingerprint(text) }
export function compareSemantics(left, right, language) {
  const a = semanticFingerprint(left, language), b = semanticFingerprint(right, language)
  const same = !a.errors.length && !b.errors.length && JSON.stringify(a.tokens) === JSON.stringify(b.tokens)
  return { ok: same, left: a, right: b, missing: same ? [] : [...a.errors, ...a.tokens.filter((token, i) => token !== b.tokens[i])], added: same ? [] : [...b.errors, ...b.tokens.filter((token, i) => token !== a.tokens[i])] }
}
export function ambiguousSpeech(text, language) { return loadLanguagePack(language).pronunciation.ambiguousSpeech(text) }
