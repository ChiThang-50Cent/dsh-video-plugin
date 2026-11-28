# DSH v0.2.3-alpha.2 integration notes

**Target version:** `v0.2.3-alpha.2`; pin the exact DSH version for reproducibility. DSH requires Node.js `^24.22.3 || >=26.13.1`. Verified on 0.2.3-alpha.2 with Node 24.22.3: both profiles compose, the dispatch plugin boots headless and runs its blocked-failure path, and session-log readers parse the new logs. A full successful scene-worker run on 0.2.3 has not been repeated.

## Verified mechanisms

1. `@deepseek-ai/dsh-agent-preset-registry` selects preset definitions; `@deepseek-ai/dsh-agent-preset` composes persona/tools/skill/boundaries through Cordis YAML. Rows accept `id`, `plugins`, optional `name`, `description`, `order`; children accept `id`, `name`, `config`, `disabled` (including `!!js`).
2. `@deepseek-ai/dsh-skill-filesystem` discovers `<projectRoot>/.dsh/skills`, `<projectRoot>/.agents/skills`, `~/.dsh/skills` and `~/.agents/skills`. The bundle contributes a global `ctx.skills.registerProvider` catalog at bundled rank (600), below project skills, and renders each body using the lookup workspace.
3. The producer's `studio_dispatch` uses `ctx.subagents.startActivation` with the `spawn` provider and caller delivery. Spawn supports both `agentPreset` and `outputSchema`; structured student and storyboard results are recorded as gate evidence. G0 continues to use its evidence-recording CLI.
4. `studio_dispatch` waits in the foreground for its queue and returns one summary, so the producer does not poll. DSH also supports owned background jobs through `ctx.jobs.start`, as used by `dsh-tool-workflow`; foreground execution retains the tool cancellation signal and returns the result directly. DSH's tool timeout policy applies only when a tool declares `timeoutMs`, which this tool does not.
5. `dsh-agent-instructions` auto-loads the workspace `AGENTS.md`; the producer also reads the studio rules path printed in the skill header.
6. A profile lives in `$DSH_HOME/profiles/<name>/` and assembles bundle patches, the profile patch and overlays. `--patch` / `--dump-config` inspect composition without persisting.
7. A profile **bundle** declares `dsh.bundle.patch`; `plugin_manager install_bundle` accepts an absolute local directory, validates the patch and activates it. A configuration-only bundle needs no Host row; this bundle inserts one so its Host code can register skills.
8. Each bundle row targets a package resolvable from the profile or DSH installation. This bundle declares no dependency on shipped packages beyond those rows.

## Bundle layout

```text
package.json        # manifest, files allowlist, dsh.bundle.patch, exports
index.js            # registers skills/*/SKILL.md and prefixes resolved roots
cordis.patch.yml    # video-studio + three preset rows (producer, scene worker, reviewer)
skills/             # nine SKILL.md bodies and narration references
scripts/            # shared root resolver, gates, audio/media/metrics/worker helpers
kit/                # public contract examples
library/            # built-in catalog + style metadata/notes (no user transcript)
locale/, icon.svg   # display metadata
```

## Roots

The plugin and every CLI use `scripts/studio-paths.mjs`:

- **code root**: installed package (read-only in npm installs), holding `skills/`, `scripts/`, `kit/`, `AGENTS.md` and built-in `library/`.
- **data root**: `projects/`, `library/`, `.cache/`; defaults to the current session workspace.

Precedence: explicit `dataRoot`/`--data-root` → `VIDEO_STUDIO_ROOT` → `studio.config.json` (`dataRoot`) → nearest initialized workspace ancestor (marked by `library/catalog.json`), or cwd. Relative explicit and environment values resolve against cwd; config values resolve against the config file's directory. Run the code root's `studio-root.mjs` from the workspace to print effective paths. `init-workspace.mjs` creates the data tree and copies missing built-in narration styles, the `default` visual style and the catalog without overwriting; `new-episode.mjs` calls it.

