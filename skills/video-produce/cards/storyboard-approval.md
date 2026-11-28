<task>Stage {{number}}/10: storyboard approval. Prepare the preview, hand it to the user, then stop.</task>
<state>{{detail}}</state>
<goal>The user reviews the current visual design before scenes are implemented.</goal>
<steps>
1. Run {{preview}} to generate the current preview.
2. Give the user {{sheet}} and tell them to run {{approve}} in their own terminal, or request changes.
</steps>
<do_not>Do not write qa/storyboard-approval.json, approve on the user's behalf, or start scene implementation.</do_not>
<stop_when>Always stop after handing over the preview and approval command.</stop_when>
<report>Report the preview path and approval command in the user's language.</report>
