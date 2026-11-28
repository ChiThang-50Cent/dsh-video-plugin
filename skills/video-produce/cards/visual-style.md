<task>Prepare and check the visual style.</task>
<state>{{detail}}</state>
<goal>Pass the style check with fresh golden sheets and examples for every beat.</goal>
<inputs>Style: {{style_id}}. Package: {{style_dir}}. Manifest: {{manifest}}.</inputs>
<steps>
1. Run {{check}} and inspect issues.
2. Dispatch fresh children for independent issues or missing beats; assign each specific files and coordinate manifest edits.
3. Use neutral examples from at least two unrelated domains per beat, including a narrated example. Follow library/visual-styles/README.md.
4. After children finish, run {{render_examples}} and {{check}}. Repair failures.
5. Run {{status_command}}.
</steps>
<do_not>Do not fabricate checks or approve for the user. Do not start the storyboard.</do_not>
<verify>{{check}}</verify>
<stop_when>Stop when the check passes. After 3 failures record an issue in qa/issues.json and continue.</stop_when>
<report>Report check results and blockers.</report>
