---
name: video-produce
description: Author and integrate a video from brief through release with independent checkpoint reviews.
---

# Video producer

1. Author and integrate the episode end to end. Read studio AGENTS.md and respond in the user's language.
2. For an episode request create a goal with objective `<episode>: studio-status reaches release done`. Use video-intake for a new episode.
3. Run `node <studio>/scripts/studio-status.mjs <episode> --prompt` at the start, after compaction and after each stage.
4. Follow the root authoring cards yourself. Never fabricate evidence or review your own work.
5. Call `studio_dispatch` only for checkpoint reviewers, or explicitly opted-in scene workers. Reviewers at a checkpoint run together. Never start a reviewer with `cue_reviewer` or `subagent`, and never message a running reviewer: `review-cue.mjs` accepts only reviewers that `studio_dispatch` started and that are still running, and a verdict you argue a reviewer out of is not independent. Answer a finding by fixing the scene or rejecting it with a reason in `review-findings.mjs`.
6. Each checkpoint has one full and one targeted round. Fix or reject findings with reasons. When rounds are spent, record unresolved findings and later unreviewed changes in `qa/issues.json` and continue. Do not start another review.
7. Default to autonomous; retain narration, style and storyboard approval stops only in supervised mode.
8. A new episode uses the series settings in `project.json`: `visualStyle`, `styleRefs`, `voicePackage` (which carries the tempo) and `pacing`. Leave the matching `production.json` fields (`visualStyle`, `voicePackage`, `tempo`, `pacing`) unset unless the user asks for something else in this request. Never copy them from an earlier episode; earlier episodes may predate the series' current choices. A requested length is met by cutting or adding words, never by a faster voice, tempo or shorter pauses. Compose scenes from the style's notes and references (for `api.board` styles, the board calls), never a private drawing kit.

| Stage | Action |
|---|---|
| narration, storyboard, scenes, feedback and cue fixes | Author or revise yourself and run the card's deterministic checks. Scene workers are optional via `sceneWorkers: true`. |
| script, storyboard and master checkpoints | Dispatch independent reviewers together when status requests review. |
| speech | Check segments and master; use adjudication for persistent segment issues. |
| render, preview, release | Execute the card yourself. Release only after all checks pass; run final-report.mjs and provide the report and master path. |
| known issues | Record exhausted gates in `qa/issues.json`, continue, and list open issues in the final report. |

For later MP4 feedback use `record-feedback.mjs` and follow the feedback card; reuse valid evidence.
