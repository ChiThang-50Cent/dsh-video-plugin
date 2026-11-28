# Script review and the G0 gate

Read this when reviewing a narration draft, when a review is challenged, or when a blocked script needs a focused repair. The review judges the **script**, not the scenes, the render, or how much effort the draft took.

## Artifacts

| File | Role |
|---|---|
| `throughline-map.json` | Central question, promise, audience and every section's purpose/connection/position/takeaway. |
| `narration.md` | Spoken prose plus non-spoken headings, notes and display blocks. |
| `claim-check.json` | Schema v2 claims with evidence/derivation and a location in the narration; explicit coverage. |
| `narration-review.json` | Schema v2 verdict, cited evidence, findings/resolutions, reviewer identity and the approved hash. |
| `audio/segments.json` | Created later by the audio step; must reproduce the frozen spoken prose exactly. |

The producer runs `node <studio>/scripts/validate-narration.mjs <episode-dir>` after writing the review. That command has two distinguishable gates:

```bash
node scripts/validate-narration.mjs <episode-dir> --integrity   # schemas, hash, refs, coverage
node scripts/validate-narration.mjs <episode-dir> --editorial   # evidence-based quality process
node scripts/validate-narration.mjs <episode-dir>               # both (default)
```

A model statement that the script "looks good" is not a gate. Neither deterministic gate proves truth: they verify identity, structure and evidence presence. The truth claim rests on the cited review, the independent reviewer when required, and human accountability.

## Procedure

The producer drafts, audits claims and self-checks prose. Pre-verify math with a script and record outputs in `claim-check.json`. Give the fresh ordinary reviewer only episode files, ONE closest exemplar and this rubric, never previous-episode script/review. It checks recorded math outputs rather than recomputing and writes only `narration-review.json`; retrieve more only for a specific gap or contradiction.

Start with `node <studio>/scripts/narration-review.mjs <episode> --reviewer <id> --kind subagent --method subagent`. It binds the review to the current hash and lists uncited sections, bridges and listener-load warnings. Run it again to see coverage.

Use `narration-review.mjs <episode> cite --criterion <key> --section <id> --excerpt '<spoken text>' --note '<why>' [--claim <id>]`. Use `finding add --criterion <key> --section <id> --excerpt '<spoken text>' --severity critical|major|minor --problem '<impact>' --evidence '<quote or reason>' --fix '<action>'`. The root responds using `review-findings.mjs <episode> respond --checkpoint script --gate g0 --id <id> --action fixed|rejected --reason '<reason>'`.

Record every bridge with `narration-review.mjs <episode> bridge --id '<id>' --grade pass|weak`; weak also needs `--suggestion '<sentence>'`. Record each warning with `narration-review.mjs <episode> load --code <code> --paragraph <number> --status resolved|accepted --reason '<reason>'`. These commands verify the current listing and record reviewer and time. Review the post-key tail; a passing review cannot omit these decisions.

Score with `narration-review.mjs <episode> criterion --name <key> --status pass|needs-work|block [--note '<text>']`. Record the answer with `central --section <id> --excerpt '<spoken answer>' --example '<worked example>'`, and attest to checked cold-open numbers with `cold-open --checked`. Finish with `verdict --status pass|blocked`; a pass is refused if the editorial gate fails.

`--kind` and `--method` record how the reviewer relates to the author, using the reviewer values listed under the review document below, and have no default: a fresh subagent is `--kind subagent --method subagent`, the author checking its own draft is `--kind author --method self-review`. High-risk narration requires a reviewer independent of the author; an author who records itself as independent has falsified the review. `--json` prints the same coverage as data.

