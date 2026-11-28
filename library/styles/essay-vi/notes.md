# Style notes: Vietnamese explainer essay

Rules alone do not transfer a voice; the exemplars do. **Before drafting, read every file in `examples/` in full**, in order, then write the new script. Use them as few-shot demonstrations of moves, rhythm and density. Never reuse their topics, examples, metaphors or sentences.

## How the analysed reference is built

The source video (see `reference.external.md`) runs 13 minutes in eight chapters of 1–2 minutes. Its measured pace is about 195 spoken words per minute (175–207 per chapter, counted from automatic captions); a human narrator, not a TTS rate. Arc:

| Time | Move |
|---|---|
| 0:00 | Cold open on a physical prop, present tense, first person. State and puncture the familiar answer, then reframe the question. No greeting. |
| 1:01 | Thesis, explained plainly with a counted progression, then named; its key condition is isolated. |
| 2:31 | Where the thesis fails: one-off everyday cases. The opposing reply is steelmanned before it is shown to be insufficient. The prop from the opening returns. |
| 4:08 | Antithesis, the likely objection ("nghe có vẻ lỏng lẻo"), and the constraint that answers it, anchored by two named people. |
| 5:47 | A tool taught through one metaphor and a local example, without a spoken formula. |
| 7:59 | The trap: the viewer is asked to guess, then the answer is reached by counting people. |
| 9:53 | Synthesis: the apparent conflict dissolves; the formal rules say how to compute, not what the number means. |
| 11:32 | A deeper question, then the ending reinterprets the opening number. A one-line thanks. |

## The moves (numbered as in the exemplar annotations)

1. Cold open on a concrete micro-scene or object; no greeting, channel intro or agenda.
2. Familiar answer, then "khoan đã": puncture what the viewer already believes.
3. Reframe the real question with a concrete question that pulls forward.
4. Section headings are claims: the section's takeaway as a sentence. They double as YouTube chapters and on-screen section cards.
5. Thesis → limits → steelman → antithesis → synthesis → one deeper question, where the topic has two views. A how-it-works topic uses problem → naive fix → why it fails → real fix.
6. Each section ends with a forward hook that the next section closes.
7. One central metaphor per big idea, introduced once and reused; say where it breaks.
8. Formula-light speech: meaning in words, formulas and code only on screen.
9. Count concrete things instead of quoting abstract rates.
10. Ask the viewer to guess, pause, then reveal.
11. Vietnamese everyday examples when they carry the point.
12. A short, checkable human/history anchor (name and year), never a biography.
13. One narrator voice: `mình` speaks to `bạn`, with occasional stated opinions followed by content.
14. The ending reinterprets the opening object or number; no recap list.

Address note: this package deliberately uses `mình`–`bạn`. That is a project convention under `narration-style-vi.md`; keep it consistent for the whole episode and do not mix in `các bạn` or `quý vị`.

1. Treat `throughline-map.json` `promise` as planning only; never speak it.
2. Wrong: “Mình hứa hai điều…” Right: ask a concrete question that pulls forward.
3. Check every number in the cold open for consistency.
4. Answer the central question with a concrete hand-test the viewer can follow.

## Do not

- Reuse the reference's or the exemplars' topics, examples, metaphors or wording.
- Force the dialectic arc onto a topic without two genuine views.
- Use a forward hook that promises something the next section does not deliver.
- Treat this package as a factual source: every claim still goes through `claim-check.json`.
- Imitate the reference channel's identity (name, logo, look).
