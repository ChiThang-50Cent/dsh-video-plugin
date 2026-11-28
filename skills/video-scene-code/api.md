# Scene API

Export `meta = { id, durationSec, width, height, fps }` and synchronous, deterministic `draw(ctx, t, api)`. Dimensions and fps are positive; dimensions are integers. `t` is scene-relative seconds; `ctx` is a Canvas 2D context reset before each draw. Draw directly or use the helpers below. Use `api.cue(id)` for every narrated cue; it returns the scene-relative onset in seconds, rejects unknown IDs, and is available when cue context exists. `api.params` merges exported `params` with command overrides. `api.theme` contains `colors`, `tokens`, `motion`, `bodyFont`, and `font(role, overrides)` (a CSS font string).

All coordinates and sizes are pixels. Boxes below are `{x,y,width,height}` unless stated; functions returning nothing return `undefined`. Options are optional; colors default to the active theme. Use returned boxes to place elements.

## Frame

1. Use the card's `production.json` frame width, height, fps and platform; match them in `meta`.
2. Place every element using `api.anchor` or `api.layouts` boxes. Wrong: `x = 470`. Right: `api.anchor(2, 0, {span: {cols: 2}})`, then use the box centre.
3. Keep text and formulas inside those boxes and outside safe margins.
4. Use `api.grid[row][col]` for a single cell. Indices are zero-based, 0–5.
5. Use `api.anchor(col, row, {span: {cols, rows}})` for a box spanning cells; both spans default to 1. Invalid or overflowing spans throw.
6. Use `api.layouts.heroCaption()` for `{hero, caption}`, `api.layouts.stacked()` for portrait `{top, bottom}`, and `api.layouts.split()` for landscape `{left, right}`. Each returns safe-area boxes.
7. For a box centre use `box.x + box.width / 2` and `box.y + box.height / 2`. The middle two columns together centre on the safe area; symmetric side margins centre on frame width / 2.
8. Scale text minimums in pixels by the frame's short side / 1080.

## Timing and composition

- `easing.linear(p)`, `easing.easeInOut(p)`: clamp progress to 0–1 and return linear or smoothstep progress.
- `fade(t, start=0, duration=1)`: eased opacity; `crossfade(t, start=0, duration=1)` returns `{incoming,outgoing}`. Nonpositive duration steps at start.
- `tween(from, to, progress, easing=easing.easeInOut)`: interpolated number, array or numeric object of the same shape.
- `backdrop()`: draw style background. `finish(t, {vignette, grain})`: overlay style finish; defaults come from theme tokens.
- `light(x,y,radius, {color,alpha=0.15})`: radial light; color is hex or RGB string. `bloom(paint, {blur=18,strength=0.8})`: draw blurred additive and sharp copies. `defocus(amount, paint)`: draw with blur above 0.3 px.
- `recede(level, paint, {x,y})`: scale, blur and dim around anchor (default canvas center); theme motion controls depth.
- `pane(x,y,width,height, {blur=0,alpha=1,radius})`: style panel; returns box. `highlight(x,y,width,height, {color,lineWidth=3})`: outline; returns box.

## Text and formulas

- `text(value,x,y, {size=48,color,font,weight='normal',maxWidth=Infinity,lineHeight=size*1.2})`: wrapped body text, y is first baseline; returns box and `baseline`.
- `tracked(value,x,y, {role='label',size,weight,style,track=0,align='left',progress=1,color})`: spaced role text, y is baseline; returns `{x,y,width,baseline}`. Align is left, center or right.
- `formula(tex,x,y, {size=48,color,align='left',maxWidth=Infinity})`: TeX, y is top, x is alignment anchor; shrinks to fit and returns box plus baseline. `measureFormula(tex, {size=48})` returns `{width,height,ascent}` without drawing.
- `formulaRow(parts,x,y, {size=48,color,align='left',maxWidth=Infinity,gap=size*0.22})`: common baseline y; parts are TeX strings or `{tex,color,alpha}`. Returns box, `baseline`, and `parts` boxes.

## Diagrams

- `axes({x=0,y=0,width=400,height=300,xMin=-5,xMax=5,yMin=-3,yMax=3,xStep=1,yStep=1,color,lineWidth=2,labels=true,fontSize=18})`: returns box and `mapX`, `mapY` coordinate functions.
- `plot(fn, {x=0,y=0,width=400,height=300,xMin=-5,xMax=5,yMin=-3,yMax=3,progress=1,samples=200,color,lineWidth=4})`: clipped graph of `fn(x)`; returns box.
- `arrow(x1,y1,x2,y2, {color,lineWidth=3,headSize=14})`: draws an arrow.
- `glassBlock(x,y,width,height, {tone='structure',alpha=1,radius})`: styled block; tone is a theme color name or hex; returns box.
- `bars(values, {x=0,y=0,width=800,height=400,max,gap=0.28,progress=1,highlight=[],labels=false,labelSize=32,tone='structure',format})`: returns boxes with `value`; highlight is an index or array, format maps value to label.
- `unitBlocks(columns, {x=0,y=0,unit=24,gap,columnGap,origin='bottom',progress=1,highlight=[],tone='structure'})`: each count makes a column; origin may be `top`; returns column boxes with visible `count`.
- `counters(count, {x=0,y=0,radius=14,columns=10,gap,progress=1,highlight=[],tone='accent'})`: token grid; returns grid box.
- `numberLine({x=0,y=0,width=1000,min=0,max=10,step=1,labelEvery=1,labels=true,labelSize=26,marks=[],progress=1,color})`: marks are `{value,label,tone,labelSize}`; returns `{x,y,width,mapX}`.

