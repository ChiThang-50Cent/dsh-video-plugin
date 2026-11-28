import { parseNarration, splitSentences } from './narration-model.mjs'

/** The paragraphs and section transitions a first-time listener actually hears. */
export function spokenView(narrationText, throughlineMap) {
  const parsed = parseNarration(narrationText)
  const paragraphs = parsed.paragraphs.map(({ index, sectionId, text }) => ({ index, sectionId, text }))
  const sections = parsed.sections
  const bridges = sections.slice(1).map((section, index) => {
    const previous = sections[index]
    const before = splitSentences(previous.paragraphs.at(-1).text).at(-1) ?? ''
    const after = splitSentences(section.paragraphs[0].text)[0] ?? ''
    return { id: `${previous.sectionId}→${section.sectionId}`, from: previous.sectionId, to: section.sectionId, before, after }
  })
  return { paragraphs, bridges }
}
