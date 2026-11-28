# Writing for the voice: pauses and rhythm

Read this when drafting or revising narration that a speech engine will read. `narration-style-vi.md` decides what to say; this file decides how it will sound. An engine does not fix a bad sentence while reading it: it breathes where the punctuation is and stresses where the sentence ends.

## Punctuation is the only pause control

The studio's engine (VieNeu) takes no break tags. Pauses come from punctuation and from the timeline:

| Boundary | What you get |
|---|---|
| comma, `;`, `:` | the engine's own short breath, about 0.2 to 0.35 s |
| `.` `!` `?` | a sentence pause: synthesis pads every sentence join to `pacing.sentenceSec` of total silence (default 0.6 s) |
| new segment (paragraph) | `pacing.gapSec` of added silence on top of the clip edges (about 0.2 s), so about 0.8 s at a 0.6 s gap |
| new scene | `pacing.sceneGapSec` of added silence while the previous scene holds on screen |
| a beat you want the viewer to think through | the storyboard scene's `pauseAfter: { "<segment-id>": 1.2 }` |

`pacing` lives in the series `project.json`; an episode's `production.json.pacing` overrides it. The narration preview, synthesis and the timeline all read it (`scripts/lib/pacing.mjs`), so what the user approves in the preview is what the video plays. Defaults: sentence 0.6, gap 0.35, scene gap 0.8 s.

Keep the ladder: comma < sentence < paragraph < scene ≤ beat. Read speech marks a sentence end with a clearly longer pause than a comma, and a topic change longer again; when every boundary sounds the same, the listener cannot hear the structure. Tempo and pauses are separate controls: a slower voice does not add the missing sentence pause, and a faster one does not remove a beat.

So: if the listener should stop, end the sentence. Do not chain three clauses with commas and hope for a breath. Do not write `...` or extra spaces to make a pause: engines ignore them or read them oddly.

## Sentences

- One idea per sentence, about 10 to 25 words. `validate-narration` warns above 30 words: the engine flattens the intonation and is more likely to drop a clause.
- One breath group is the words between two pauses. Keep it short: in read speech a pause comes every few words, and the validator warns at more than 20 words without a comma. Break at a meaning boundary (before `nên`, `vì`, `nhưng`, after the subject phrase), never inside a tight phrase such as a number and its unit.
- Put the referent before the claim about it: name the object on screen, then say what is true of it.
- Put the word that matters last; that is where the voice lands. `…tức là bốn mươi mốt bình phương.` lands; `Bốn mươi mốt bình phương là cái ta vừa tính.` buries it.
- No asides in parentheses or between dashes. Make the aside its own sentence or cut it. The validator warns on both.
- Avoid a run of four or more fragments (`Ta có ba. Bình phương là chín.`): it sounds like reading slides. Join the steps with the reason that links them.

## Paragraphs and segments

- One paragraph is one move of the argument and usually one TTS segment. Keep it under about 90 words (the validator warns above that): the engine's prosody drifts on long input, and the viewer gets no breath.
- Open a paragraph with the turn (`Nhưng…`, `Vậy thì…`, a question), not with a recap.
- After a question you want the viewer to try, or a key result, ask for a beat with `pauseAfter` in the storyboard (about 1 to 1.5 s, while the result stays on screen) instead of padding the text. End that segment on the result so the beat follows it. Plan at least one beat per minute; most episodes so far had none.

## Numbers, letters and terms

- Write every number in words in `spokenText` (the studio already does this). Long numbers are where engines fail most; check every number with `check-speech.mjs`.
- Variable letters get Vietnamese names (`n` → `nờ`) through `spell-letters.mjs`.
- English terms are fine when they are the word the audience uses (`function`, `loop`), but say them once, then keep the same word.

## Check by ear

Listen to two or three segments of every new take before batch work. ASR (`check-speech.mjs`) catches dropped words and wrong numbers, not monotony, rushed endings or a missing breath; only a listener does.
