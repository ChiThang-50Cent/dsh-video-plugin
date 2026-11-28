---
name: video-workspace
description: Initialize and organize video workspaces, series, episode files, assets, caches and releases, and explain how to use the studio. Use for workspace setup, first-time setup, file organization or usage questions ("how do I use this", "getting started", "hướng dẫn sử dụng", "bắt đầu thế nào", "tạo workspace", "quản lý dự án video"); use video-intake to summarize a request and its sources.
---

# Workspace and provenance

`AGENTS.md` owns standing instructions. Resolve `projects/`, `library/`, `.cache/` and `scripts/` against the `Studio code root` / `Studio data root` lines at the top of each skill, never the session working directory. `scripts/studio-root.mjs` prints them as JSON.

## Usage questions and first-time setup

When the user asks how to use the studio or what to do next, run `node <studio>/scripts/studio-status.mjs` (read-only), read `docs/getting-started.md` at the code root, and answer for this machine: say what is already set up, then give only the missing steps from `nextSteps` with the exact commands. Do not recite the whole guide. Speech setup is `setup-tts.mjs` once per machine (writes `<dataRoot>/tts.config.json` only after a passing sample) and, only to change the default voice, `new-voice.mjs` once per narrator; never run a setup step that installs packages or changes `$DSH_HOME` without the user's approval.

## Roots and initialization

- **Code root** is the installed plugin (skills, scripts, kit, standing rules, built-in library payload). It may be read-only when installed from npm.
- **Data root** is the user's production data. It defaults to the session workspace (or the nearest ancestor containing `library/catalog.json`) and can be overridden with `--data-root`, `VIDEO_STUDIO_ROOT`, or `studio.config.json`; one resolver is shared by the plugin and every CLI helper.
- Under DSH `workspace-write`, the writable boundary follows the Session workspace, not the selected data root or a shell command's `workdir`. Choose a data root within that boundary or arrange an explicitly authorized writable root; an absolute path alone does not grant access.
- Initialize idempotently: `node <studio>/scripts/init-workspace.mjs [--data-root <dir>]`. It creates `projects/`, `library/`, `library/styles/`, `library/scenes/`, `library/templates/`, `.cache/`, a catalog and missing built-in style files. Existing files are never overwritten.
- `new-episode.mjs` runs the same initialization, so a fresh workspace needs no separate init step. A project is `projects/<slug>/`; an episode is `projects/<slug>/episodes/<ep-id>/`.

## Episode artifacts

`production.json` (mode/risk), `request.md`, `execution-brief.md`, `throughline-map.json` + `narration.md` + `claim-check.json` + `narration-review.json` (narrated/mixed), `visual-brief.md` (silent/text-only), `storyboard.json`, `timeline.json`, `scenes/`, immutable `assets/original/`, `audio/segments.json` + `audio/manifest.json` + WAVs, `qa/`, `reports/`, `exports/master.*`, and `work/` scratch.

Narration revisions use `scripts/revise-narration.mjs`; it writes `narration-revisions/` and marks downstream artifacts stale. Never hand-edit a frozen script and never delete a released master or accepted audio.

Reusable catalog, templates, components and previews live under `library/`, not in output dumps. Narration styles in `library/styles/<id>/` contain `style.json`, source reference (or `sourceBundled: false` and `externalSource`), `notes.md` and optional examples. Projects opt in via `project.json.styleRefs`; run `scripts/validate-style-refs.mjs <project-dir>`. Reference material stays in the library.

Voices in `library/voices/<id>/` are selected by episode > project; see `video-audio` for defaults, creation and re-synthesis. Never copy a voice into `skills/` or the bundle; delete only when unreferenced.

Visual looks are separate packages `library/visual-styles/<id>/` (`style.json`, `fonts/`, `refs/`, `notes.md`, `examples/manifest.json`, reference scenes and golden contact sheets, `check.json`, `approval.json`; see `library/visual-styles/README.md` at the code root). Selection: `production.json.visualStyle` (this episode) > `project.json.visualStyle` (the series) > built-in `default`. To change the look:

- reuse an existing look: set `visualStyle` on the project (whole series) or on one episode's `production.json` (one-off);
- derive a new one: `node <studio>/scripts/new-visual-style.mjs <id> --from <existing>`, edit its tokens, optionally add OFL fonts under `fonts/` declared in `style.json.fonts`;
- start from a reference the user gives (video/screenshots, already on disk): first create the package (`new-visual-style.mjs <id> --from <closest-existing>`), then `node <studio>/scripts/extract-style-refs.mjs <id> <files...> --rights "<owner and permitted use>"`, read `refs/contact.png` and the palette in `refs/refs.json`, then set tokens. Take mood, palette and typography direction; never clone a third-party design;
- create reference scenes (recipes) following `notes.md`, existing examples and the recipe contract in `library/visual-styles/README.md`: for each of title, build, compare, transform, data, pattern, process, story, recap and transition, at least two recipes whose placeholder content comes from unrelated domains and never from an episode, including at least one narrated reference with manifest cues;
- run `node <studio>/scripts/render-style-examples.mjs <id>`, then `node <studio>/scripts/check-visual-style.mjs <id>`; fix every issue and warning, regenerate affected goldens and recheck. Never hand-write check or approval receipts;
- for non-autonomous production, ask the user to run `node <studio>/scripts/preview-visual-style.mjs <id> --approve --by <name>` in their terminal. Any package change invalidates the check and approval;
- then re-render (`render-episode` re-renders scenes whose style hash changed) and repeat layout and cue review as applicable. A released master stays untouched; render the restyled cut to a new output path.

## Modes and releases

`narrated`/`mixed` require G0; `silent`/`text-only` intentionally have no narration and must not be given fake audio. Release with `scripts/validate-episode.mjs <episode> --release`; `--lint` is work-in-progress only. A new episode is `INCOMPLETE`, not delivered.

## Reuse, resume and cleanup

If the user asks for another series, create a new project and retain the shared `library/`. For an existing episode, start each turn with `node <studio>/scripts/studio-status.mjs <episode> --prompt` and follow the named stage. Never overwrite an accepted master without versioning. Episode `work/` is scratch; `.cache/` is content-addressed. Neither should be required to recreate an accepted master if sources and external dependencies remain. Do not mutate external originals or delete source/voice/accepted output. Compare hashes and dependents, never just filenames.

Only promote a scene after reproducible QA, a clear parameter schema and a future-reuse reason. Avoid a taxonomy so deep that every new episode needs a new directory type.
