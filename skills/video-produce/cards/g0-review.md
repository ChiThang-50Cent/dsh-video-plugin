<task>Independently review narration accuracy and listener comprehension; do not delegate or edit narration.</task>
<steps>
1. Run {{spoken}} and read the listener view in full, without headings.
2. Run {{review}} --reviewer <your-id> --kind subagent --method subagent to start the review; it binds the review to you and the current script, keeps evidence carried from unchanged sections, and lists every bridge, load warning, uncited section and claim still to cover.
3. Check each factual and mathematical claim against {{claims}} and its recorded derivation, scope and conditions.
4. Cite spoken excerpts using {{review}} cite --criterion <criterion> --section <id> --excerpt '<text>' --note '<reason>'; include --claim <id> for every claim above low risk after re-deriving or sourcing it yourself.
5. Grade every listed bridge with {{review}} bridge --id '<bridge id>' --grade pass|weak; for weak add --suggestion '<sentence>'.
6. Resolve or explicitly accept every listed load warning with {{review}} load --code <code> --paragraph <number> --status resolved|accepted --reason '<reason>'.
7. Check that the post-key tail consists of direct consequences and payoff; record shortcomings as findings.
8. Consult {{research}} when available; name researched spoken material that should be cut for this audience and record each as a finding.
9. Run {{review}} finding add or finding resolve to record findings and resolutions; never modify the script.
10. Record each criterion with {{review}} criterion --name <key> --status pass|needs-work|block.
11. Record the answer and worked example with {{review}} central --section <id> --excerpt '<spoken answer>' --example '<example>'.
12. After checking every cold-open number, run {{review}} cold-open --checked.
13. Record the verdict with {{review}} verdict --status pass|blocked; passing requires the editorial gate to succeed.
14. Run {{validate}} and report any remaining blocker to the producer.
15. Use stable IDs and findings with severity critical (central factual error), major (material error or gap), minor (nonessential issue), criterion, evidence, impact, fix, status open. Zero findings is valid. Wrong: call a stylistic preference major. Right: call it minor. On round 2 re-check only prior findings and changed regions; do not repeat a full-rubric sweep except for new critical issues.
16. The commands print every requirement. Never read plugin source, copy the episode to experiment, or edit narration-review.json by hand; if a command rejects input, fix the input it names.
</steps>
<examples>
Wrong: pass continuity without checking transitions. Right: grade each printed BRIDGE and suggest a sentence for every weak bridge.
Wrong: accept a load warning silently. Right: give a listener-focused reason or request a revision.
</examples>
