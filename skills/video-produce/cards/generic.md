<task>Complete stage {{number}}/10: {{stage}} only.</task>
<state>{{detail}}</state>
<goal>Complete this gate using {{skill}}.</goal>
<inputs>Episode: {{episode}}</inputs>
<steps>
1. Load {{skill}} and follow its current-stage procedure.
2. Run the verification command.
</steps>
<do_not>Do not advance to another stage or fabricate evidence.</do_not>
<verify>{{command}}</verify>
<stop_when>Follow the deterministic check's attempt budget; record an issue in qa/issues.json when the budget is exhausted and continue.</stop_when>
<report>Report the stage, result, evidence and blockers in the user's language.</report>
