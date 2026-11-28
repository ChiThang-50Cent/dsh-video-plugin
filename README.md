# Video studio for DSH

This DSH bundle supports video production from an episode brief through narration, scenes, rendering, review, and release. Projects, voice packages, styles, and caches live in a workspace separate from the installed bundle.

Follow [Getting started](docs/getting-started.md) to install DSH and the bundle, create a workspace, and produce an episode. The guide also covers continuing an existing series and optional speech setup.

## What is included

- The `video-producer` preset and skills for production, narration, audio, scenes, and QA.
- Episode status, validation, rendering, review, and evaluation scripts.
- A neutral language default and a Vietnamese language pack. Select Vietnamese with `language: "vi"` in the project or episode settings.
- A TTS provider interface and the bundled VieNeu adapter. Speech is optional for silent and text-only work.
- The `essay-vi` narration style and `default` and `frosted-glass` visual styles. Workspace library packages take precedence over bundled packages.

## Documentation

- [Getting started](docs/getting-started.md) for installation and your first episode.
- [DSH integration](docs/dsh.md) for bundle configuration and optional GPU sandbox access.
- [Architecture](docs/architecture.md) for the production pipeline.
- [Stage evaluations](docs/evals.md) for evaluation cases and scoring.
- [Narration styles](library/styles/README.md), [visual styles](library/visual-styles/README.md), and [voices](library/voices/README.md) for library package formats.

The software is licensed under [MIT](LICENSE). Bundled fonts have separate licenses in `library/visual-styles/frosted-glass/fonts/`.
