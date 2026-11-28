<task>Render one candidate master and set finalOutput.</task>
<state>{{detail}}</state>
<goal>Create a candidate and matching render receipt.</goal>
<inputs>Episode: {{episode}}. Output: {{out}}</inputs>
<steps>
1. Run {{render}} and wait for completion.
2. Set production.json finalOutput to {{out}}.
3. Run {{status_command}}.
</steps>
<do_not>Do not overwrite an existing candidate or master. Do not edit scenes or inspect frames this turn.</do_not>
<verify>{{status_command}}</verify>
<stop_when>Stop when status advances. After 3 failures, record the issue with `node <studio>/scripts/lib/issues.mjs {{episode}} --stage render --gate render --scope master --reason "<why>" --output "<error excerpt>" --attempts 3`, then rerun {{status_command}}.</stop_when>
<report>Report output path, SHA-256, command result and blockers.</report>
