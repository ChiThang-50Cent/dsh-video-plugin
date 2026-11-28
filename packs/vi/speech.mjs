import { numberToVietnamese, semanticFingerprint } from './pronunciation.mjs'
import { VIETNAMESE_LETTER_NAMES } from './letters.mjs'
const LETTER_OF = new Map(Object.entries(VIETNAMESE_LETTER_NAMES).flatMap(([letter, name]) => [[name, letter]]))
for (const [name, letter] of [['bờ', 'b'], ['xờ', 'c'], ['đờ', 'd']]) LETTER_OF.set(name, letter)
// English readings of a letter ASR may write; they stay words, so a letter read this way is reported.
const ENGLISH_READINGS = new Set(['en', 'ơn', 'eo'])
const NEGATIONS = new Set(['không', 'chẳng', 'chưa', 'đừng', 'chớ'])
const operators = (text) => semanticFingerprint(text.replace(/(?<!\p{L})chừ(?!\p{L})/giu, 'trừ').replace(/(\d)\s*[x×]\s*(?=\d)/gu, '$1 nhân ')).operators
const UNITS = { cm: 'xăng ti mét', km: 'ki lô mét', mm: 'mi li mét', kg: 'ki lô gam', m: 'mét', g: 'gam', s: 'giây' }

// Fold initials that Vietnamese dialects and ASR merge (d/gi/r, tr/ch, s/x), so they never count as differences.
const fold = (syllable) => syllable.replace(/^(gi|d|r)/u, 'z').replace(/^tr/u, 'ch').replace(/^s/u, 'x')

/** Spoken syllables of a text: digits vocalized, letter names reduced to the letter, punctuation dropped. */
export function syllables(text) {
  const spelled = String(text).normalize('NFC').toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    // ASR writes "hai mét" as "2m": a unit symbol right after a number is that unit, not a spelled letter.
    .replace(/(\d)\s*(km|cm|mm|kg|m|g|s)(?![\p{L}\p{N}])/gu, (_, digit, unit) => `${digit} ${UNITS[unit]}`)
    .replace(/\d+(?:[.,]\d+)?/g, (number) => ` ${numberToVietnamese(number)} `)
    .replace(/\b(cm|km|mm|kg)\b/gu, (unit) => UNITS[unit])
  const words = []
  const raw = spelled.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  for (let index = 0; index < raw.length; index += 1) {
    const word = raw[index]
    if (word === 'vê' && raw[index + 1] === 'kép') { words.push({ raw: 'vê kép', key: 'w', letter: true }); index += 1; continue }
    const letter = /^[a-z]$/.test(word) ? word : LETTER_OF.get(word)
    if (letter !== undefined && !ENGLISH_READINGS.has(word)) words.push({ raw: word, key: letter, letter: true })
    else words.push({ raw: word, key: fold(word), letter: false })
  }
  return words
}


export { NEGATIONS as negations, operators }
export function numbers(text) { return semanticFingerprint(text.replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/(\d)\s*[x×]\s*(?=\d)/gu, '$1 x ').replace(/\d+(?:[.,]\d+)?(?=\s+năm\b)/gu, number => numberToVietnamese(number.replace(/\./g, ''))).replace(/mươi một/giu, 'mươi mốt')).numbers }
