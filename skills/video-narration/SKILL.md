---
name: video-narration
description: Write, audit, review and freeze the spoken script. Use for narration writing or revision ("viết kịch bản lời đọc", "kịch bản thuyết minh"); for synthesis or re-voicing an approved script, use video-audio instead.
---

# Narration: editorial controller (G0)

Write continuous narration before visual decomposition: a listener must follow it with the screen off. This skill owns G0, claim evidence, review and the frozen hash.

## Inputs

- `request.md`/`execution-brief.md`: purpose, audience, language, length, mode (`draft-only`/`produce`), production mode (`narrated`, `silent`, `text-only`, `mixed`), risk and style refs.
- Sources and `research-notes.md`: what may be claimed, what is uncertain, what is missing.
- Read every exemplar in the selected style package before drafting.
- Borrow architecture only; never reuse an exemplar's topic, examples, metaphors or sentences.
- Read `video-intake` when the audience is unclear.

## Outputs (episode root)

| File | Content |
|---|---|
| `throughline-map.json` | Question, promise, audience, section purposes/connections/takeaways. |
| `narration.md` | Spoken prose; frontmatter, headings, quotes, code and HTML comments are non-spoken. |
| `claim-check.json` | v2: verified claims, risks, evidence/derivations, narration locations, coverage. |
| `narration-review.json` | v2: eight criteria, citations, findings/resolutions, reviewer, SHA-256. |
| `audio/segments.json` | By `video-audio`: canonical `text` matches frozen prose exactly. |

## Two gates

- `--integrity`: schemas, hash, references, locations, through-line/review/segment coverage.
- `--editorial`: cited complete-script review, resolved findings, high-risk claims and detected high-confidence defects.
- `--gate` (default) requires both. PASS proves evidence consistency, not prose quality or mathematical truth.

## Workflow

1. Name the central question, audience, prior knowledge and sources.
2. Map the tension and causal chain using schema v2; run `validate-narration.mjs <episode> --map` before prose.
3. Open with an intuitive answer and immediately show why it is insufficient.
4. Write for listening: name the unknown, hold at most two objects, and perform one operation per sentence. Prove a concrete case, then generalize in one sentence.
5. Keep only direct consequences and payoff after the key. Never pad; cut what does not serve the causal chain. Move expert extensions to the description or `cut[]`.
6. Verify each factual or mathematical claim against sources or derivation and cite narration locations.
7. Pre-verify math with a script and record outputs in `claim-check.json`.
   After the audit passes, run `narration-review.mjs <episode> bind-claims`; after checking the map against the finished narration, run `narration-review.mjs <episode> bind-map`. Repeat both checks and bindings after any narration change; never remove stale markers as a substitute.
8. Check arithmetic, domains, denominators, limits, boundaries, dates, quotes and geometric assumptions.
1. Check every cold-open number for consistency.
2. Answer the central question with a concrete hand-test the viewer can follow.
3. Treat `throughline-map.json` `promise` as planning only; never speak it.
4. Wrong: “Mình hứa hai điều…” Right: ask a concrete question that pulls forward.
9. Define terms first; keep examples audience-appropriate and consistent.
10. Correct flagged sections and record resolutions; record missing essential evidence as a known issue and continue without inventing citations.
11. Finish the draft, claim audit and self-check; run lint and fix every error.
   Once G0 review starts recording rounds, do not change `targetDurationSec` to satisfy a lint; restore the reviewed target unless `request.md` states a duration.
12. Make one pass over warnings, fixing those you agree with; leave the rest for review rather than rerunning lint to chase warnings.
13. Return control to the producer for the student check, then the independent G0 review.
13. Keep the narration unchanged while review runs.
14. Receive the review findings from the producer.
15. Correct content findings through `revise-narration.mjs`.
16. Return to the producer for the bounded fresh-context recheck.
17. If no child is available, the producer requests a fresh top-level review session.
18. Correct findings after review; lock only with `status: "pass"`, empty `blockers`, eight cited passing criteria and the exact current SHA-256.
19. Run the validator and hand the locked script to storyboard/audio.
20. Wrong: rewrite approved narration to satisfy a mistaken ASR number flag. Right: preserve approved text and report the checker issue.

`draft-only` stops after step 19 with the draft, unresolved issues and missing evidence.

## What a quality PASS requires

All eight criteria need cited excerpts covering every section; `reviewedSections` alone is not evidence. Record `centralAnswerEvidence` with `sectionRef`, an answer `excerpt`, and a concrete worked `example`. Check all cold-open numbers. Findings need location, criterion, severity, problem, evidence, fix and resolution; open blockers fail. Every high-risk claim needs source/derivation and narration location; claim-bearing text cannot pass an empty claim list. High-risk work requires independent review of the current hash. See `references/script-review.md`.

## Through-line map

For narrated/mixed, map every spoken section once in order. Use schema v2 with `tension`, section `role`, `answers`, `raises`, `bridgeExcerpt`, and `cut`; retain the purpose, connection, position, takeaway and claim references. See `references/script-review.md` for the contract and migration.

## Language-specific narration

Use the episode language pack for narration guidance. For Vietnamese, the bundled original sample is `library/styles/essay-vi`. Borrow architecture, not wording, examples or scope.

For `language: vi`, read `packs/vi/references/narration-style-vi.md`, `packs/vi/references/delivery-vi.md`, and `packs/vi/references/annotated-examples.md` under the studio code root. Other languages use their pack guidance when available. Core checks do not assume Vietnamese.

## Spoken-text contract

Approved `narration.md` is canonical. Display text must equal the segment's canonical text; pronunciation changes use declared overrides and must never alter a number, operator, sign, quantity or claim. See `video-audio` for the segment and override contract. After any review exists, change spoken text only through `scripts/revise-narration.mjs` with a reason: it archives the old script, blocks review and invalidates segments. Never hand-edit a reviewed script.

## Budget and escalation

Per revision: read the whole current script once for continuity; re-score only changed sections and retain archive-bound evidence for unchanged sections. Review the central answer and cold-open numbers. Run G0; escalate remaining blockers with exact evidence needed.

## References

| File | Read when |
|---|---|
| `packs/vi/references/narration-style-vi.md` | Drafting/editing Vietnamese; voice, genre, formula vocalization, teaching pattern. |
| `packs/vi/references/annotated-examples.md` | Nontrivial explanations, caption-like drafts, weak bridges, the algebra editorial case. |
| `references/script-review.md` | G0 review, findings/evidence, independent review, claim and review schemas. |