1. Read `request.md`, `execution-brief.md`, sources, style requirements and `throughline-map.json`. Know what the episode promised.
2. Run `preview-narration.mjs <episode> --spoken` and read the listener view once, aloud and in full.
3. Run `node <studio>/scripts/editorial-review.mjs <episode-dir> --json` for read-only anti-pattern triage. Do not use `--write-suggestions` in the assigned-report-only reviewer role. Verify or reject suggestions and add semantic findings.
4. Audit claims first. For every checkable statement, confirm source or derivation and point to where it occurs. For mathematics, verify domains, one-sided versus two-sided statements, denominators, endpoint conditions, sign rules, and whether a geometric argument assumes nonnegative lengths.
5. Check the through-line. Every section must state why it is there and what it adds to the central question. A section that only restates the thesis is repetition, not development.
6. Score the eight criteria below. Use `pass`, `needs-work` or `block`; every non-pass needs a concrete quote and a fix.
7. Read the full script for continuity; on revision re-score only changed sections and retain archive-bound unchanged evidence.
8. Write findings that name a location and an action, not a mood: quote the sentence, say what is wrong for a listener, give evidence/reasoning, say what to do.
9. Return findings to the root; the reviewer must not edit narration. Round 2 rechecks previous findings and changed regions only, except for new critical issues. There is no third review.
10. Compute the SHA-256 of the exact current `narration.md` bytes being reviewed and record it, whether the verdict passes or blocks. Never reuse a hash after an edit.
11. Run the validator. The reviewer fixes only its assigned review artifact; content or other-artifact failures go to the producer, never changes to the validator.

## Mechanical versus editorial

**Mechanical integrity** checks: file presence, schema versions, hash match, through-line coverage/order, claim IDs and locations, review criteria/evidence references, finding fields and statuses, independent-review hash, segment coverage and pronunciation reconstruction. A PASS here means "the evidence is structurally valid and attached to this exact script".

**Editorial evidence** checks: every criterion is pass with a real excerpt, every section is cited, findings are resolved as claimed, every claim above low risk is cited by the reviewer's accuracy evidence (the author's claim-check PASS alone is self-declared), and detected high-confidence editorial defects are either absent or explicitly addressed. A PASS here means "the review process is credible and complete enough to trust", not "the mathematics has been proved".

Both gates are necessary. Neither is sufficient for truth. Never write or imply that regex or schema checks verified a mathematical claim.

## Rubric

### 1. Accuracy and source fidelity

- **pass**: every checkable claim is correct or correctly hedged; assumptions and conditions are stated where they change the answer; contested claims are attributed; each high-risk claim has evidence/derivation and a location. History says what the record shows, about whom and when, with its uncertainty in the sentence ("khoảng", "theo ghi chép…", "người ta thường kể"); no invented scene, dialogue, feeling or motive.
- **needs-work**: a claim is vague enough to mislead, or a condition is implied but never said; a historical summary is broader than its source ("từ đây không ai còn nghi ngờ…").
- **block**: a false mathematical or factual claim; an unverified high-risk statement presented as fact; a source invented or misattributed; a high-risk claim with no evidence.

### 2. Audience fit

- **pass**: prior knowledge is respected; terms are introduced when needed; depth matches the stated audience.
- **needs-work**: a term is used before it is defined, or a passage explains what the audience already knows while skipping the hard step.
- **block**: the script assumes knowledge the brief excludes, or explains so little that the promised outcome is unreachable.

### 3. Narrative arc / through-line

- **pass**: a concrete opening question or situation, development with a reason to continue, and an ending that changes what the listener understands.
- **needs-work**: the opening is generic, the middle is a list, an example is a digression, or the ending only summarizes sections.
- **block**: there is no through-line; the script is a sequence of unrelated captions, mini-lectures or repeated theses.

### 4. Reasoning quality

- **pass**: explains why the crucial step is valid; anticipates at least one likely misconception; distinguishes a rule from its justification; names a new identity before using it. An objection the script raises changes the argument: it is tried on the example and answered, not staged ("Khoan đã" with nothing behind it).
- **needs-work**: states the rule and an example but not the reason; a misconception is mentioned without being resolved; an unexplained switch between identities; a staged objection or suspense marker that no difficulty follows.
- **block**: the central explanation is absent or wrong; the script asserts authority instead of reasoning.

### 5. Continuity

- **pass**: each section follows from the previous one for a stated reason; references are audio-only safe; no sentence exists only to announce the next.
- **needs-work**: a jump needs a bridge; a callback is unclear; a formula appears before its purpose is established.
- **block**: sections contradict each other or require the visuals to make basic sense.

### 6. Spoken Vietnamese

