# Changelog

## [Unreleased]

### Removed

- **Breaking:** `kit create`, the presets (`react-vite`, `node-ts`, `web-api`, `desktop-react`), their templates, the runtime declarations, and the `react-vite`, `workspace` and `electrobun` modules. Application skeletons pin versions that age faster than they can be maintained. Create a project with its framework's own generator, apply the remaining modules with `kit init <module>`, and choose versions from `docs/records/`.
- `docs/metadata.md`, which described the template and runtime contract.

### Added

- `kit check --remove <path or package>`: evidence for "can I remove this?". For a file or folder: who imports it, where its path is named, and why it might be loaded without a reference. For a package: where it is declared, imports, scripts, config files, other mentions, what needs it, and related packages. Procedure in `docs/procedures/removal.md`.
- The cleanup column lists source files nothing imports, and withholds the list when it cannot resolve a project's imports.
- Verified records under `docs/records/`: one file per stack, with the first three `reported` records (react-vite, node-ts, web-api) taken from real creation runs.
- `CONTRIBUTING.md` and a "Verified combination" Issue form: how to report a combination that passed, the verification conditions, optional measurements, and the three record levels.
- `kit check` gains a versions column (`--only versions`): the project against the closest verified record, installed packages whose `engines` reject the pinned Node, and peer dependencies that do not fit. `--target <name>@<version>` reports what blocks raising a package or Node, where the package is used, and where its change notes are. Procedure in `docs/procedures/versions.md`.
- `kit record [directory]`: prints a draft report of a project's combination, with versions and environment only.
- `kit check` gains a documents-against-code column (`--only docs`): links and paths that do not exist, commands with no matching script, environment variables that differ between documents and code, versions that differ from the pinned ones, and documents older than the files they point to. Procedure in `docs/procedures/documents-against-code.md`.
- `kit check` gains a rules column (license, package manager, formatter and linter, verify script, CI, pull request template, runtime pin, version, tags, changelog, branch names, commit messages) and a cleanup column (merged branches, worktrees to close, dependencies with no reference found, documents nothing links to), selected with `--only`. Procedures in `docs/procedures/rules.md` and `docs/procedures/cleanup.md`.
- `kit check [directory]`: a read-only report of unfinished work (uncommitted changes, stashes, worktrees, unmerged branches) for one repository or every repository under a folder, with `docs/procedures/work-in-progress.md` describing how an agent uses it.
- Agent skill (`skill/threelight-kit/SKILL.md`) that points to an entry document read from this repository (`docs/START.md`).
- `docs/defaults.md`: settled conventions for license, package manager, linter, branch names, commit messages, pull requests, releases and protection of `main`.
- `docs/redesign.md`: the redesign direction (records and procedures, check report, verified version records).

### Changed

- `docs/procedures/removal.md` says how to use `knip` for unused exports, from an actual run: the command, that it runs the project's configuration files, and how to tell when its result cannot be trusted.
- The four modules are a neutral baseline for a single-package Node/TypeScript project. Gone from them: the React lint plugin and rules, the `jsx` and DOM settings, the `apps/web` alias, the workspace `include`, and the Turbo and Electrobun ignore entries. Each module README says what to add back for a React or multi-package project.
- `kit init quality` applies the typescript module first, so `verify` passes on a project without a `tsconfig.json`.
- The agents module's `AGENTS.md` no longer names personal skills and points to `docs/defaults.md`.
- This repository follows its own defaults: a pinned pnpm, `.node-version`, Oxfmt and Oxlint as development tools, `pnpm verify`, a CI workflow, a pull request template and an `AGENTS.md`. The CLI still has no runtime dependencies and runs from a clone without an install.
- Runtimes: Node 24.14.1 → 24.21.0 (Node 24 LTS) and pnpm 10.33.2 → 12.9.1 across `runtimes/node24.json` and `runtimes/node24-desktop.json`; generated `.node-version`, manifest `engines`/`packageManager`, and CI follow.
- quality: oxfmt 0.68.0 → 0.71.0, oxlint 1.83.0 → 1.86.0, vitest ^3.2.4 → ^5.0.3; TypeScript stays on ^5.9.2 (TypeScript 7 is the newly released native compiler and is not adopted yet).
- react-vite: react/react-dom ^19.1.1 → ^19.3.0, vite ^7.1.3 → ^8.3.2, @vitejs/plugin-react ^5.0.2 → ^6.1.1, @types/react(-dom) → ^19.3.0.
- electrobun: 2.0.1 → 2.0.2, with `hutch.config.ts` electrobun pins (module and desktop template) synced to 2.0.2 so hutch resolves the matching cottontail release.
- pnpm 12 rejects installs whose dependency build scripts are not approved: the web-api template `pnpm-workspace.yaml` now declares `allowBuilds: esbuild: true` (matching the workspace module), and the node-ts template gains a settings-only `pnpm-workspace.yaml` with the same approval for tsx's esbuild.

