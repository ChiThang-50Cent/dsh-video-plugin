# General-purpose video production architecture

## 1. Separation of concerns

- **DSH plugins**: executable capabilities and Agent Presets. DSH owns models, context, shell, skills, delegation, permissions and session persistence.
- **DSH skills**: procedural instructions loaded selectively. They are not processes, renderers or substitutes for subagents.
- **Video project**: immutable sources, production mode, narration/review evidence, shot plans, audio, scene data and QA for one series/episode.
- **Adapters**: the built-in Skia adapter is the default for code-animated 2D scenes when preflight passes. FFmpeg handles encoding, compositing and delivery; Remotion, browser SVG/Canvas, Blender or others remain opt-in when installed and verified. Rendering engine and video encoder are independent choices. Use the execution-context preflight's real-encode recommendation for final encoding and report CPU encoding with its reason; GPU hardware evidence alone does not verify a TTS provider.

## 2. Workflow

Input → root research and narration → parallel independent G0 and student checkpoint → audio preflight, synthesis and speech check → root storyboard and independent checkpoint → root scenes and deterministic layout checks → render → master speech and independent sharded cue checkpoint → release and final report. The root runs `studio-status.mjs <episode> --prompt` at the start, after compaction and between stages. Autonomous production is the default; supervised mode retains approvals.

For narrated/mixed production, storyboard cues map every spoken segment and each internal visual change to a segment start, measured phrase onset or attributed listened timestamp. `time-speech.mjs` obtains word timings only when needed; `build-cues.mjs` binds the resolved scene-local cue map to narration, segment/audio hashes and timeline. Scene `api.cue(id)` and worker briefs share that map. Missing, ambiguous, stale and unused cues fail before certification; the cue binding participates in render-cache keys.

An episode render also writes a candidate receipt binding actual master bytes to current source/import/asset/style/cache fingerprints. `preview-cues.mjs --master <candidate>` verifies it, cuts real AV clips and creates PENDING review evidence. Narrated/mixed release requires exact, hash-current per-cue observations; `audio.sync` stream-start checks and cue lookups do not prove semantic alignment. The mechanical gate checks evidence consistency, not the truth of a reviewer's observations.

Synthesize speech before rendering; `synthesize-narration.mjs` loads the VieNeu model once and runs segments sequentially in one GPU process. The episode renderer runs scenes as up to three parallel child processes (`--concurrency`), checks available RAM, and records encoding and priority choices. Auto rendering selects a GPU engine when available, otherwise CPU with a reason; explicit GPU requests fail if unavailable.

**G0 has two gates.**

- **Mechanical integrity**: schema versions, SHA-256, references, required fields, through-line/section coverage, claim evidence and narration locations, review evidence locations/finding structure, exact segment coverage and pronunciation overrides.
- **Editorial/content**: a complete-script evidence review with per-criterion citations, resolved findings, complete section coverage, cited high-risk claims and handling of high-confidence editorial defects.

`scripts/validate-narration.mjs` can run `--integrity`, `--editorial` or both. A PASS means evidence is structurally complete and consistent, not that a claim is true. G0 requires `centralAnswerEvidence` and `coldOpenNumbersChecked`, and applies house-style lint from `library/styles/<style>/lint.json`, merged with workspace rules. Revisions archive the old script and review; evidence tied to unchanged sections can be carried with verified provenance, while changed sections and full-script continuity require review.

**Modes and approval.** Narrated/mixed require script and audio checks; silent/text-only need no fake narration. Checkpoint records are artifact-hash-bound. `"supervised"` retains TTY narration, visual-style and storyboard approvals; narration approval binds current narration and audio hashes.

Exhausted QA and review budgets become open records in `qa/issues.json`. Production continues without manual intervention. Status advances past waived gates, release reports warnings, and the final report lists the known limitations.

## 3. DSH coordination

Exhausted QA and review budgets become open records in `qa/issues.json`. Production continues without manual intervention. Status advances past waived gates, release reports warnings, and the final report lists the known limitations.

DSH children start in the caller's Session workspace; task paths may name subdirectories, but the model-facing delegation tool has no `cwd` override. Use absolute paths or shell `workdir` for command location, not to move the Session. Under `workspace-write`, the writable boundary follows the Session workspace; a data root outside it needs an authorized writable-root grant.

Independent cue review uses one reviewer child per contiguous shard of the PENDING rows of `qa/cue-review.json` (one shard per eight pending cues, assigned by `preview-cues`). Reviewers fetch at most three pending cues at a time with `review-cue.mjs next` and persist each verdict immediately with `review-cue.mjs record` (locked, atomic write), so a long review never depends on images that the harness later evicts from context. A reviewer never re-judges a recorded cue; `studio-status` stays at `independent cue review` while rows are PENDING. After a re-render, `preview-cues` archives the previous review and carries evidence for unchanged scenes. Each dispatch uses fresh valid child identities.

The root checks claims against evidence. Independent accuracy and listener reviewers examine the same narration hash. Use `revise-narration.mjs` after review, and follow the targeted checkpoint policy for changed regions and previous findings.

## 4. Workspace tree

