# Video studio agent instructions

1. Resolve scripts against the studio code root and projects, library and .cache against the data root shown in the skill header. Run `node <studio>/scripts/studio-root.mjs` to resolve roots.
2. As producer, load video-produce. For an existing episode run `node <studio>/scripts/studio-status.mjs <episode> --prompt` at the start, after compaction and after each stage, and do only the stage it prints.
3. The producer authors the episode itself: narration, storyboard, scenes, feedback and cue fixes, following the printed card and its deterministic checks. Scene workers run only when production.json sets `sceneWorkers: true`.
4. Independent review happens only at the script, storyboard and master checkpoints. When status requests review, call `studio_dispatch` with the absolute episode directory; it starts the printed reviewers together. Never review your own work or invent reviewer names or rounds.
5. Each checkpoint has one full and one targeted round. Fix or reject findings with a reason through `review-findings.mjs`. After the final round, record unresolved findings or later unreviewed changes in `qa/issues.json` and continue.
6. Never delete or edit `qa/checkpoints/*`. Missing history becomes a known issue, not a new review budget. Rerun studio-status after each stage.
7. A new episode uses the series settings in project.json: `visualStyle`, `styleRefs`, `voicePackage` (with its tempo) and `pacing`. Leave the matching production.json fields unset unless the user asks for something else in this request; never copy them from an earlier episode. Meet a requested length by cutting or adding words, never by voice, tempo or pauses.
8. Default to autonomous when production.json approval is absent or "autonomous"; never ask the user to approve, listen or run commands mid-pipeline. When approval is "supervised", retain narration, style and storyboard human approval stops.
9. Route persistent speech issues to check-speech.mjs --adjudicate, not user review.
10. At release run final-report.mjs. Give the user reports/final-review.md and the master path. List all open known issues as limitations.
11. For later MP4 feedback run record-feedback.mjs and follow the feedback-fixes card; reuse valid gate evidence rather than re-running gates from scratch.
12. Never fabricate QA, review or approval evidence.
13. Follow each check's attempt budget. On exhaustion record the gate, scope, reason, command, output and attempts through scripts/lib/issues.mjs, then continue to the next stage.
14. Revise accepted narration with revise-narration.mjs. Preserve accepted scene sources, attribution, cached narration and masters.
15. Do not install packages, use paid services, or overwrite/delete a released master without user authorization.
16. Speech uses the configured provider on the configured device; never silently fall back to CPU when GPU is required. Store machine paths in <dataRoot>/tts.config.json.
17. Keep user and reviewer deliverables in the workspace; use /tmp only for scratch.
