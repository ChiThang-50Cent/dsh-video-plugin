---
name: video-qa
description: Perform risk-based quality assurance on narration, scenes, media and release evidence. Use for scene or final video review ("kiểm tra video", "đánh giá chất lượng", "QA trước khi xuất bản"); run the applicable validation gates as part of QA, not as a substitute for review.
---

# Risk-based quality assurance

For an existing episode, start each turn with `node <studio>/scripts/studio-status.mjs <episode> --prompt`, load the named skill and follow its stage card.

## Narration and scenes

For narrated/mixed episodes, `node <studio>/scripts/validate-narration.mjs <episode-dir> --integrity`, `--editorial`, or no flag (both) checks G0. Integrity covers schemas, hashes, references, coverage and pronunciation; editorial checks cited review, resolved findings, independence and detected defects. PASS proves evidence consistency, not mathematical truth. See `video-narration/references/script-review.md`.

Scene QA combines script-measured layout with independent cue review, not per-scene attestations:

- Run `node <studio>/scripts/check-layout.mjs <scene.mjs>...`; fix all issues, including bounds, text boxes overlapping by more than 1 px, text over shapes, pane overflow, `small-text` (body under 28 px, labels under 20 px at 1080p), `text-only`, `narration-echo` and `cue-without-visual`. Review static-hold and `visual-without-cue` warnings against narration; a static hold is answered by advancing the visual, not by adding text or ambient motion.
- For changed or complex scenes, inspect decisive full-size snapshots: `node <studio>/scripts/render-scene.mjs <scene.mjs> --snapshots-only --frames 0.5,4,9.5 --frames-dir <dir> --contact-sheet <png>`. Choose times for the actual scene. Inspect formulas, safe areas, captions, motion and explicitly allowed overlaps; a successful render is not visual approval. Shared component changes need a representative dependent scene.
- For narrated/mixed, run `node <studio>/scripts/preview-cues.mjs <episode> --master <candidate.mp4>`. Dispatch one independent reviewer per pending shard using `review-cue.mjs <episode> brief --shard <k> --reviewer <name>`. Never dispatch another reviewer while that shard's reviewer is running.
- Review every pending contact sheet: judge and record each batch, then run `next` again until DONE or SKIPPED. Use `skip` only when read_image still errors or returns no pixels after one solo re-read. A visible blank or black sheet fails hero.
- `read_image` takes `file_path` and requires an image-capable model route; `MODEL_DOES_NOT_SUPPORT_IMAGES` indicates a route capability problem, not evidence about the sheet. Do not treat missing pixels as a visual pass.
- Record the first frame where the idea starts to read as onset. Judge hero by whether the full idea appears by the last frame. A label-only hero fails. Judge narration text, legibility and style against golden sheets. Each failing or late cue is a major finding keyed by scene/cue; the root fixes it or rejects it with a reason using `review-findings.mjs`.
- Preview archives the previous review and reuses valid unchanged cue evidence. Run at most one full and one targeted review; targeted review checks changed regions and previous findings only, except for new critical issues.
- Never run python, PIL, numpy or image analysis; judge only what read_image shows. Never crop, zoom, enhance or re-encode sheets. If text is unreadable at sheet size, record legible fail with note 'unreadable at sheet size'.

Before final encoding, run `node <studio>/scripts/preflight.mjs` in the render context. Use `h264_nvenc` only after a real NVENC encode passes; otherwise use `libx264`. An explicit GPU rendering request must fail if unavailable. Report CPU fallback and why; GPU visibility is not an encode test. GPU rendering and NVENC inside DSH require the GPU sandbox runner.

## Release

`node <studio>/scripts/validate-episode.mjs <episode-dir> --release` checks the current master, its render receipt, G0, audio and cue evidence, user approval where required, blockers and stale markers. Run `check-speech.mjs <episode> --master` to check the actual master audio. Current master speech and checkpoint evidence are required unless waived by a known issue.

`--lint` (or no flag) is structural only; a scaffold is `INCOMPLETE`, not release PASS. Never edit render receipts. Listener acceptance is optional.

`node <studio>/scripts/qa-media.mjs <video> [width] [height] [fps]` is an optional diagnostic, not a release gate. It probes metadata and measures ebur128 loudness using project `audio.loudness` settings (defaults −16 LUFS, −1.5 dBTP, tolerance 2 LU; true peak allowance 0.5 dB). No-audio is not applicable. Add `--quality` for frozen-frame, silence, clipping and A/V-start checks, or `--subtitles <srt>` for cue structure/order/duration; `--duplicates` is expensive. Unavailable checks are not PASS; `--strict-audio` rejects unavailable audio checks.

## Final review and feedback

1. Run `node <studio>/scripts/final-report.mjs <episode>` after release checks; present `reports/final-review.md` and the master.
2. Record viewer feedback with `node <studio>/scripts/record-feedback.mjs <episode> --at <mm:ss|sec> --note \"<observation>\" --kind <visual|narration|audio|other>`.
3. Follow the `feedback fixes` status card; encode generic defects as lint rules or calibration cases.
4. Wrong: rerun the whole pipeline for one scene. Right: fix the mapped scene, cue or narration segment and reuse unchanged work.

## Resource and review limits

No whole-video decode above 1 fps or per-timestamp full-HD frame dumps; at most two concurrent ffmpeg processes; never review while a render is running. Check speech on the master and use targeted previews for changed or high-risk scenes. After the same deterministic failure twice or more than five distinct failures in a scope, record an issue and continue.
