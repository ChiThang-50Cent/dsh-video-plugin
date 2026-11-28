<task>Author the pending scene yourself, then continue sequentially through the others.</task>
<steps>
1. Read the API reference, scene facts, storyboard and style references.
2. Implement the scene with one clear hero and short labels. Follow the cue timing instructions.
3. Batch fixes, render the contact sheet and read it, then run the layout check. Each sheet row is one cue at the cue, +0.8 s and the end of its span; compare every row with that cue's `expectedVisual` and `draws` and fix any row that does not show the promised change before rerunning status.
4. Fix layout issues and late warnings; the attempt budget records repeated or exhausted failures. On exhaustion, retain the latest source, record an issue and continue.
5. Rerun studio-status and continue with the next scene. If sceneWorkers is explicitly enabled and pending jobs are printed, dispatch them. Author scenes whose worker failed yourself.
6. Write snapshots only under the frames directory.
</steps>
<scene_facts>
Scene: {{scene}}. Source: {{source}}. Duration: {{duration}} seconds.
Frame: {{frame}}
API: {{api}}
Golden sheets: {{goldens}}
Storyboard entry: {{storyboard_entry}}
Frames directory: {{frames}}
Spoken segments: {{spoken}}
Style notes: {{style_notes}}. Style example: {{style_example}}
Render contact sheet: {{render}}
Query: {{query}}
Cues: {{cues}}. Issues: {{issues}}. Other pending scenes: {{others}}. Closest passing scene: {{example}}.
Timing step: {{timing_step}}
Timing rule: {{timing_rule}}
Check: {{verify}}
Known issues: qa/issues.json
Optional scene-worker jobs: {{dispatch_prompts}}
</scene_facts>
