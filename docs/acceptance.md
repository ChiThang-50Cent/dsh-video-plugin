# Acceptance and safety test checklist

## DSH composition
- [ ] Pinned `dsh --version` prints 0.2.3-alpha.2; profile resolves with Web agent presets.
- [ ] `AGENTS.md` is injected into a session in this checkout and the skill list shows all 9 skills.
- [ ] In a workspace outside this checkout, the 9 skills load and each body states the absolute code/data roots.
- [ ] `/video-produce` loads and writes the request and execution brief. The producer has goal, shell, filesystem and skill tools and authors the episode; independent reviewers use fresh conversations.
- [ ] No package installation, paid services or destructive actions without authorization.

## Narration G0
- [ ] `throughline-map.json` maps every narration section, in order, with purpose/connection/position/takeaway.
- [ ] `claim-check.json` is schema v2: verified claims have evidence/derivation and a real narration location; high-risk claims cannot pass without both.
- [ ] `narration-review.json` is schema v2: all eight criteria pass with cited evidence covering every section; blockers empty; reported findings resolved; current SHA-256.
- [ ] `validate-narration.mjs <ep> --integrity` and `--editorial` each pass; a false two-sided limit with a fake self-review PASS fails editorial, and high-risk work without independent review fails integrity.
- [ ] Independent review is the main editorial pass, not a duplicate scored author pass or mandatory second reviewer. It uses supplied claim evidence first; a concrete gap or contradiction justifies more retrieval. Feedback revisions remain supported with complete-current-script review, no diff-review subsystem and no stale PASS.
- [ ] Open blocking findings fail G0 even when `blockers` is empty; missing claim evidence/location fails.
- [ ] One spoken word change makes the hash stale and blocks audio; `revise-narration.mjs` archives the old script and invalidates segments.
- [ ] `spokenText` 16 → “mười sáu” passes with provenance; `trừ` → `cộng`, changed/omitted numbers and changed display text fail.
- [ ] `draft-only` stops after the reviewed draft; no TTS/scene worker/render.
- [ ] Scene cards direct the root to author, render contact sheets and check layout; dispatch is empty unless `sceneWorkers: true`.
- [ ] `silent`/`text-only` episodes have no fake narration and pass their non-narration gates.

## Workspace and data root
- [ ] `studio-root.mjs` reports distinct code/data roots and no malformed header.
- [ ] `init-workspace.mjs` is idempotent, preserves existing files and copies built-in styles/catalog.
- [ ] An external data root works from an unrelated cwd; a clean npm tarball initializes and resolves built-in styles.
- [ ] A fresh episode is lint-clean but release `INCOMPLETE`, never PASS.

## Audio
- [ ] `audio-preflight.mjs` verifies provider, device/GPU requirement, voice and a short sample; `nvidia-smi` alone is not readiness.
- [ ] Audio paths are episode-relative; every approved segment has exactly one hashed, probeable chunk whose measured duration fits the timeline.
- [ ] Release rejects stale artifacts and conflicting production-mode overrides; unavailable strict audio checks cannot pass.
- [ ] GPU requirement failure stops rather than silently using CPU; jobs have explicit timeout/retry policy.
- [ ] VieNeu preflight runs its sample through `vieneu_batch.py` on the venv python with the default built-in voice, a package's `providerVoice` or a cloned reference. Tempo resolves as `--tempo` > episode `production.json.tempo` > package > 1.0; preflight accepts `--episode` and `--tempo`. Changing voice or tempo re-synthesizes; synthesis loads the model once, refuses CPU, enforces timeouts and reuses only fingerprint and hash matches.
- [ ] Voice packages: `production.json.voicePackage` overrides `project.json.voicePackage`; no selection uses the default built-in voice and a selected package is never replaced; `new-voice.mjs` rejects an unsuitable reference or missing rights/transcript and never overwrites; a package cannot be mixed with `--voice-reference`; switching or re-recording a voice re-synthesizes every segment; release fails unless `audio/manifest.json` records the selected package's current hash, or the default voice when none is selected.
- [ ] `setup-tts.mjs` saves `tts.config.json` only after a passing sample, tests the candidate (not the saved) runtime and keeps the previous file on failure; audio commands then need no engine paths, explicit flags win and another provider's runtime is ignored. `studio-status.mjs` lists missing setup steps in order.
- [ ] `qa-audio.mjs` checks numbers/operators/omissions and optional audio silence/clipping; ASR evidence is not truth.
- [ ] `check-speech.mjs` fails a clip that drops a phrase, changes a number or reads a letter in English, binds each verdict to the clip hash, and release refuses a narrated episode without a PASS for every current clip; `spell-letters.mjs` changes only standalone letters.
- [ ] Approval absent or `autonomous` runs without human stops; `supervised` requires narration, style and storyboard TTY approvals. Changed narration invalidates its approval.
- [ ] After two tracked speech redo rounds, adjudication handles remaining flags; critical mismatches route to narration.
- [ ] `targetDurationSec` is optional, null, or positive and at most 1200 seconds; it is pacing guidance only. An estimate over 1200 seconds fails G0, and measured chunks plus pauses above the cap route to G0 and fail release.

