<task>Stage {{number}}/10: visual style approval. Prepare the preview, hand it to the user, then stop.</task>
<state>{{detail}}</state>
<goal>The user reviews the checked visual style and its reference examples before storyboard work.</goal>
<inputs>Style: {{style_id}}; package: {{style_dir}}; manifest: {{manifest}}.</inputs>
<steps>
1. Run {{preview}} to prepare the current preview.
2. Give the user the preview and tell them to run {{approve}} in their own terminal, or request changes.
</steps>
<do_not>Do not write approval records, approve on the user's behalf, or start the storyboard.</do_not>
<stop_when>Always stop after handing over the preview and approval command.</stop_when>
<report>Report the preview and approval command in the user's language.</report>