- **pass**: reads aloud naturally; the addressee is stable (speaker forms may follow function); formulas are pronounced; no raw LaTeX, slide fragments or visual-only deixis; pronunciation overrides are meaning-preserving and justified.
- **needs-work**: a sentence is hard to say, register slips, or a formula is read symbol by symbol.
- **block**: spoken text is unintelligible, garbled mathematics, a string of captions, or an override that changes an operator/number/sign.

### 7. Pacing and information density

- **pass**: examples earn their runtime; length is appropriate to the promise; repetition is deliberate; each recap sentence does new work (a condition, a consequence, the return to the opening question).
- **needs-work**: a section over-explains arithmetic or rushes the conceptual leap; an example adds nothing new; the same result is restated two or more times near the end.
- **block**: the script cannot fit the stated duration without losing essential content, or pads to fill it.

### 8. Originality and style

- **pass**: honors the project voice and the stated reference without copying its sentences; examples are original.
- **needs-work**: the voice drifts, or the structure imitates the sample literally instead of its reasoning.
- **block**: reproduces copyrighted or user-provided narration at length, or claims a source it did not use.

## Hard blockers

Any one of these sets `status: "blocked"` and prevents audio:

- A false mathematical or factual claim.
- An unverified high-risk claim presented as fact, or a high-risk claim without evidence and a narration location.
- A missing essential source with no justified workaround.
- Spoken mathematics that cannot be pronounced as written, or a pronunciation override that changes meaning.
- The central explanation missing.
- A script that is only isolated scene captions.
- A review hash that does not match `narration.md`.
- A blocking finding that is open or escalated, even if `blockers` is empty.

## Finding format

Every finding is `{ "id": "F03", "severity": "major", "criterion": "reasoning", "evidence": "quoted text or path", "impact": "listener impact", "fix": "smallest correction", "status": "open" }`. IDs remain stable across rounds. Zero findings is valid. Critical and major open findings block; minor findings do not. The root may mark a finding fixed or reject it with a non-empty reason. After round 2, record remaining findings as known issues in `qa/issues.json` and continue. Wrong: rate a wording preference major. Right: rate it minor.

## The review document (schema v2)

Minimum contract; extra fields are allowed:

```json
{
  "schemaVersion": 2,
  "narrationFile": "narration.md",
  "narrationSha256": "<sha256 of the exact approved bytes>",
  "status": "pass",
  "reviewedAt": "2026-11-05T00:00:00.000Z",
  "reviewer": {
    "kind": "independent",
    "id": "editor-2",
    "method": "fresh-context",
    "readFullScript": true
  },
  "criteria": {
    "accuracy": "pass",
    "audienceFit": "pass",
    "narrativeArc": "pass",
    "reasoning": "pass",
    "continuity": "pass",
    "spokenLanguage": "pass",
    "pacing": "pass",
    "styleAndOriginality": "pass"
  },
  "criteriaEvidence": {
    "accuracy": [{
      "excerpt": "Đây là một câu thật trong bài.",
      "sectionRef": { "sectionId": "sec-02" },
      "paragraph": 3,
      "note": "Checked the derivation against claim c04; the condition is stated in the next sentence.",
      "claimRefs": ["c04"]
    }],
    "audienceFit": [{ "excerpt": "...", "sectionRef": { "sectionId": "sec-01" }, "note": "..." }],
    "narrativeArc": [{ "excerpt": "...", "sectionRef": { "sectionId": "sec-01" }, "note": "..." }],
    "reasoning": [{ "excerpt": "...", "sectionRef": { "sectionId": "sec-03" }, "note": "..." }],
    "continuity": [{ "excerpt": "...", "sectionRef": { "sectionId": "sec-04" }, "note": "..." }],
    "spokenLanguage": [{ "excerpt": "...", "sectionRef": { "sectionId": "sec-02" }, "note": "..." }],
    "pacing": [{ "excerpt": "...", "sectionRef": { "sectionId": "sec-03" }, "note": "..." }],
    "styleAndOriginality": [{ "excerpt": "...", "sectionRef": { "sectionId": "sec-05" }, "note": "..." }]
  },
  "reviewedSections": [{ "sectionId": "sec-01" }, { "sectionId": "sec-02" }],
  "blockers": [],
  "actionableFindings": [],
  "throughlineMap": "throughline-map.json",
  "claimCheckFile": "claim-check.json",
  "reviewPasses": 1,
  "revision": 1
}
```

