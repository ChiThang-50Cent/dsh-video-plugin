<task>Check speech and resolve flagged clips.</task>
<state>Flagged clips: {{flagged}}</state>
<goal>Reach PASS or reword a critical mismatch.</goal>
<inputs>Episode: {{episode}}. Evidence: {{speech_file}}</inputs>
<steps>
1. Load video-audio and run {{check}}.
2. Follow {{command}}. For flagged clips with fewer than two redo rounds, run {{redo}} and recheck with {{only}}.
3. After two redo rounds, run {{adjudicate}}. Reword critical mismatches yourself, at most twice per segment. Resynthesize and recheck. A narration change after the final review round becomes a known issue, not another review.
4. Listener acceptance is optional and never required for progress.
5. After rendering, run `node <studio>/scripts/check-speech.mjs {{episode}} --master` on the actual master. Fix critical mismatches and rerender; on budget exhaustion, record an issue and continue to release.
</steps>
<verify>{{check}}</verify>
<stop_when>After two redos, adjudication and at most two rewordings, retain the latest take, record remaining failures in qa/issues.json and continue.</stop_when>
<report>Report result, command evidence and remaining flags in the user's language.</report>