## Board (`api.board`)

Line-diagram primitives sized from the style's typography roles, coloured from its tokens and animated with one motion grammar (Manim conventions). Colours are theme names (`'accent'`, `'muted'`, `'highlight'`) or hex. Sizes and settings in px are style px at 1080p; the board scales them. Every drawing call takes `progress` (0–1; draws on, writes or fades in) and `alpha`. When the style's notes say so, compose the whole scene from these calls: never hand-draw rings, arrowheads, axes, tables or math runs.

Timing:
- `smooth(p)`: Manim's smooth rate function. `phase(t, start, duration=1)`: eased progress of one action.
- `stagger(t, start, count, {duration=1, lag=0.2})`: per-item progress, each item delayed by `lag` of its run (Manim's lag_ratio).
- `pulse(t, start, duration=1)`: 0 → 1 → 0. `enter(t, start, {duration=0.6, dx=0, dy})` and `exit(...)`: `{alpha, dx, dy}` for a fade with a short travel.
- `space`: `{small, mediumSmall, mediumLarge, large}` gaps (14, 34, 68, 135 px at 1080p); use them between objects and labels. `size(role)`: the role's px size.

Text and math:
- `math(spec, x, y, {role='data', size, scale=1, align='left', color, tones, progress=1})`: an expression on baseline y. Single Latin letters are italic variables; `x^2`, `x^{n+1}`, `a_0` set scripts; `-` is a minus sign, `*` a times sign. `progress` writes it left to right. Separate terms with spaces (`'(-1) × (-1) = 1'`); each term is a unit for `find`, `morph` and the layout check. `tones` colours terms by meaning: `{'(-1)': 'secondary', '1': 'accent'}` (keys are whole terms as written). Returns box, `baseline`, `size` and `find(part, nth=0)` → box of a sub-expression.
- When the style sets `tokens.mathEngine: "tex"`, every board expression (`math`, `steps`, `morph`, `transform`, `table`) is typeset per term in TeX (Computer Modern, like Manim); the spec syntax is the same.
- `label(value, x, y, {role='label', align, color='muted', progress})`: words, no italics.
- `steps(lines, {x, y, pitch=1.5, align='=', progress, focus, role, scale, tones})`: an equation chain aligned on `=`; `progress` writes lines one after another (or one value per line); earlier lines turn muted unless `focus` names the line to keep. Returns each line's `math` result.
- `morph(fromSpec, toSpec, progress, {x, y, align='center', keyMap, tones, fromTones=tones})`: terms present in both travel to their new place on a shallow arc; the rest fade out early or in late. `keyMap: {'+': '−'}` lets a term change as it moves; a travelling term blends from its `fromTones` colour to its `tones` colour. Returns the incoming expression's box and `find`.
- `transform(steps, t, {x, y, role='headline', scale=1.7, duration=1, tones})`: a derivation in place, Manim style. `steps` is `[{spec, at, note?, keyMap?, tones?, mark?: {at, find?, color?}}]`: one large centred expression that morphs into each next spec at its `at` second; `note` is a muted caption under it naming the move while that step is current; `mark` draws a `surround` frame around `find` (or the whole expression) from `mark.at`. Shrinks to fit the frame. Returns the current box with `find`, or null before the first step.

Strokes and emphasis:
- `line(x1,y1,x2,y2, {color='structure', width, dash=[on,off]})`; `shape(points, {closed=true, fill, fillAlpha})`; `circle(cx,cy,r, {fill})`: drawn on along the path; fills fade in as the outline closes.
- `arrow(from, to, {color='ink', bend=0, gap, width, dash})`: `from`/`to` are points `{x,y}` or boxes (the arrow stops `gap` outside a box); `bend` curves it; the filled head rides the tip. Returns `{start, end, mid}`.
- `ring(box, {color='highlight', clearance})`: a pen circling a term, clear of its glyphs. `surround(box | boxes, {color='highlight', buff, width})`: a rounded frame drawn on clockwise around a result (Manim's SurroundingRectangle); returns the frame box. `underline(box)`; `strike(box, {color='error'})` is the only way to cross out text.
- `brace(box, {side='bottom', text})`; `dimension(a, b, {text, offset})`; `point(x, y, {color, filled=false})`: open circle in the curve's colour.

Diagrams:
- `axes({box, x: {min, max, ticks, name}, y: {...}, origin=true})`: filled arrowheads, few labelled ticks in the `tick` role, 0 once at the origin; draws x, then y, then labels. Returns `{box, mapX, mapY, origin, x, y}`.
- `plot(axes, fn, {color='ink', from, to, dash})`: graph drawn on left to right.
- `numberLine({x, y, width, min, max, step=1, ticks, labels=true|[values], arrows='right'|'both'})`: returns `{mapX, y, x0, x1}`.
- `table(header, rows, {x, y, pitch=1.5, colWidth, focus, align='center'})`: T-shaped divider, italic muted header, rows written one after another. Returns `{cell(row, col), rows, box, colWidth}`.
- `dots(count, {x, y, columns=10, radius=14, filled=false, highlight=[], highlightColor='accent'})`: counting marks dropped in one after another; returns box and `centre(i)`.

## Snapshot and check

Prefix `scripts/` with the studio code root shown in the card's Check command. By default the contact sheet shows each cue at its onset and 0.8 seconds later, up to 12 distinct times; cells are captioned with time and cue ID. Without cues it uses quarter-duration samples. Use `--frames <sec,sec,...>` to choose its times and write individual PNGs, `--frame <sec>` to write one full-size PNG, or `--boxes <sec>` to print recorded text and shape bounds. Times must be within the scene duration.

```sh
node scripts/render-scene.mjs <scene> --episode-dir <ep> --scene-id <id> --frames-dir <dir>
node scripts/check-layout.mjs <scene> --episode-dir <ep> --scene-id <id> --json
```

The checker samples every 0.1 s by default (`--every` changes it). Foreground means alpha ≥ 0.15 and not blurred. These are heuristics; inspect visuals even when the check passes. Exit code 1 means issues; warnings alone do not fail. Repeated or exhausted layout failures record a known issue in `qa/issues.json`; status advances with the latest source and release reports a warning. Each scene assignment resets `work/<scene>/rounds.json` and copies the existing source to `work/<scene>/accepted.mjs` for comparison.

Issues:
- `outside-frame`: text/formula exceeds frame by more than 2 px.
- `outside-safe-area`: text/formula enters a nonzero platform safe margin by more than 2 px.
- `spills-out-of-pane`: text/formula center is inside a pane but its bounds exceed it by more than 2 px.
- `overlap`: two text/formula boxes overlap by more than 1 px in both axes.
- `over-shape`: filled shapes cover more than 15% of a text/formula box, or a stroke's path runs through the glyphs of a text (of one term, for `board.math` text); short or split strokes count. Rings around a term, underlines and arrows that stop outside text pass; `board.strike` is exempt.
- `small-text`: opaque (alpha ≥ 0.6), unblurred foreground text at scale ≥ 0.95 is below 28 px body or 20 px other at a 1080 px short side, scaled by the short side.
- `text-only`: body text with no formula or shape extent ≥ 0.5% of frame for at least 6 s.
- `cue-without-visual`: no foreground onset in the cue window −0.3 to +0.8 s.
- `late-cue-visual`: less than half of a cue's new visual (shape area; text and formulas weigh at least 0.2% of the frame) is complete, at least 60% opaque, at 90% of its final size and settled where it ends up, by cue + 0.8 s, counting onsets from −0.3 s to 0.3 s before the next cue. A fade or stroke that starts on time but finishes later counts as late. Only what is still on screen before the next cue counts: an intermediate step that is replaced is not the cue's idea. A frame around other items (`surround`, a box) weighs only as much as a small label, so a highlight drawn on after the content is fine. A `transform` step is readable once its changing terms reach 60% opacity, about 0.8 of `duration` after its `at`: put `at` on the cue and keep `duration` at 0.8 or less for a step that lands a cue. A cue whose storyboard entry sets `build: "sequential"` is exempt.
- `cue-missing-draw`: a primitive listed in the cue's storyboard `draws` never newly paints (`api.board.<name>` call that inks something) between cue − 0.3 s and the next cue.
- `narration-echo`: body text of at least 6 words has at least 50% of its word trigrams in scene narration.
- `copied-reference`: a drawn label of at least 3 words matches a style-reference string literal, ignoring case and punctuation.

Warnings:
- `static-hold`: recorded layout signature unchanged for at least 8 s; advance the idea, not ambient motion.
- `small-cue-visual`: foreground shape/formula extent is under 4% of frame one second after a cue, when that time is within the scene.
- `off-centre`: portrait foreground union centre is more than 4% of frame width from centre in at least 50% of samples.
- `late-text`: none of a cue's declared text is visible at cue + 0.8 s and one of those strings is recorded later before the next cue or 7 seconds.
- `large-source-diff`: more than 30% of source lines differ from the assignment reference.
- `visual-without-cue`: an onset cluster has no onset in any cue window; onsets at most 0.5 s apart cluster together.
