<task>Stage 9/10: generate cue previews.</task>
<state>{{detail}}</state>
<goal>Generate clips and contact sheets from the current candidate.</goal>
<inputs>Episode: {{episode}}</inputs>
<steps>
1. Run {{preview}}; unchanged reviewed cues reuse existing clips and sheets.
2. Run {{status_command}} and dispatch the next round's reviewers as its card directs.
</steps>
<do_not>Never fill or edit cue-review rows as producer.</do_not>
<verify>{{status_command}}</verify>
<stop_when>After dispatch, rerun status and continue. After 3 failed attempts or a suspected wrong gate, record an issue in qa/issues.json and continue.</stop_when>
<report>Report stage, result, evidence and blocker or next action.</report>