Rules:

- Every criterion needs at least one evidence entry. Every evidence `excerpt` must occur in the referenced narration section/paragraph.
- The evidence must cite every section through `criteriaEvidence`; `reviewedSections` is optional metadata, not a substitute for evidence. The validator checks complete-script coverage.
- Record `centralAnswerEvidence` with `sectionRef`, quoted `excerpt`, and a concrete worked `example` the viewer can test by hand.
- Check every cold-open number for consistency; record `coldOpenNumbersChecked: true`.
- `status: "pass"` with a non-pass criterion, a blocker, or an open blocking/needs-work finding is contradictory and fails.
- `reviewer.readFullScript` must be true for a pass. `method: "draft"` cannot review itself.
- High-risk episodes (risk marked high, quality-sensitive, or any high/critical claim) need either the primary reviewer to be genuinely independent or an `independentReview` with `status: "pass"` and a matching hash. An independent reviewer must not be the author and must not write scenes, TTS or renders.

Hash command:

```bash
node -e "const {createHash}=require('node:crypto');const fs=require('node:fs');console.log(createHash('sha256').update(fs.readFileSync(process.argv[1])).digest('hex'))" narration.md
```

Any edit to spoken prose makes the hash stale. Use `scripts/revise-narration.mjs` for an intentional revision; it archives and invalidates downstream artifacts instead of letting old audio survive a changed script.

## Through-line map (schema v2)

An existing schema v1 map remains valid only while a passing review is bound to the current narration hash; the validator warns `map v1: structure contract not checked`. New drafts, revisions, resets and `--map` require migration to v2. Keep `centralQuestion`, `promise`, `audience`, and each section's `sectionId`, `purpose`, `connectionToCentralQuestion`, `whyHere`, `audienceTakeaway` and `claimRefs`. Add:

- `tension: {intuitiveAnswer, whyInsufficient, turnExcerpt}`; the turn is exact spoken text in the preamble or first section.
- Each section has `role` (`hook|dead-end|key|test|consequence|payoff|aside`), `answers` (`central` or the preceding `raises.id`), `raises: {id, question}`, and `bridgeExcerpt` (its exact first spoken sentence). A hook cannot answer `central`.
- `cut: [{material, reason}]` is required and may be empty.
- Exactly one key and at most one aside. Default non-payoff post-key share is at most 0.25 of spoken words; default aside maximum is 30 seconds at the language pack's editorial reading pace. Override `postKeyShare` and `asideSeconds` in `library/styles/<style>/structure.json`.
- A style's `structure.json` may declare `strand: {id, minShare, maxGapSec, fromSec}`. Tag each section whose main content is that strand with `strand: "<id>"`; tagged sections must carry at least `minShare` of spoken words and no run of untagged sections may exceed `maxGapSec`, in episodes longer than `fromSec`. Weave the strand between other sections; one block does not pass.

Run `node scripts/validate-narration.mjs <episode> --map` before drafting and again after prose. Without prose it checks the plan; with prose it also checks excerpts, order and estimated duration.

Map diagnostics: `map.missing`, `map.schema-version`, `map.required`, `map.tension`, `map.cut`, `map.sections`, `map.section-id`, `map.role`, `map.chain`, `map.hook`, `map.raises`, `map.bridge`, `map.key`, `map.aside-count`, `map.aside-duration`, `map.post-key-tail`, `map.strand-share`, `map.strand-gap`, `map.turn`, `map.coverage`. Each includes location, expected value and a concrete correction; rerun the command printed after the report.

Other diagnostics are grouped as `narration.claim` (claim audit), `narration.map` (map), `narration.segment` (audio segments or pronunciation), `narration.review` (review evidence or listener decisions), `narration.production` (mode), and `narration.prose` (spoken text). Edit the named artifact to satisfy the expected value, then run the printed validation command.

## Claim check (schema v2)

