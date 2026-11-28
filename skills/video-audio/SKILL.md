---
name: video-audio
description: Segment approved narration, synthesize or re-synthesize speech, and measure audio timing. Use for voice-over, TTS or re-voicing ("lồng tiếng", "lồng tiếng lại", "tổng hợp giọng nói") after narration passes G0; script writing belongs to video-narration.
---

# Audio and speech

The audio step consumes a frozen script. It never improves, shortens, paraphrases or re-voices the approved meaning.

## Preconditions

1. Use only frozen, G0-passing narration.
2. Run `node <studio>/scripts/validate-narration.mjs <episode-dir>`.
3. After segmentation, rerun with `--segments audio/segments.json --require-segments`.
4. Follow status for missing or stale reviews. A gate waived by a known issue permits progress.
5. For silent/text-only production, validate music, SFX and visual timing instead.

## Choose the voice

Speech uses the provider and device selected by the voice package and `<dataRoot>/tts.config.json`. Never silently fall back to CPU when GPU is required. The optional VieNeu adapter uses CUDA and provides its own default voice.
Tempo precedence: `--tempo`, `production.json.tempo`, voice package, then 1.0; use a number from 0.5 to 2.
`production.json.voicePackage` overrides `project.json.voicePackage`; packages under `<dataRoot>/library/voices/<id>/` specify a built-in voice or a reference WAV, exact transcript and rights, and optionally tempo.

1. Without a user-selected voice, use the episode or project voice package, or the default built-in voice.
2. Never substitute another speaker or ask the user to listen mid-pipeline.
3. Create a package with `node <studio>/scripts/new-voice.mjs <id> --provider-voice "<name>" [--tempo 1.1] --rights "VieNeu-TTS built-in voice"` or `--reference <wav> --ref-text "<exact words>" --rights "<owner and permitted use>"`.
4. Use `node <studio>/scripts/preview-narration.mjs <episode>` to join clips and pauses into `review/narration-preview.m4a` and a time-indexed cue sheet.
5. Re-synthesize to a new output path after voice or tempo changes.
6. Use `--voice <name>` or `--voice-reference`/`--ref-text` only for one-off tests, not with packages.

## Preflight the actual backend

Before batch synthesis, run:

```bash
node <studio>/scripts/audio-preflight.mjs --episode <episode> --provider <provider> [--voice-package <id>] [--tempo <0.5–2>] \
  [--provider-command <venv>/bin/python] --synthesize-sample --require-gpu [--json]
```

- `nvidia-smi` proves hardware, not that the TTS provider uses it. Provider/device readiness is verified by the configured device probe **and** a short sample. If `--require-gpu` cannot be verified, stop; never silently run CPU for a long batch.
- VieNeu has no CLI: `--provider-command` is its venv python, which runs `adapters/tts/vieneu/vieneu_batch.py` and must affirm a CUDA identity. If the sandbox hides the GPU, follow `docs/dsh.md`. Never wrap the provider in an ad-hoc shell adapter.
- Transcribe the preflight sample with `node <studio>/scripts/asr.mjs <sample>`; compare it with the sample text and check every number and operator was heard.

## Batch synthesis

After the preflight passes, synthesize the whole `audio/segments.json` with one long-lived process that loads the model once. With a saved runtime (`<dataRoot>/tts.config.json`, from `setup-tts.mjs`; `setup-tts.mjs --show` prints it) no engine flags are needed; if none is saved, ask for the paths and run `setup-tts.mjs` rather than retyping them per command:

```bash
node <studio>/scripts/synthesize-narration.mjs <episode> [--voice-package <id>] \
  [--python <venv>/bin/python --require-gpu] [--voice <name>] [--tempo <0.5–2>] \
  [--timeout-ms 120000] [--overall-timeout-ms 3600000] [--retries 1]
```