## Scene/render/QA
- [ ] Every scene has A/B/C, source/reference and limitations, or a documented C reason.
- [ ] First promotion into an empty library succeeds; invalid QA/collision leaves the catalog valid; hashes/version/backend are recorded.
- [ ] Checkpoint reviewers run concurrently; scene workers run only when opted in. Depth and concurrency are reported separately.
- [ ] Every scene `meta` matches `production.json.frame`; scene cards and the storyboard preview print frame, safe margins and centre x = width/2; `check-layout` reports text in platform safe margins and warns `off-centre` on a portrait scene shifted from centre. A storyboard entry changed after a render sends its unchanged scene back to `scenes and layout`.
- [ ] Each cue-review round is the master checkpoint round; reviewers are fresh children named `cue-review-<k>-r<round>[-retry][-a<attempt>]`, and ids of another round or shard are rejected. A cue's verdict carries when its scene render, cue text and clip window are unchanged; only pending cues are cut.
- [ ] Reviewers fetch their shard brief with `review-cue brief`; `next` claims the shard for 15 minutes and releases it on DONE. Eight-frame sheets span each cue (−0.5 to +1.6 s, span midpoint, span end), use 2 columns × 4 rows landscape or 4 columns × 2 rows portrait, and record `spanEndSec`; onset must be no later than +0.8 seconds and the hero is judged at the last frame.
- [ ] Static/layout/timing checks pass; full-media QA is optional/targeted.
- [ ] Narrated/mixed storyboard cues cover every spoken segment; start/phrase/listened-manual anchors resolve to scene-local seconds. Missing phrases, repeated phrases without occurrence, invalid word times, changed spoken text or audio and stale cue inputs fail; no text-length estimates.
- [ ] Storyboard design rejects text-led heroes and cue visuals; narration `negative-sign` lint distinguishes “âm” from subtraction “trừ”.
- [ ] `api.cue(id)` works for canonical and explicitly scoped worker sources, and unknown/unused required IDs fail full renders. Cue/input changes invalidate render caches.
- [ ] `preview-cues.mjs --master <candidate>` cuts actual AV clips, preserves old review evidence and starts PENDING. Release requires complete observed speech/picture/timing evidence bound to current master/cues/source/style/clips; missing, copied-expectation-only or stale evidence cannot PASS.
- [ ] `render-episode.mjs` renders scenes in parallel; a rerun with no change hits the cache for every scene and the normalized audio; editing one scene (or an imported module) re-renders only its dependants; `--no-cache` re-renders all.
- [ ] Narrated masters are normalized to project `audio.loudness` (default −16 LUFS / −1.5 dBTP); the renderer refuses to publish a master whose encoded loudness fails. `qa-media.mjs` is optional.
- [ ] Visual style: `production.json` overrides `project.json` overrides `default`; a workspace package shadows the built-in; invalid packages (missing core colour, id mismatch, missing/escaping font) fail with the reason; switching style restyles `api.theme` scenes without code edits and re-renders every cached scene.
- [ ] Release checks current student and storyboard agent gates in autonomous mode, applicable supervised approvals, G0/audio/speech/cue review, current render and layout evidence, and no stale or blocked marker.
- [ ] The coordinator resumes from status after each child, routes independent review cards, and records a blocker after three failures with unchanged status detail. Status auto-clears blockers whose stage has passed; an unresolved blocker appears in the final report.
- [ ] `final-report.mjs` writes a final review with master and release status; timestamped `record-feedback.mjs` entries reach `qa/feedback.json`, the regression log and feedback fixes.
- [ ] Narration house-style rules merge workspace overrides; G0 checks central-answer and cold-open evidence and carries verified unchanged-section evidence across revisions.
- [ ] Promotion uses a PASS `qa/cue-review.json` for narrated/mixed or saved zero-issue `check-layout.mjs <scene> --json` output for silent/text-only.

## Metrics
- [ ] `collect-metrics.mjs` includes main and worker sessions and separates wall clock/tool/model/overlap.
- [ ] Tokens, cached tokens, cache hit ratio, retries, failed jobs and image reads are measured when present; missing cache counters on a recorded call count as zero; calls with no usage are listed and leave the aggregate unavailable, not guessed.

## Explicit gaps
- [ ] The bundle does not ship a TTS provider, renderer, DOM bbox inspector or speech-quality model; these are adapters selected after preflight.
- [ ] DSH runtime integration must be exercised, not inferred from `--dump-config`.
- [ ] A full real episode has not been produced by this test suite; fixtures exercise gates with real files and logs where practical.