### Added

- Runnable Node TypeScript, React/web-API workspace, and unsigned macOS ARM64 desktop starters, with runtime-specific tests and actual build verification.
- Shared web/API environment and health contracts, preflight port checks, bounded readiness, and coordinated owned-process cleanup.
- Native runtime platform, architecture, and executable checks before generation, with a matching macOS ARM64 CI runner.
- Portable and packed P1 integration checks, including compiled Node execution, HTTP development/production serving, and optional actual native builds.
- Runnable `kit create react-vite <directory>` starter with source, rendering test, root-source aliases, development/build/preview scripts, agent guidance, and CI.
- JSON module dependency metadata with recursive dependency-first ordering and cycle/unknown-dependency validation.
- Creation runtime metadata shared by local installation, manifest declarations, and CI, with pinned pnpm execution without a global reinstall.
- Non-mutating creation and configuration dry runs, pre-write destination/composition checks, and recovery commands for failed installation or verification.
- Packaged creation tests covering two independent projects, development/preview serving, frozen installation, and expected check failures.

### Changed

- `list` distinguishes runnable starters from configuration-only presets. `init` retains its workspace configuration and merge behavior; dependencies now apply before consumers.
- Creation verification requires collected tests and includes the production build without rewriting source. Existing configuration-only verification remains unchanged.
- Creation-only presets reject `init` with an actionable `create` command; desktop creation omits release scripts through explicit recipe metadata.

### Fixed

- Runnable desktop watching includes both application source trees and ignores generated native output; launcher cleanup survives an early CLI exit.
- Runnable web/API shutdown remains active across repeated package-manager signals and cleans its detached server groups.

- CLI: `requires` dependency resolution never matched — the parser only accepted `requires: [a, b]` array syntax while module READMEs declare dependencies in prose (`**requires: a**`), so `init` never pulled in declared dependencies (caught by the new smoke tests)
- CLI: `init` no longer fails on modules that don't provide `format`/`verify` scripts — those steps now run only when the merged `package.json` has them (previously bare `kit init agents` / `typescript` / `electrobun` died with `ERR_PNPM_NO_SCRIPT` after a partial init)
- git: `verify.yml` moved to `files/.github/workflows/verify.yml` so the CLI copies it to the location GitHub Actions requires (previously it landed at the project root, where it does nothing)

### Added

- Initial CLI (`kit`) with `init <preset|module>` and `list` commands: copies module `files/`, merges `package.json` snippets, resolves `requires` dependencies, runs `pnpm install` / `format` / `verify`
- Presets: `react-vite`, `desktop-react`
- CLI smoke test suite (`tests/smoke.js`, wired as `test:smoke` / `test:smoke:full` npm scripts): fast tier stubs `pnpm` to verify copy/merge/dependency resolution offline; `--full` tier runs a real install + verify

### Changed

- README updated to reflect the CLI and presets (previous version stated neither existed yet)

## [0.1.1] - 2026-09-26

### Fixed

- quality: Added `node_modules/**` to `.oxlintrc.json` ignorePatterns to prevent oxlint scanning node_modules (verified across 2 test projects)

### Documented

- quality: Added explicit note about config file copy requirement — if `.oxlintrc.json` is not copied, lint will fail on node_modules

## [0.1.0] - 2026-09-25

### Added

- Initial repository setup with restored remote origin
- MIT LICENSE file added
- Initial version tag v0.1.0 created
- .gitignore for Node.js/pnpm projects
- README documentation
- Core project structure with modules