```text
video-studio/                  # code root (may be read-only if installed)
  AGENTS.md
  skills/
  kit/                         # project/production/throughline/claim/review/segments/scene contracts
  scripts/
  library/                     # built-in catalog, narration styles and the default visual style; copied to a data root on init
  projects/                    # only when dataRoot == codeRoot
  .cache/
<dataRoot>/
  library/
    catalog.json
    templates/
    scenes/<id>/{source,preview,qa}
    styles/<id>/{style.json, notes.md, optional source}            # narration (voice/writing) references
    visual-styles/<id>/{style.json, fonts/, refs/, notes.md}       # render look; project/episode visualStyle selects one
  projects/
    <series>/
      project.json             # visualStyle (series look), styleRefs (narration references)
      episodes/<ep>/
        production.json        # mode/risk, approval, targetDurationSec, frame; optional visualStyle, voicePackage and tempo overrides
        request.md
        execution-brief.md
        throughline-map.json    # narrated/mixed
        narration.md
        claim-check.json
        narration-review.json
        narration-revisions/    # archived revisions
        visual-brief.md         # silent/text-only
        storyboard.json
        timeline.json
        assets/{original,derived}
        audio/{manifest.json,segments.json,narration/*.wav,stems/}
        scenes/
        qa/{speech.json,cue-review.json,agent-gates/,feedback.json,issues.json}
        reports/{metrics.json,final-review.md,editorial-suggestions.*}
        exports/master.*
        work/                   # worker sandboxes/scratch
  .cache/
```

`init-workspace.mjs` creates the data tree and overlays missing built-in styles/catalog; it never overwrites. The shared resolver uses explicit > env > config file > nearest initialized workspace ancestor or cwd. Relative explicit and env overrides resolve against cwd; config values resolve against the config file directory.

## 5. Ownership and promotion

| Artifact | Owner | Stable? | Promotion |
|---|---|---|---|
| source original | user/owner | immutable | never automatic |
| narration/throughline/claims/review | producer + independent reviewer | canonical | not a template |
| segments/timeline/audio manifest | producer/audio step | canonical | not a template |
| A template instance | producer | canonical | existing template |
| B modified scene | producer after integration | canonical on acceptance | only after QA/parameterization |
| C scene code | root author | canonical on acceptance | only after repeat-use judgement |
| previews/snapshots | QA | rebuildable evidence | keep representative accepted frame |
| master.* | producer | immutable release | never overwrite without versioning |

Only a QA-PASS, hash-recorded scene with clear limitations/version/backend compatibility is promotable. `promote-scene.mjs <catalog-id> <scene-code> <preview> <qa-report>` takes the episode's PASS `qa/cue-review.json` for narrated/mixed or saved zero-issue `check-layout.mjs <scene> --json` output for silent/text-only. It stages copies, rejects invalid QA/collisions/escapes and atomically updates the catalog without overwriting an accepted id.

## 6. Reuse and cache

Reuse priority: adequate A → B with the smallest diff → C. Audio reuse requires a matching text, pronunciation, voice, engine/settings and language fingerprint and verified file hash, including across segment ID shifts. Rendered scenes cache by source, imports, assets, renderer settings and style; the normalized narration track caches by chunk bytes and target. An untrusted cache is a MISS.

The active visual style (`production.json` > `project.json` > `default`) is resolved per render and exposed as `api.theme`. Its SHA-256 enters the scene cache key and render receipt, so a style switch re-renders and re-checks affected scenes.

## 7. Scene types

Text reveal, formula, graph, number line, arithmetic/pattern, diagram, quote, map, timeline, photo pan/zoom, archival b-roll, lower-third, split comparison, UI capture, closing card. Store purpose separately from backend. A template without an installed adapter is not reusable.

The Skia scene module exports `meta` (`id`, `durationSec`, `width`, `height`, `fps`) and deterministic `draw(ctx, t, api)`. The adapter supplies text, TeX formula, axes, plots, animation and annotation helpers, a token-driven cinematic layer and `api.theme`. `render-scene.mjs` records `<out>.render.json` or renders snapshots. The episode renderer consumes contiguous frame-aligned timeline entries and audio chunks, normalizes loudness and enforces it on the encoded master; it does not run TTS.

## 8. QA, release and reporting

- **G0** as above.
- **G1** static contract/IDs/timing.
- **G2** geometry/safe areas at decisive timestamps.
- **G3** targeted motion/audio preview; frozen frames, silence, clipping, determinism.
Exhausted QA and review budgets become open records in `qa/issues.json`. Production continues without manual intervention. Status advances past waived gates, release reports warnings, and the final report lists the known limitations.
- **Media QA cost boundary**: `qa-media.mjs` is optional diagnostic analysis; `--quality` and `--subtitles` target additional checks. It is not a release gate.
- **Final review and feedback**: `final-report.mjs <episode>` writes `reports/final-review.md` with master, release status, watch points and unverified judgments. `record-feedback.mjs <episode> --at <mm:ss|sec> --note "..." [--kind visual|narration|audio|other]` writes `qa/feedback.json` and appends `<dataRoot>/library/regressions.jsonl`; open items route to feedback fixes.
- **Metrics**: use `collect-metrics.mjs` on persisted DSH session logs, following workers. Separate wall-clock, active turns, tool execution/overlap, observed model latency, multi-agent overlap, worker concurrency, tokens/cache, retries, failed jobs and image reads. Missing measurements stay unavailable; no manual estimates labelled measured.
