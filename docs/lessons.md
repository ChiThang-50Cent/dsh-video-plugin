# Lessons from earlier sessions

The baseline episode took 8h23; repeated fresh writer and student-review cycles consumed 5h07 as new critics kept finding blocking gaps. A TTS voice loop reached the master unchecked. Keep one authoring context, limit reviews to full plus targeted rounds, and check speech on the encoded master.

Run `node scripts/retro.mjs` to refresh `library/lessons.json` in the resolved data root from sessions recorded for that workspace. Use `--sessions <dir>` (repeatable) to read exported logs instead, `--data-root <dir>` to select the workspace, `--out <file>` to choose the output, and `--json` to print the generated data. The report keeps recurring diagnostic patterns seen at least three times across at least two sessions, up to five per script; quoted values and paths are removed.

Stage cards show up to six frequent failures for the relevant gates before verification. Set `VIDEO_STUDIO_LESSONS=off` to disable this addition. Session logs are read-only; refresh the report after new sessions to update the lessons.

On release, `final-report.mjs` also writes `reports/retro.md` and appends a summary to the data root's `library/retro.jsonl`. This uses `qa/runs.jsonl` without decompressing session logs. To inspect older runs, use `node scripts/retro.mjs <episode> --sessions <workspace-session-dir> --root-session <id> --out /path/to/retro.md`; the source logs and episode remain untouched. Without `--out`, the episode report and library summary are written. Candidates are ranked using available step or occurrence counts (a cost proxy, not measured wall-clock savings); feedback kinds recurring in at least two episodes are included. Existing lesson entries point to their corresponding gate-tightening candidates, and `VIDEO_STUDIO_LESSONS=off` still suppresses card injection.

Feedback accepts `content-structure`, `listener-load`, `opening`, `scope`, `visual`, `timing`, `speech`, and `other`; legacy `narration` and `audio` remain accepted.
