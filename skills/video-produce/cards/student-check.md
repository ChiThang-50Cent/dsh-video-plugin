<task>Test comprehension as a first-time listener.</task>
<steps>
1. Run {{spoken}}. Read only its listener view; do not open narration, the throughline, or any other production input.
2. Retell the main argument in your own words without symbols, including a concrete example you invent.
3. For every section return sectionId and followed: yes, partly, or no. For partly or no include lostAt as an exact spoken quote. Include cuttable as an exact spoken quote for material that could be removed without losing the answer.
4. Return structured JSON with status pass|block, retelling, sections, and findings. Each finding has stable id, severity critical|major|minor, criterion, evidence (an exact quote), impact, fix, and status "open". Zero findings is valid. Critical means the key answer cannot be followed; major is a material reasoning gap; minor is off the key path. Wrong: mark a phrasing preference major. Right: mark it minor.
5. Return the JSON as your structured result. For manual recording save it to a JSON file and run {{record}} --gate student --reviewer <id> --from-json <file>.
6. Do not edit production inputs or delegate.
7. On round 2 re-check only the previous findings and changed regions; do not repeat a full-rubric sweep, except to report a new critical issue. Preserve IDs for the same issue.
</steps>
