/**
 * Beat types: what a storyboard scene does for the viewer. One vocabulary for the storyboard (`scene.beat`),
 * a visual style's reference scenes (`examples/manifest.json`) and the scene catalog (`entry.beat`), so a
 * worker gets the references made for its kind of beat and a reviewer compares against their golden sheets.
 */
export const BEATS = [
  { id: 'title', purpose: 'Open an episode or section: one hero word, number or object, no explanation yet.' },
  { id: 'build', purpose: 'Assemble the object the narration talks about, piece by piece (blocks, coins, a figure).' },
  { id: 'compare', purpose: 'Put two things side by side so the difference is the hero.' },
  { id: 'transform', purpose: 'Turn one form into another step by step: a proof, a rearrangement, a derivation.' },
  { id: 'data', purpose: 'Show quantities: bars, a plot, a number line, a table that changes.' },
  { id: 'pattern', purpose: 'Reveal a rule in a sequence: terms appear, the step between them is marked, the formula follows.' },
  { id: 'process', purpose: 'Show a mechanism: input, rule, output, and what flows between them.' },
  { id: 'story', purpose: 'Tell an anecdote or history with figures and places, not paragraphs.' },
  { id: 'recap', purpose: 'Gather the key objects of the episode back on screen and connect them.' },
  { id: 'transition', purpose: 'Carry the eye from one idea to the next: the last hero recedes, the next one arrives.' },
]

export const BEAT_IDS = BEATS.map((beat) => beat.id)
export const isBeat = (value) => BEAT_IDS.includes(value)
