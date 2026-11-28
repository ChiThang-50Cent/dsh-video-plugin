<task>Stage {{number}}/10: repair storyboard design, then stop.</task>
<state>{{detail}}</state>
<goal>Plan shots across the episode: each scene has a concrete hero, placement and scale, composition family and transition; cues describe drawn changes, never narration sentences displayed on screen.</goal>
<inputs>Storyboard: {{storyboard}}; narration: {{narration}}; execution brief: {{brief}}. For silent or text-only use the visual brief instead of narration.</inputs>
<steps>
1. Plan the whole episode's shot sequence in storyboard.json. For each scene provide `hero`, `placementScale` (position and relative size), `composition` (a consistently named family such as centered hero, split comparison, wide environment or close detail), `transitionFromPrevious` (describe the opening for the first scene), and a detailed `visualSpec`. Alternate composition families; never use the same family for more than three consecutive scenes. Rewrite cue `expectedVisual` as the drawn change and `onScreenText` as exact short labels, numbers or formulas, or an empty array. Never put narration sentences on screen.
   List in each cue's `draws` the `api.board` primitives the change newly draws (`[]` if none) and set `build: "sequential"` only on a cue meant to build up step by step; check-layout verifies both against the scene.
   Wrong: every scene uses a centered pane and repeats narration. Right: alternate shot families and show a drawn hero with short labels.
   Express placement and size as percentages of the frame relative to the safe area, not pixel coordinates. Centre at 50% of the frame and keep text inside both safe margins.
2. Rebuild timing with {{timeline}} if needed, and rebuild narrated cues with {{cues}}. For phrase anchors refresh word timing as needed.
3. Run {{check}} and fix reported design issues.
</steps>
<verify>{{status_command}}</verify>
<stop_when>Stop after this stage; do not approve the storyboard or implement scenes.</stop_when>
