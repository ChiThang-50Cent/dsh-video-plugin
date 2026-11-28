---
name: video-reuse
description: Find, adapt and promote validated scene templates and components across episodes. Use to reuse an existing scene or grow the scene library ("tái sử dụng cảnh", "dùng lại cảnh", "thư viện cảnh"); use video-scene-code only when a custom C scene is needed.
---

# Reuse-first scene library

Search `library/catalog.json` FIRST for a non-retired entry with the same beat and visual style (B). Match audience function and animation mechanism, not title keywords. If none fits, use C starting from the style's reference for that beat. Inspect metadata, source and golden contact sheet.

A = instantiate a tested template with parameters, no coding worker.
B = copy/patch one accepted scene with a minimal diff; rerun changed-content checks.
C = custom only when A/B cannot communicate the idea without distortion. Reuse primitive components/styles.

Catalog entries include `beat`, `visualStyle`, `styleSha256` and `golden` alongside source, preview and QA evidence. Retired entries are kept for evidence but never used as reuse sources or style references.

## Promote safely

```bash
node <studio>/scripts/promote-scene.mjs <id> <scene-code> <preview> <qa-report> \
  --beat <id> --backend <renderer> --version <n> --purpose "<visual intent>" --tags a,b
```

For narrated/mixed episodes, supply the episode's PASS `qa/cue-review.json`; every cue row for the scene must pass all visual verdicts. For silent/text-only, save `check-layout.mjs <scene> --json` with zero issues and zero warnings. Promotion renders a golden contact sheet and copies the scene's transitive relative imports; imports outside the episode scenes directory and bare imports other than `node:` builtins are rejected.

- Works on an empty library; creates parents/catalog idempotently.
- Rejects failing or contradictory QA, warnings for silent scenes, id collisions, symlink escapes, source outside the episode scenes directory, and unsupported imports. The scene must render with the studio renderer.
- Stages copies, hashes source/preview/QA, then atomically renames the scene directory and catalog under a catalog lock. A failure never leaves a partial catalog entry.
- The entry records both catalog `id` and `sourceSceneId`, backend compatibility (verified or explicitly unverified), template version, source episode and hashes. A promoted scene is a COPY/PATCH reference, not automatically a parameterized template.
- Never overwrite an accepted id. Create a new version/id and keep old evidence.

`reuseFrom` must identify a catalog entry with accepted QA, the same beat and visual style, and no retirement; otherwise use `null`. Do not inflate reuse percentages by counting generic library imports as scene-template reuse. Distinguish scene reuse from shared-component usage.

After a successful production, promote only genuinely repeatable scenes: remove episode-specific data, define safe inputs, reference a screenshot/regression check, add limitations, version, QA PASS and update the catalog. If extraction costs more than near-term reuse, keep an example scene instead of building a generic renderer.
A promoted scene carries its episode's content, so it is never copied into a style's `examples/`; style references are recipes with placeholder content (see `library/visual-styles/README.md`). To teach its grammar, write a recipe in an unrelated domain.

Cache keys include template/adapter version, parameters, source assets, fonts and material timing. An untrusted cache is a MISS. Changes invalidate only dependent products.