- A segment must match the narration hash. CUDA requests reject CPU helpers; bounded segment timeouts retry with fresh helpers within `--retries`. Run TTS/ASR through bounded jobs (`scripts/lib/bounded.mjs`); never loop a provider CLI per segment or retry forever.
- `audio/manifest.json` records provider, interpreter, version, device, model, voice and settings; each chunk has `segmentId`, path, SHA-256, measured duration and fingerprint. It is written after each segment; unchanged text/model/voice/tempo/file hashes resume from cache. Keep preflight evidence when needed.
- Inspect cloned references for readability, duration, silence and clipping; timbre still needs listening.

## Segment without rewriting

Create `audio/segments.json` at sentence/paragraph boundaries the engine handles naturally. There is no universal word count and no "one scene = one chunk".

The schema is version 2: `narrationSha256` binds the frozen file and `segments[]` contains `id`, `paragraphStart`, exact `text`, optional `displayText` and `spokenText`, optional `pronunciation: { version: 1, overrides: [...] }`, and `audio` (path relative to episode, e.g. `audio/narration/seg-001.wav`).

Contract:

- `text` is copied from spoken prose, not retyped. Normalized concatenation of every `text` in order must equal the frozen spoken prose exactly.
- `displayText` is the on-screen wording and must equal `text`; subtitles use it, never `spokenText`.
- `spokenText` may differ only through declared `pronunciation.overrides`. Every override needs `from`, `to`, `kind`, `provenance`, `justification`, and `risk`. The tool reconstructs `spokenText` from the overrides; an undeclared change fails.
- Synthesis and speech checking remove Markdown emphasis, heading and list markers from spoken text; keep canonical `text` unchanged.
- An override may normalize pronunciation under the episode language pack, but may **never** change numbers, operators, signs, quantities or a mathematical claim. `trừ` → `cộng`, `âm` → `dương`, a changed number or an omitted quantity fails the gate even if marked reviewed. Ambiguous but meaning-preserving readings need `reviewed`, `reviewedBy` and a resolved `reviewRef`.
- If the script must change, revise it autonomously. Use `scripts/revise-narration.mjs`; it blocks the review and moves the old segment manifest aside. Never keep old audio for a new hash.

## Targeted audio QA

1. Run `node <studio>/scripts/spell-letters.mjs <episode-dir>` before synthesis.
2. Run `node <studio>/scripts/qa-audio.mjs <episode-dir>` to check numbers and operators.
3. After synthesis, run `node <studio>/scripts/check-speech.mjs <episode-dir>` to write `qa/speech.json`.
4. Redo failed clips with `synthesize-narration.mjs --redo <ids>` and `check-speech.mjs --only <ids>`, at most twice.
5. Run `node <studio>/scripts/check-speech.mjs <episode-dir> --adjudicate` for remaining flags.
6. Reword and resynthesize critical-mismatch sentences yourself, at most twice per segment. Status tracks this in `qa/attempts.json`. Keep the latest take, record an issue and continue if the budget is exhausted.
7. Carry `asr-unverified` into final review; do not treat it as listening evidence.
8. Use `--review` only when a user chooses to listen; never impersonate a listener.
9. Wrong: stop for human ASR approval. Right: adjudicate after two redo rounds.
10. After rendering the master, run `node <studio>/scripts/check-speech.mjs <episode> --master [--file exports/master.mp4]`. This transcribes the actual master at timeline segment boundaries; fix critical mismatches, including repeated speech, and rerender. On budget exhaustion, record an issue and continue.

## Synthesis, cache and timeline

1. Reuse unchanged WAVs; fingerprints include normalized `spokenText`, voice, model/version, seed when meaningful, language and parameters. Never cache failures.
2. `qa-audio.mjs --audio` checks readability, duration, silence and clipping; unknown engines remain unknown.
3. Measure WAVs, then `node <studio>/scripts/build-timeline.mjs <episode>` builds frame-aligned timing from storyboard `narrationSegments`; never calculate it by hand.
4. Keep licensed, attributed music/SFX as separate stems at suitable loudness.
5. The manifest binds the narration hash to exactly one probeable hashed chunk with measured duration per approved segment; stale markers block release. Audio QA belongs in `qa-audio` output, not the manifest. Do not regenerate unchanged audio for scene/layout edits.