The package includes the public library, language packs, and TTS provider adapters. User-provided transcripts are not redistributed. `validate-style-refs.mjs` accepts a missing source only when `style.json` declares `sourceBundled: false` and `externalSource`.

## Patch notes

- `0.2.2-rc.1` requires `@deepseek-ai/dsh-tool-fs-search` to declare `sampleOverCapGlobResults`; the row sets `false`.
- A preset card with an invalid child config still mounts as a plugin but appears as **Failed to load**; `agentPresets/list` exposes the reason.
- Do not both install the bundle and pass `--patch cordis.patch.yml` to the same runtime; duplicate preset ids fail declaration loading.
- The refusal code is `CONTENT_REFUSED`. The built-in presets disable `tool-subagent-control` interruption; the plugin's own default is `true`.
- Delegation tools no longer accept `cwd`; children inherit the parent's current directory. Structured `list_agents` results now contain capacity and an `agents` field; read members from `agents`, not the top-level result. The bundle does not parse that result.
- Preset edits affect subsequently created Agents; a live Agent retains its composition. After updating the bundle, reload/restart the profile as appropriate and create a new producer session. Historical children keep their recorded preset identity; do not reuse an old scene-worker child as the new reviewer.
- `studio_dispatch` uses the `spawn` provider with `maxDepth: 1` for checkpoint reviewers, and scene workers only when explicitly opted in. Script accuracy and student review run together. Defaults are eight concurrent jobs, ten seconds between starts and two transient retries.
Exhausted QA and review budgets become open records in `qa/issues.json`. Production continues without manual intervention. Status advances past waived gates, release reports warnings, and the final report lists the known limitations.
- Images: `maxRequestImages` limits retained image occurrences. When the count overflows, DSH requests offloading of the oldest occurrences; the byte budget can also replace older images with placeholders. Any child that reads many images must persist its judgment after each image; `review-cue.mjs record` does this for cue review.
- Prompts target DeepSeek V4.1 Flash: cards put role and one task first, then numbered one-rule steps, then output; known mistakes appear as `Wrong: … / Right: …` pairs; no request to show reasoning; fixed text stays identical across children so the prefix caches. The studio skill bodies are cached when DSH starts, so restart DSH after updating the bundle.
- With DSH's job runtime, bash commands exceeding the foreground timeout continue as background jobs; completion notices let the producer resume without polling.
- Long unattended runs: in the profile's `cordis.patch.yml`, under the model provider row's `config`, set `retryPolicy: { mode: normal, maxRetries: 8, backoff: { initialDelayMs: 2000, maxDelayMs: 60000, jitterRatio: 0.2 } }`, confirm with `dsh --profile <name> --dump-config`, and restart the running DSH instance. Keep the default `streamIdleTimeoutMs` (300 s): reasoning models can stay silent past 120 s before the first token, and each idle timeout discards that thinking and restarts the step (observed: 27 timeouts, ~58 min lost in one writer at 120 s). These are profile settings, not part of the bundle.

## GPU inside the DSH sandbox

