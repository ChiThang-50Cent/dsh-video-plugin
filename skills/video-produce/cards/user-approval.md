<task>Prepare narration for user approval.</task>
<state>{{detail}}</state>
<goal>Have the user listen and approve or request changes.</goal>
<inputs>Narration: {{narration}}</inputs>
<steps>
1. Run {{preview}}.
2. Give the user {{narration}}, {{audio}} and {{sheet}}.
3. Ask the user to run {{approve}} in their own terminal or request changes by time or clip.
</steps>
<do_not>Do not approve for the user, change approval mode, or start storyboard work.</do_not>
<verify>{{status_command}}</verify>
<stop_when>Stop after handing over the preview.</stop_when>
<report>Report preview paths, approval command and how to request changes.</report>
