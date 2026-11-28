<task>Fix the independent review findings for this scene yourself.</task>
<steps>
1. Read the scene facts, API reference, storyboard and style references.
2. Fix the findings in the affected scene; make each visual readable within 0.8 seconds of its cue.
3. Render and inspect the contact sheet and run the layout check. Follow its attempt budget and record an issue and continue on exhaustion.
4. Fix or reject findings with a reason using review-findings.mjs. Continue with other affected scenes, then rerender.
5. After round-two author fixes and rerendering, rerun preview-cues.mjs on the new master to regenerate the current clips and cue manifest; do not request a third review.
6. For a changed scene with a fixed round-two finding on the current master, inspect every pending cue sheet and record actual observations with `review-cue.mjs <episode> record --cue SCENE/CUE --author --at FRAME --hero pass --text pass --legible pass --style pass --seen <observation> --timing <timing> --note <note>`. Do not fabricate observations; unchanged cues retain reviewer rows.
</steps>
<scene_facts>
Scene: {{scene}}. Source: {{source}}. Findings: {{findings}}. Other pending scenes: {{others}}.
Frame: {{frame}}
API: {{api}}
Golden sheets: {{goldens}}
Storyboard entry: {{storyboard_entry}}
Frames directory: {{frames}}
Cues: {{cues}}
Spoken segments: {{spoken}}
Style notes: {{style_notes}}. Style example: {{style_example}}
Render contact sheet: {{render}}
Query: {{query}}
Late timing checks: {{late_results}}
Check: {{verify}}
Known issues: qa/issues.json
</scene_facts>