The optional GPU runner exposes existing GPU device nodes to sandboxed commands. Add or merge the following row into the home-level `$DSH_HOME/cordis.patch.yml` (use the absolute path to the installed bundle's script, not the workspace data root):

```yaml
- id: sandbox
  name: '@deepseek-ai/dsh-sandbox-local'
  config:
    runnerCommand: ['/absolute/path/to/installed/video-studio/scripts/dsh-gpu-sandbox']
    runnerFailureSignatures: ['bwrap: ']
    probeTimeoutMs: 5000
```

Keep any other existing home patch rows and sandbox configuration you need. Restart DSH so the patch takes effect. The runner requires `bwrap` on PATH and forwards the sandbox profile and command while exposing only existing GPU device nodes. In workspace-write mode it also replaces the sandbox's private `/tmp` tmpfs with the host `/tmp`, so a file the DSH file tools write under `/tmp` is the file sandboxed commands read and write; it adds no other filesystem binds.

Verify from a command executed **inside the same DSH sandbox context** as the intended workload:

```bash
node /absolute/path/to/installed/video-studio/scripts/preflight.mjs --json
node /absolute/path/to/installed/video-studio/scripts/audio-preflight.mjs \
  --provider vieneu --provider-command /absolute/path/to/.venv-vieneu/bin/python --synthesize-sample --require-gpu --json
```

The GPU section distinguishes `available`, `absent` and `hidden-by-sandbox`; host hardware evidence alone is not provider readiness. The recommended encoder is `h264_nvenc` only after a real NVENC encode passes, otherwise `libx264` with a reason. An optional `--python /path/to/python` checks that interpreter's Torch CUDA availability. For speech, require the provider's verified GPU identity and a passing sample; listen for quality.

The built-in Skia renderer defaults to code-animated 2D scenes when preflight passes. Skia's rendering engine and FFmpeg's encoder are independent: CPU rendering can feed NVENC. Inside DSH, `--engine gpu` and NVENC require GPU devices exposed by this runner; verify the Skia engine and the real NVENC encode in the workload's sandbox, not just on the host. Explicit GPU requests must fail rather than silently use CPU; automatic selection may choose CPU and records why.

Do not overlap TTS synthesis with rendering. The renderer's free-RAM guard can refuse to start; libx264 encoding is thread-capped and the renderer attempts reduced scheduling priority, recording priority failures. Scene workers (at most eight concurrently, DSH's active-child limit) render only snapshots; the episode renderer's own scene processes (`--concurrency`, at most three with NVENC) are a separate, bounded limit.

For batch speech use `synthesize-narration.mjs <episode> --python /absolute/path/to/.venv-vieneu/bin/python --require-gpu` after the GPU audio preflight passes in the same execution context. The VieNeu adapter loads the model once and refuses a CPU device when GPU is required. With an offline Hugging Face cache, set `HF_HUB_OFFLINE=1`.

**Security:** this grants sandboxed commands access to GPU devices, with the associated device/driver attack surface and shared GPU resources, and write access to the host `/tmp` (other users' and programs' world-writable temp files included). It changes no other part of the sandbox filesystem policy. To revert, remove the added row or restore the prior `sandbox` row and its configuration in `$DSH_HOME/cordis.patch.yml`, then restart DSH. Re-run preflight in the sandbox to check the resulting visibility.

## Test protocol

1. Use the exact pinned DSH version in a dedicated workspace. Run `node scripts/preflight.mjs`.
2. `--dump-config` confirms rows exist; it does not prove plugins boot.
3. Install the bundle, verify `application: applied` and no bundle error.
4. Boot the Web profile, select `video-producer`, run `/video-produce` with `draft-only`; confirm `AGENTS.md`, skill resolution and roots.
5. Invoke the producer tools with harmless scoped tasks and verify the actual child preset, completion delivery and absence of child delegation tools. A scene task writes only its `scenes/<id>.mjs`; a cue reviewer writes only through `review-cue.mjs`; research/review tasks write only assigned reports. Independently verify narration review catches a false claim without changing production inputs and still blocks G0.
6. Exercise audio/media adapters only where installed. Do not treat a GPU as a verified TTS backend.
7. Then produce the first real user-requested film and collect measured metrics from session logs.

**Do not interpret `--dump-config` success as proof the runtime boots.** Install and test the actual Web runtime and a child invocation.

Sources:
- https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/
- https://github.com/deepseek-ai/deepseek-harness/releases
- https://www.npmjs.com/package/@deepseek-ai/dsh?activeTab=versions
- https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/preset/agent-preset/README.md
- https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/skill/skill-filesystem/README.md
- https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/subagent/tool-subagent/README.md
- https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/workflow/tool-workflow/README.md
- https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cli-help.md
