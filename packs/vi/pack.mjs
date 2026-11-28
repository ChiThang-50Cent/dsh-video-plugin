import fs from 'node:fs'
import neutral from '../neutral/pack.mjs'
import * as pronunciation from './pronunciation.mjs'
import * as speech from './speech.mjs'
import { spellLetters, VIETNAMESE_LETTER_NAMES } from './letters.mjs'
import { listenerLoad, runEditorialHeuristics } from './editorial.mjs'
import * as words from './wordlists.mjs'
const lint = JSON.parse(fs.readFileSync(new URL('./lint.json', import.meta.url), 'utf8'))
const wordlists = JSON.parse(fs.readFileSync(new URL('./editorial.json', import.meta.url), 'utf8'))
export default {
  ...neutral, id: 'vi', cueTimingTerms: /late|lag|timing|muộn/i, locale: 'vi',
  asr: { language: 'vi', prompt: 'Viết mọi con số và chữ cái bằng chữ tiếng Việt: hai mươi ba, một nghìn hai trăm linh năm, mười một, a cộng bê, ích, nờ.' },
  pronunciation, speech, spellLetters, letterNames: VIETNAMESE_LETTER_NAMES,
  lint: { ...lint, filler: words.filler, visualDeixis: words.visualDeixis },
  editorial: { wordlists, stopWords: words.stopWords, listenerLoad, run: runEditorialHeuristics, claimSignals: words.claimSignals },
  duration: { wordsPerMinute: wordlists.spokenWordsPerMinute, editorialWordsPerMinute: 4.351 * 60 },
  sampleText: 'Xin chào. Đây là một phép thử: mười sáu cộng năm bằng hai mươi mốt. Nếu bạn nghe rõ con số và phép tính này, giọng đọc đã sẵn sàng.',
  settingTopics: words.settingTopics, textHero: words.textHero, labelTerms: words.labelTerms,
  placeholders: /^(?:todo|tbd|n\/?a|none|null|placeholder|unknown|chưa|chưa có|\.{3,}|—+|-+)$/iu,
  requestDuration: /\d+(?:[.,]\d+)?\s*(?:s|sec(?:ond)?s?|giây|min(?:ute)?s?|phút)(?![\p{L}])/iu,
  symbolicOverride: /[+\-*/=<>^%∞√±]|(?:^|\s)(?:cộng|trừ|nhân|chia|bằng|âm|dương|vô cực)(?:\s|$)/iu,
}
