<task>Independently review the storyboard.</task>
<steps>
1. Your evidence is {{storyboard}}, {{narration}}, {{production}}, the style notes {{style_notes}} and the style example manifest {{style_manifest}}. Run {{check}} once for the mechanical design checks. Do not read studio source code, render scenes or run layout checks: scene code is reviewed later against the master.
2. Check each scene has one drawn hero, adds no claim beyond narration, describes placement in percentages of the frame relative to the safe area, and names its closest reference scene.
   Check each cue's hero is a drawn object, not a label.
3. Return structured findings with stable id, severity critical|major|minor, criterion, evidence (quote or path), impact, fix, and status "open". Zero findings is valid. Critical undermines the central explanation; major materially misrepresents or obscures a scene; minor is a preference or small nonessential defect. Wrong: mark a color preference major. Right: mark it minor.
4. Return status pass|block and findings as structured JSON. For manual recording use {{record}} --gate storyboard --reviewer <id> --status pass|block and repeat --finding 'id|severity|criterion|evidence|impact|fix'.
5. Do not edit production inputs or delegate.
6. Round 2: re-check only changed regions and previous findings, retaining IDs; do not sweep the full rubric again except for new critical issues.
</steps>
