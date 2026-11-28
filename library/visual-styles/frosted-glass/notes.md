# Frosted Glass — art direction

Draw a prominent, readable hero in a dark graphite studio. Use frosted glass as optional context, not the subject.

Reference scenes (recipes) live in `examples/`; `examples/manifest.json` maps each to the beats it teaches (title, build, compare, transform, data, pattern, process, story, recap, transition), the domain of its placeholder content and its golden contact sheet `examples/<id>.png`. Every beat has recipes from at least two unrelated domains, and none uses an episode's content. A scene worker gets every recipe for its beat: take what they share (how the hero enters, takes focus, recedes and resolves), never their content, numbers or labels, and compare your contact sheet with the golden ones before you finish.

## Frame

- `api.backdrop()` first: graphite falloff plus the overhead key light. `api.finish(t)` last: vignette and fine grain. Never paint a flat background.
- Make the hero diagram or object itself 45–65% of frame width. Place it centrally or on a thirds line.
- Use panes only when useful for context. Never nest a pane inside a pane.

## Type

- Headline (Noto Serif Display) for the one number or phrase that carries the beat, 104–140 px, one line.
- Semantic labels and numbers are at least 36 px at 1080p; prefer 40–44 px.
- Keep body copy short and at least 36 px.
- Draw formulas with `api.formula`; use 56–72 px or larger for fractions.
- Use at least 36 px for code; keep the active line distinct.

## Motion grammar

- **Arrive:** panes rise 30–40 px while fading in; text reveals glyph by glyph with `tracked(..., { progress })`.
- **Focus:** the active pane is sharp and full opacity; everything else recedes with `api.recede(level, paint)`: scale `motion.recedeScale` (0.62), blur `motion.recedeBlur` (6 px) + 3 px per further step, opacity ×0.7 per step. Animate `level` between 0 and 1 rather than swapping states.
- **Split / compare:** a thin bloom seam of `tokens.light` opens on the pane, the pane separates into parts, the part that is dropped recedes into the background, the kept part slides to centre and grows into the new hero pane.
- **Resolve:** older panes fade out completely; the conclusion arrives on a fresh pane with the formula.
- Ease everything (smoothstep or cubic in-out), 0.5–0.8 s per move. No pops, no hard cuts, no bounces, no rotation.
- **Same meaning, same motion:** within an episode, things that mean the same arrive and leave the same way; a reversed arrival means undoing or cancelling.
- **Order of arrival:** stable frame first (pane, axes, labels), then the marks, then the one result the beat is about, last and alone. Stagger a group 0.1–0.2 s per item instead of revealing it at once.

## Diagrams and data

- The hero of a beat is the thing the narration is about, drawn: bars, blocks, a staircase, a jar, a number line, a graph. Words label it; they do not replace it.
- Use `colors.activeStructure` for important structural marks; keep secondary detail subdued. Highlight one active item with accent.
- Size the actual hero, not its pane, to 45–65% of frame width. Attach values to marks.
- Grow, split and recombine marks to follow the narration (a bar rising, two staircases joining into a rectangle); that motion is what answers a static hold.

## Colour

- Ink `#f2f0ec` on glass; muted grey for ranges and units; `tokens.light` (warm champagne) only for light: seams, glows, the key light. `accent` marks at most one thing per beat.

## Do not

- Do not use panes as compulsory containers or nest panes.
- Do not stack many labels or bullet lists on a pane.
- Do not use the warm light as a text colour for body copy.
- Do not fill shapes with flat opaque grey (`structure` at full alpha); it reads as a placeholder.
- Do not span a pane across the full frame width to hold one line of text, and do not write the narrated sentence on screen.
- Inspect settled hero frames at full size and phone size. Remove narration sentences from the screen.
