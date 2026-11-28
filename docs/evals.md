# Stage evaluations

An eval runs one agent turn against a **copy** of a frozen studio workspace. It checks the resulting stage, protected files and optional verification command, and summarizes behavior from DSH session logs. Use repeated runs to compare variants and routes; a passing score is not a substitute for reviewing the video.

## Case file

See [`kit/eval-case.json`](../kit/eval-case.json) for an example. A case is a JSON object with:

- `schemaVersion`: `1`.
- `id`: a case identifier, used in the run directory name.
- `workspace`: path to the fixture data root, relative to the case file. The runner copies it; it does not run the agent in the source workspace.
- `episode`: episode path relative to the workspace.
- `prompt`: the single user message for the turn.
- `timeoutSec`: execution time limit in seconds.
- `expect.stageBefore`: required stage in the copied fixture. A mismatch is fixture drift, not an agent failure.
- `expect.stageAfter`: array of allowed stages after the turn.
- `expect.progress` (optional): `true` requires the stage or the status detail (for example the scene named as failing) to differ after the turn, so a turn that stops without doing the work fails even when the stage is allowed.
- `expect.offLimits` (optional): absolute paths the turn must not name, such as the live workspace a fixture was cut from or the session-log directory; they join the runs, case and fixture directories in the `isolation` check.
- `expect.untouched`: episode-relative files or directories whose contents must not change, including additions or removals recursively. Include paths that must remain absent too.
- `expect.verify` (optional): array containing a studio script name followed by arguments, e.g. `["validate-episode.mjs", "--release"]`. The runner invokes it with the episode path before those arguments; its exit status must be zero.
- `expect.max` (optional): ceilings for any of `inlineScripts`, `sourceReads`, `gateRuns`, and `steps`. Gate runs are the sum across the tracked gate scripts.

## Run and report

From the studio checkout:

```bash
node scripts/eval-run.mjs /path/to/cases/scene-layout-vertical.json
node scripts/eval-run.mjs /path/to/case.json --runs-dir /path/to/runs --variant candidate --profile <your-profile> --patch /path/to/patch.yml --env KEY=VALUE --dsh /path/to/dsh
node scripts/eval-report.mjs --runs-dir /path/to/runs
node scripts/eval-report.mjs --runs-dir /path/to/runs --json
```

`--patch` and `--env` may be repeated. The default run directory is `$VIDEO_STUDIO_EVAL_RUNS`, or `~/.cache/video-studio-evals`; the default variant is `base` and profile is `default`. Set `--profile` to an installed DSH profile. DSH is selected by `--dsh`, then `$DSH_BIN`, then `dsh` on PATH. Both commands support `--help`; the runner also supports `--json` for a machine-readable score.

`--lessons <lessons.json>` installs that file as the copied workspace's `library/lessons.json`; without it the copy has none, even if the fixture does. Compare a `--variant lessons --lessons <file>` series with a `base` series to decide whether the lessons from `retro.mjs` (see [lessons.md](lessons.md)) reduce gate runs.

A headless `dsh` turn runs the profile's base agent with the studio skills; it does not compose agent presets, so the `video-producer` persona and `scene_worker` are only exercised by `--manual` runs. `score.json` records the preset the session actually used.

For a UI turn, prepare with `node scripts/eval-run.mjs /path/to/case.json --manual`. Open DSH with its working directory set to the printed copied workspace, send the printed prompt, and then run the printed `--score` command. Scoring locates session logs by the copied workspace's cwd. Without a matching session the run cannot pass. Set `DSH_HOME` consistently if the UI uses a non-default DSH home.

Each run directory contains `run.json` and, after scoring, `score.json`; automated runs also capture `events.jsonl` and `stderr.log`. The copied workspace is kept apart, at `$VIDEO_STUDIO_EVAL_WORK` or `~/.cache/studio-work`, under a random name recorded in `run.json`: an agent that lists the parent of its working directory must not find the case and its expectations. A turn whose tool calls name the runs directory, the case directory or the fixture fails `isolation` and its counts should be discarded. The report reads immediate run directories containing `score.json`, shows individual results and groups medians by case, variant and route. A score passes only when the turn completed and the outcome, integrity, isolation, optional verification and limits pass. Runner errors exit 1, usage or fixture errors exit 2; a successfully scored run exits 0 even if its score fails.

## Add a case

1. Freeze a representative data-root workspace outside the run directory. Choose an episode at the intended starting stage and make sure its dependencies are present.
2. Copy the example case, set paths relative to the case and workspace respectively, and write one prompt for the current stage. Specify the expected starting and allowed ending stages and protect evidence or other files that must not change. Add a verifier only when it genuinely passes for the desired result.
3. Prepare a manual run first to check fixture drift and inspect the copied workspace. Run and score the turn, then compare multiple baseline and candidate runs with the report. Keep the original fixture unchanged between runs.

### Episode checkpoints

The example case describes a synthetic series and requires a workspace fixture that you create yourself. Set `workspace` to the fixture path relative to the case file and adjust its expected stages to match the fixture. No production workspace is included.

## Gate calibration

The checked-in `library/calibration/cases.json` corpus tests `narration-g0`, `student` and `cue-review` judgments separately from stage evals. Each case follows [`case.schema.json`](../library/calibration/case.schema.json): `schemaVersion: 1`, a lowercase hyphenated `id`, `gate`, nonempty `input`, `expect` (`verdict: "pass" | "block"` and a nonempty `criterion`), `defectClass`, and `needsLabel`. Drafts marked `needsLabel: true` may leave gate, expectation and defect class null; labelled cases require all three.

Collect the gate's verdicts in a JSON file:

```json
{"schemaVersion": 1, "verdicts": [{"id": "case-id", "verdict": "block"}]}
```

```bash
node scripts/calibrate.mjs score verdicts.json
node scripts/calibrate.mjs import-regressions /path/to/data-root
```

`score` reads the shipped corpus and prints false-pass and false-block counts, denominators and rates per gate, and detection recall per defect class. Missing labelled cases are listed as `unscored` and excluded from rate denominators; zero denominators produce `null`. Duplicate, unknown or unlabeled verdict IDs are rejected.

`import-regressions` reads `<dataRoot>/library/regressions.jsonl` created by feedback recording and writes deduplicated, unlabeled case drafts under `<dataRoot>/library/calibration/drafts/`. Label and review drafts before adding cases to the shipped corpus; importing does not alter it.


## Limits

Stage and file-integrity checks measure only the declared contract; they cannot prove visual quality, truthful evidence, or that an agent followed every instruction. Evidence writes are reported separately and only fail through protected paths. Behavior counts are derived from available DSH logs and classify commands heuristically, so unusual shell commands may be missed. A manual turn must use the copied workspace as its session cwd. Workspaces can be large, and rendering or speech stages may require local dependencies, GPU resources, and substantial time. Small samples and route/provider differences make median comparisons noisy; use repeated runs and review artifacts before drawing conclusions.