```json
{
  "schemaVersion": 2,
  "status": "PASS",
  "reviewedAt": "2026-11-05T00:00:00.000Z",
  "coverage": { "claimsExpected": true, "justification": null },
  "claims": [
    {
      "id": "c01",
      "claim": "(-2)(-3) = 6 follows from distributivity",
      "derivation": "(-2)(3 + (-3)) = 0; -6 + (-2)(-3) = 0; hence the product is 6.",
      "verified": true,
      "risk": "medium",
      "location": {
        "sectionRef": { "sectionId": "sec-03" },
        "paragraph": 4,
        "excerpt": "âm sáu cộng với tích của âm hai và âm ba phải bằng không"
      }
    }
  ],
  "conditions": []
}
```

Rules:

- A claim cannot be marked verified without evidence/source or derivation **and** a location whose excerpt actually occurs in the narration.
- High-risk/critical claims must be verified and have evidence and a location; otherwise approval is blocked.
- An empty claim list is not silently audited. If the spoken prose contains numerals, percentages or displayed mathematics, the list must contain the claims. If the content is genuinely claim-free, declare `claimsExpected: false` and justify it; claim-bearing signals still fail.
- `source`/`derivation`/`evidence` records verification; a fabricated citation still needs human or retrieval checks. The validator cannot prove a source exists.

## Independent review protocol

Use an ordinary `subagent` in fresh context for high-risk or quality-sensitive narration; if unavailable, use a fresh top-level review session, not the scene worker or source researcher. Give only episode files, ONE closest exemplar and this rubric, never previous-episode script/review. The producer pre-verifies math by script and records outputs in `claim-check.json`; the reviewer checks them rather than recomputing. The reviewer writes the main review artifact but must not edit narration or other production inputs.

The independent reviewer:

1. Reads the full script, not excerpts.
2. Runs `editorial-review.mjs` as a pre-scan and verifies or rejects each suggestion.
3. Checks claims against sources/derivations and locations.
4. Checks through-line, bridges, examples, repetition, register and listening comprehension.
5. Returns findings in the schema above, including excerpts, evidence and proposed corrections.
6. Records the primary `reviewer` as genuinely independent with full-script evidence and the current narration hash. This already satisfies independent review; an additional `independentReview` block or second reviewer is not required when the primary reviewer qualifies.

Read the full current script for continuity; re-score changed sections and retain unchanged archive-bound evidence. Run G0. Escalate remaining blockers with exact evidence needed.

## Rejection examples

**Engaging prose, wrong mathematics.** "Khi x tiến tới 0, một phần x tiến tới dương vô cực." The voice may be excellent, but this is false as a two-sided statement. Set `accuracy: "block"`, add a `block` finding with the one-sided correction, and block the episode. A fake self-review with every criterion `pass` does not override the claim or the missing independent review.

**Correct mathematics, formula-by-formula narration.** Every line is true, and none explains where `2ab` comes from. Set `reasoning`/`narrativeArc`/`continuity` to `needs-work` and request one targeted rewrite that counts the four products and states the geometric condition. Keep the rest.

**Correct pieces, unexplained pivot.** The algebra evaluation fixture moves from `(a+b)^2` to `99 x 101` without introducing `a^2 - b^2` in speech. The displayed derivation does not repair the spoken gap. Mark `reasoning` needs-work and give the exact sentence plus the required bridge.

## Cross-genre use

The rubric does not require a mathematical proof. For documentary and history, accuracy means dates, names, quotes, and the distinction between record and inference. For a product explainer, reasoning means the trade-off and the condition where the product is wrong. For an essay, continuity means the thesis is visible, not that every section follows a formula. Do not force a five-step lesson onto a genre that does not need one; do not excuse a missing through-line either.

## What the deterministic gate cannot do

- It cannot decide whether a claim is true, a source exists, or an example is apt.
- It cannot detect every weak transition, misleading abstraction or missing explanation.
- It cannot prove a review was performed honestly; it enforces cited evidence, hash identity, complete-section coverage, resolution consistency and high-risk independence.
- It treats a handful of high-confidence patterns (e.g. a two-sided limit asserted as one-sided, a forced meta opening, a verbatim repeated conclusion, an unexplained identity switch) as triage signals that a PASS review must address. Absence of those signals is not evidence of quality.
