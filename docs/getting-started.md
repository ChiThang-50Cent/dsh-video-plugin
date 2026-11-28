# Getting started

This guide installs the bundle in DSH and creates a workspace for an episode. `<studio>` means the installed bundle directory, and `<dataRoot>` means your workspace directory.

## Install DSH and the bundle

1. Install Node.js `^24.22.3 || >=26.13.1`, FFmpeg, and [DSH](https://github.com/deepseek-ai/deepseek-harness). The bundle supports DSH `>=0.2.3-alpha.2 <0.3.0`.
2. Obtain the bundle in a local directory and install its dependencies there with `npm install`.
3. In DSH Web, open **Plugins** and install the bundle from that directory. Alternatively, use `plugin_manager` with `action: install_bundle` and the absolute bundle path.
4. Run `node <studio>/scripts/preflight.mjs` to inspect the available rendering and media tools. See [DSH integration](dsh.md) for GPU sandbox setup when required.

## Create a workspace

Choose a directory for projects, library packages, and caches, separate from the bundle installation.

```bash
node <studio>/scripts/init-workspace.mjs --data-root /path/to/video-workspace
node <studio>/scripts/studio-root.mjs --data-root /path/to/video-workspace
```

Initialization copies missing bundled assets without overwriting workspace files. Set `VIDEO_STUDIO_ROOT` to the workspace path, pass `--data-root` to commands, or start the DSH session in the workspace. The root command prints the resolved paths.

The core defaults to neutral language behavior. Set `"language": "vi"` in a series `project.json` or episode narration metadata to use the bundled Vietnamese pack. A workspace's library package takes precedence over a bundled package with the same ID.

## Set up speech if needed

Silent and text-only episodes do not require a TTS provider. For narrated episodes, configure a supported provider and select a voice package in the series `project.json` or episode `production.json`. Provider runtime settings live in `<dataRoot>/tts.config.json`. Voice package details are in [Voices](../library/voices/README.md).

VieNeu is the bundled example provider adapter. With an existing VieNeu Python environment and CUDA GPU, configure it with:

```bash
node <studio>/scripts/setup-tts.mjs --python /path/to/.venv-vieneu/bin/python --require-gpu
```

The setup checks a sample before saving configuration. If DSH hides the GPU, follow [GPU inside the DSH sandbox](dsh.md#gpu-inside-the-dsh-sandbox). A required GPU never silently falls back to CPU.

## Create your first episode

Open a DSH session in the workspace and select the `video-producer` preset. Ask it to make an episode, for example:

```text
/video-produce
Create a silent episode for the example-series series, ep-001, explaining the water cycle.
```

The producer creates the episode and follows the status cards through production. To inspect an existing episode's next stage, run:

```bash
node <studio>/scripts/studio-status.mjs <dataRoot>/projects/example-series/episodes/ep-001 --prompt
```

The episode directory contains scenes, QA evidence, reports, and the exported master. See [examples](examples.md) for other requests.

## Continue an existing series

Point `VIDEO_STUDIO_ROOT` or `--data-root` at the existing workspace, then open the DSH session there. Keep the existing `projects/`, `library/`, and `tts.config.json` in place. The workspace's styles and voice packages take precedence over bundled assets, so the series keeps its configured language, style references, visual style, and voice package. Ask `video-producer` to create the next episode in that series.
