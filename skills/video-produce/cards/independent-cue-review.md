<task>Dispatch independent cue review.</task>
<state>{{detail}} Pending shards: {{shards}}.</state>
<steps>
1. Call `studio_dispatch` with episode `{{episode}}` once.
2. Rerun {{status_command}} after it returns.
3. Never record or edit review rows as producer.
4. Reviewers report cue failures with scene/cue as stable ID and frame or timestamp evidence. A failing or late cue is major; a central misleading visual can be critical, a cosmetic preference minor. Zero findings is valid. Wrong: call a cosmetic preference major. Right: call it minor.
5. Round 2 reviews only changed regions and previous findings; no new full-rubric sweep except for new critical issues.
</steps>
<prompts>
{{dispatch_prompts}}
</prompts>
