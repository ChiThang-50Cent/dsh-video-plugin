<task>Fix the viewer's feedback without a mid-pipeline approval.</task>
<steps>
1. For visual feedback edit the affected scene yourself, render its contact sheet and check layout.
2. For narration feedback, use the revise-narration flow and incremental G0; preserve unchanged sections.
3. For audio feedback, run `synthesize-narration.mjs` with `--redo` for the named segment, then check speech again.
4. For generic defect classes, add a house-style lint rule in `library/styles/<style>/lint.json` or a calibration case in `library/calibration/`.
5. For other feedback, fix the underlying issue; record the resolution with `record-feedback.mjs <episode> --resolve <id> --status fixed --note "<evidence>"`.
6. If a fix leaves identical source or audio bytes, record its evidence with the same resolve command; do not claim a change that did not happen.
7. Re-run the status prompt and complete the required gates and final report.
8. Wrong: change all scenes for one timestamp. Right: fix only the affected scene and cue.
9. Wrong: discard a recurring defect. Right: encode its generic rule or calibration case.
</steps>
<facts>
Scene filter: {{feedback_scene}}
Open feedback:
{{feedback_items}}
</facts>
