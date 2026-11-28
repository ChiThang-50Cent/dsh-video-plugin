# Visual styles

`library/visual-styles/<id>/` holds swappable looks for rendered scenes. They are separate from `library/styles/`, which holds narration (voice/writing) references.

| Path | Role |
|---|---|
| `style.json` | Tokens: `schemaVersion: 1`, `id` (must equal the directory name), `name`, `colors{}`, `typography{role: {family, size, weight, style}}`, optional `layout{}`, `motion{}`, free-form `tokens{}` and `fonts[]`. |
| `fonts/` | Font files declared in `style.json.fonts` as `{ "family", "file": "fonts/X.ttf", "license" }`. Ship only fonts whose license allows it (OFL etc.). |
| `refs/` | Reference frames, contact sheet and palette from `scripts/extract-style-refs.mjs`, with a rights note. Inspiration only; never copy a third-party design one-for-one. |
| `notes.md` | What the look is for and why tokens were chosen, with the sections `Frame`, `Type`, `Diagrams and data`, `Motion` and `Do not`. |
| `examples/*.mjs` | Reference scenes (recipes) in the style: they teach grammar, never content. Each opens with a comment block (`Use when:`, `Avoid when:`, `Keep:`, `Change:`), keeps every label, number and count in `export const params` and draws from `api.params`. |
| `examples/manifest.json` | Maps each reference to the beats it teaches, its `domain` (the subject of its placeholder content), `teaches` (one sentence on the grammar it shows), `variant` (param overrides for a stress render: longer labels, more or fewer items), optional `refs` frames it derives from, optional `cues` (scene seconds standing in for an episode's resolved cues, so a narrated reference renders on its own) and its `golden` contact sheet `examples/<id>.png` with the source and style hashes it was rendered from. |
| `check.json`, `approval.json` | Written by `check-visual-style.mjs` and by the user's `preview-visual-style.mjs --approve`, bound to the package hash. Never written by hand. |

### Beats and readiness

Storyboard scenes, reference scenes and catalog entries share one beat vocabulary (`scripts/lib/beats.mjs`): `title`, `build`, `compare`, `transform`, `data`, `pattern`, `process`, `story`, `recap`, `transition`. A style is ready for production when every beat has references from at least two domains, one reference is narrated (`cues`), every golden sheet is current, every reference has its header comment and a `params` export, every reference passes `check-layout` with no issue or warning both as written and with its `variant`, `notes.md` has its sections and, when the style has `refs/`, they carry a rights note. `studio-status` stops at `visual style` until `check-visual-style` passes for the current package and at `style approval` until the user approves it (skipped for autonomous episodes); `--release` requires both. The storyboard design check reports a beat no reference teaches. Any change to the package (a token, a reference, a golden sheet) changes its hash, so the user approves again. The check proves coverage and layout, not taste: the user's approval of the golden sheets is the quality gate.

References use neutral placeholder content from unrelated domains, never an episode's content: a worker who sees one beat drawn in two different subjects copies what they share (entry, focus, recede, resolve) rather than the subject, and a single example, or several on one topic, gets copied. `check-layout` flags an episode scene that draws a label of three or more words identical (ignoring case and punctuation) to a string written in one of its style's references (`copied-reference`); it does not catch paraphrases or partial copies, which the cue reviewer's `onStyle` and the user's review still judge. `render-scene.mjs` and `check-layout.mjs` take `--params <json>` to render a recipe with other content.

A scene worker gets `notes.md` and every reference and golden sheet for its scene's beat, with their domains (plus the narrated reference for narrated work), not the whole folder. Cue reviewers judge `onStyle` against the same golden sheets.

```bash
node scripts/render-style-examples.mjs <id> [--only a,b]   # render golden sheets, record their hashes in the manifest
node scripts/check-visual-style.mjs <id> [--json]          # writes check.json; exit 1 on issues
node scripts/preview-visual-style.mjs <id>                 # review/style-sheet.md: every reference per beat, with domain and grammar
node scripts/preview-visual-style.mjs <id> --approve       # the user, in their own terminal
```

Golden freshness binds each recipe, style, manifest cue times and golden frame times. Re-render after changing any of them. Frosted Glass uses `colors.activeStructure` for high-contrast foreground structure; panes are optional.

Every style defines the core colours `background`, `ink`, `muted`, `line`, `accent`, `structure`, `success` and `error`, so any scene renders under any style; add more names freely. At least one typography role is required; roles are free-form, with `headline`, `body`, `label` and `data` conventional. `theme.font(role)` falls back to `body` or the first role. Ids are lowercase slugs (`[a-z][a-z0-9-]*`, at most 64 characters).

The cinematic layer of the scene API reads these optional `tokens`: `backdrop` (`"studio"` = vertical falloff from `panel` to `background` plus an overhead key light of strength `keyLight`), `light` (`"r,g,b"` key-light colour, default the accent), `paneAlpha`/`paneEdge`/`radius` (frosted-glass `pane()`; without `paneAlpha` a pane is a solid `panel` fill), `vignette` and `grain` (applied by `finish(t)`; grain is seeded per frame, so renders stay deterministic). `recede(level, paint)` reads `motion.recedeScale` (default 0.62) and `motion.recedeBlur` (default 6 px).

## Where a style is found

1. `<dataRoot>/library/visual-styles/<id>/` (the workspace, editable);
2. the built-in copy in the installed bundle (`default`, `frosted-glass`).

A workspace package with the same id shadows the built-in one, so customizing `default` means editing or creating `<dataRoot>/library/visual-styles/default/`. `init-workspace.mjs` copies `default` into a new workspace and never overwrites an existing one.

## Selecting a style

`production.json.visualStyle` (one episode) overrides `project.json.visualStyle` (the series), which falls back to `default`. `render-scene.mjs`/`render-episode.mjs --visual-style <id>` overrides both for a single render (previews, comparisons). Scenes read `api.theme` (`colors`, `typography`, `layout`, `motion`, `tokens`, `font(role, overrides)`), and the renderer registers the declared fonts before the scene loads.

## Add

```bash
node scripts/new-visual-style.mjs <new-id> --from <existing-id> [--name "..."]
node scripts/extract-style-refs.mjs <id> <video-or-image...> --rights "<who owns it, how it may be used>" [--at 12,40,95] [--count 6]
```

`new-visual-style` copies `style.json`, declared font files, `fonts/`, `notes.md` and `examples/` (not `refs/`, `check.json` or `approval.json`) from `--from` (default `default`) and refuses an existing id; the copied golden sheets are stale until re-rendered under the new tokens. `extract-style-refs` reads local files only, writes into an existing package and records the rights note; it does not change tokens. Read `refs/contact.png` and the palette (mean colour and share per cluster) in `refs/refs.json`, then set the tokens yourself.

A style built from references: `extract-style-refs` → tokens and `notes.md` → two recipes per beat in unrelated domains, each written by a fresh child from the refs and notes → `render-style-examples` → `check-visual-style` → the user's approval. A promoted catalog scene is real episode content, so it stays in the catalog for B reuse and does not join the references; to teach its grammar, write a recipe with placeholder content in another domain.

## Edit

Edit `style.json` (and `fonts/`, `notes.md`). Validation runs on every render and fails with the reason: wrong `schemaVersion`, id/directory mismatch, missing core colour, no typography roles, typography role without `family`, non-positive size, font file missing or outside the package (including after symlink resolution). Declared fonts may live anywhere inside the package. The style hash covers `style.json` and every declared font file, so after an edit:

- `render-episode` re-renders exactly the scenes rendered under the old hash (the cache key includes it);
- release fails until the master is re-rendered under the new style (the render receipt records the style hash);
- a released master is never touched; render the restyled cut to a new output path.

## Switch

Change `visualStyle` in `project.json` (whole series) or `production.json` (one episode), then re-render as above. Preview first without editing files: `node scripts/render-scene.mjs <scene.mjs> --visual-style <id> --snapshots-only --frames 2,6 --frames-dir /tmp/preview --contact-sheet /tmp/preview/contact.png`.

## Delete

There is no delete command: remove the directory. First make sure no `project.json`/`production.json` names it; otherwise the next render stops with `visual style "<id>" not found` rather than silently falling back. Deleting the workspace `default` reverts to the built-in `default`. Released masters and their QA records are unaffected, but re-rendering such an episode needs a style that exists.

## Scope

Only scenes that take their look from `api.theme` restyle. A scene with hard-coded colours or its own font registration keeps its look under any style; port it to `api.theme` before relying on a style switch.
