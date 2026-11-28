const semanticFingerprint = text => {
  const tokens = [...String(text).matchAll(/\d+(?:[.,]\d+)?|[+−\-*/=<>^%√∞±×÷≥≤≠]/gu)].map(match => /^\d/.test(match[0]) ? 'NUM:' + match[0] : 'OP:' + match[0])
  return { tokens, numbers: tokens.filter(t => t.startsWith('NUM:')), operators: tokens.filter(t => t.startsWith('OP:')), errors: [] }
}
const syllables = text => String(text).normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(raw => ({ raw, key: raw, letter: false }))
export default {
  id: 'neutral', cueTimingTerms: /late|lag|timing/i, locale: undefined, asr: { language: undefined, prompt: '' },
  pronunciation: { semanticFingerprint, ambiguousSpeech: () => [] },
  speech: { syllables, numbers: text => semanticFingerprint(text).numbers, operators: text => semanticFingerprint(text).operators, negations: new Set() },
  spellLetters: document => ({ document, changed: [] }), letterNames: {},
  lint: { rules: [], filler: /(?!)/gu, visualDeixis: /(?!) /gu },
  editorial: { stopWords: new Set(), wordlists: {}, listenerLoad: () => [], run: () => ({ findings: [], warnings: [] }), claimSignals: () => [] },
  duration: { wordsPerMinute: 150, editorialWordsPerMinute: 150 },
  sampleText: 'Hello. This is a speech test. Sixteen plus five equals twenty-one.',
  settingTopics: { visualStyle: /style|look|theme/iu, voicePackage: /voice|narrator/iu, tempo: /tempo|speed|pace/iu, pacing: /pause|pacing|gap/iu },
  textHero: value => /^(?:(?:the|a|an|this|that)\s+)*(?:labels?|captions?|titles?|words?)(?=$|[^\p{L}\p{N}_])/iu.test(String(value)),
  labelTerms: /\b(?:labels?|captions?|titles?|text|words?|drawn|displayed|shown|writes?|renders?)\b/iu,
  placeholders: /^(?:todo|tbd|n\/?a|none|null|placeholder|unknown|\.{3,}|—+|-+)$/iu,
  requestDuration: /\d+(?:[.,]\d+)?\s*(?:s|sec(?:ond)?s?|min(?:ute)?s?)(?![\p{L}])/iu,
  symbolicOverride: /[+\-*/=<>^%∞√±]/u,
}
