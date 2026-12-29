# Changelog

## [Unreleased]

### Added

- A web SEO and GEO procedure, `docs/procedures/web-seo.md`, for repositories with a public website, landing page or documentation site: scope and public-vs-app crawler boundaries, static HTML and multilingual `hreflang` parity, SERP metadata length caps, localized `1200×630` share cards and favicons, discovery files (`robots.txt`, `sitemap.xml`, `llms.txt`), real `404.html`, host-scoped preview `noindex` and Cache-Control hygiene, honest global JSON-LD and orphan-free internal linking, route/font bundle splitting for Core Web Vitals, automated repository checks, and live post-deploy auditing and search registration. `docs/START.md` routes to it only when a repository has a public website.
- The skill triggers on public web SEO and GEO setup and auditing. Skill version 3: an installed version 2 or lower is told to update.
- The design canvas viewer (`0.2.0`) supports a session-only right-hand review panel via `?review=BoardA,BoardB` (or repeated `?review=BoardA:summary|point@.selector&review=BoardB`) without modifying `canvas.json`. Items keep persistent numbers (`1`, `2`, `3`, …), expand as an accordion when selected, and allow `@.class`, `@#id`, or `@[attr]` detail points to zoom and outline that element clamped to the board frame. `#board=` and `?review=` also accept an optional `.html` suffix. `docs/procedures/design-canvas.md` now guides agents to present multi-board reviews with a single `?review=` URL and matching numbers instead of separate board links or `file://` `.html` links.
- `kit check`'s `rules` column reports target-state design canvas readiness (`design-viewer`, `design-tokens`, `design-wording`) whenever a repository has `design/canvas.json`, leaving repositories without a canvas untouched.
- `kit design check` supports optional `"draft": { "page", "prefix" }` overrides and checks `<!-- part:Name ... -->` shared-part markers for unclosed tags, missing source boards, and drifted copies against matching marked blocks.
- A design canvas procedure, `docs/procedures/design-canvas.md`: drawing a draft, what comes with a topic, writing boards and notes, the steps of confirming, bringing the code in line, converging an existing canvas to the current standard, and starting a canvas only when asked. `docs/START.md` routes to it when a repository has `design/canvas.json` and the work changes how something looks.
- ThreeLight's own canvas choices in `docs/defaults.md`: page names, board prefixes, note voice and fixed wording, note colors, and the visual principles every product keeps.
- The skill triggers on UI and visual work in a repository with a design canvas, and names CI workflows, `AGENTS.md` and decision record templates. Skill version 2: an installed version 1 is told to update.
- Antigravity's skill path, `~/.gemini/config/skills/threelight-kit/SKILL.md`, beside Claude Code's and Codex's.
- `kit design check` reads the notes when `canvas.json` has a `wording` field naming the owner's words: a note without a date, a missing basis note, a confirmed group left on the draft page, an undecided group on a confirmed page. Each part runs only when its key is set; the kit holds no one's words. The kit's own canvas names ThreeLight's.

- Known defects of recorded versions. A defect belongs to a package and a version range, not to a record, and is matched when records are read, so one defect marks every record that uses a matching version. The kit keeps the ones advisory databases do not attach to a record's own packages in `docs/records/defects.json`; with `--remote` the advisory databases are asked too. Record files are not edited for a defect.
- A record can be marked `superseded`, with `supersededBy` and a checkable `reason`, once a successor combination was verified. Only the maintainer sets it. A defect alone leaves a record current.
- `kit records [--stack <id>] [--for <kind>] [--remote] [--json]` lists the records in choosing order: superseded records apart, records with a known critical defect after the rest, then level, kind, date and successes.
- The versions column of `kit check` lists the closest record's known defects, warns when it has no verified successor, and when it was superseded, follows the chain to its end and compares the project with that record too.
- `kit record --replaces <record id> --reason <text>`, and an optional "Replaces" field on the "Verified combination" Issue form: a reporter proposes that a combination replaces a record.
- The `vitest` versions below 4.1.12 are in the defect list: below 4.0.0 they always install a `tinypool` covered by GHSA-5gmw-xhrv-c9v3 and GHSA-85c8-ppgw-ccpr (critical), and from 2.1.0 they install an `@vitest/mocker` covered by GHSA-qxg6-89mg-rqv8. `react-vite-2026-12-06`, `react-vite-extension-2026-12-06` and `web-api-desktop-2026-12-06` now show the warning.

- `docs/START.md` says what to do when the local clone is older than the document: a command that answers with usage text means the clone needs updating.
- A `design` module: a read-only design canvas kept in the repository. One viewer file with no dependencies and no network, an empty canvas, and an example. The format is in `docs/design-canvas.md`. Applying it copies files only; it installs nothing and runs none of the project's scripts, and applying it again keeps the canvas the project owns.
- The design canvas viewer zooms the canvas, not the browser page, on Cmd or Ctrl with + and −, and fits the page on Cmd or Ctrl with 0.
- `kit design check [directory]` reports, read-only, where a canvas folder breaks its format. When `canvas.json` names where the product keeps its strings (`copy`), it also reports wording on a confirmed board that is close to the product's but not the same. It says when the viewer in the folder is not the one the kit ships, and for a canvas in an older format it lists what to change instead of reading it.
- A module can name files `init` must not overwrite (`keep`) and say that it only copies files (`filesOnly`) in its `module.json`.
- A "Wrong finding" Issue form, and a section in `CONTRIBUTING.md` on reporting one and how it is fixed: a test first.
- `docs/field-runs/`: records of running the kit on real repositories. The first is the run on five public repositories at 0.2.0.

- `kit record --url` prints the address of a new "Verified combination" Issue with the form filled in, `--setup <text>` fills "Set up with" and `--for <kind>` fills "Used for". Nothing is sent.
- Defaults for merging: squash is the only merge method, "Allow auto-merge" is on, and protection of the default branch requires the `verify` check. Whether a pull request uses auto-merge stays the owner's choice for that pull request.
- `kit check --remote` reports three more rules: `merge-method`, `required-checks` (whether the default branch requires `verify`) and `auto-merge`, which is `different` when it is on but no check is required, because it would then merge at once.
- An optional "Used for" on the Issue form and `usedFor` on a record: the kind of thing built. Two records of the same stack can now be told apart, the check report shows it beside the closest record, and choosing prefers a record whose kind matches.

- A second React with Vite record, `react-vite-2026-12-06`: a combination in use (Vite 7, Vitest 3, pnpm 10) in a PWA, verified from a fresh clone.
- A third React with Vite record, `react-vite-extension-2026-12-06`: a combination in use (Vite 6, TypeScript 6, pnpm 11) in a Chrome extension.
- A second workspace record, `web-api-desktop-2026-12-06`: a combination in use (Vite 7, Turborepo, Tailwind CSS 4, Electrobun) in a web application with a Node server and a desktop shell.
- `CONTRIBUTING.md` says a report may come from an existing project and from a private one.

### Changed

- The design canvas viewer (`0.1.2`) improves panning and dense-page loading with CSS containment, off-screen iframe visibility culling, `requestAnimationFrame` transform coalescing (skipping zoom CSS variable updates during pure panning), and a concurrency-limited (4) center-first board load queue. Measured in [`docs/field-runs/2026-12-13-design-viewer-performance.md`](docs/field-runs/2026-12-13-design-viewer-performance.md).
- The design canvas role is now documented as a lightweight pre-code decision gate rather than a permanent mirror of shipped screens, with shared CSS tokens at `design/shared/tokens.css` (dogfooded in this repository and verified against the shipped viewer `:root` block by `tests/design.js`).
- The defaults say "default branch" instead of `main`, since a repository's default branch can have another name. The git module says to change the workflow's push branch when it is not `main`. Release tags go on the commit the release pull request made on the default branch, which is not a merge commit under squash.
- The `web-api` stack is now matched automatically, by `react`, `vite` and `tsx` together. It was chosen by hand before, so `kit check` never compared a project with it.
- `kit record` lists only the packages the matching stack's records name and gives the names of the rest in one line; `--all` lists every package. With no matching stack it lists all, as before. JSON output gains `usedFor`, `setup`, `nodeFromRunning` and `packagesLeftOut`.
- `kit record` reports the Node that ran the command, not what the project asks for, which can be a range. The notes say what the project asks for when it differs, or that it pins none. JSON output gains `nodeDeclared`.
- `docs/procedures/versions.md` says how to tell the user that no record matches: where the agent looked, that the project is not at fault, and what happens next.

### Fixed

Wrong findings seen when `kit check` was run on five real repositories.

- Documents column: a path is no longer reported as missing when its sentence says to create it (the report counts these), when it exists under a workspace package, or when the document is a to-do list, roadmap, backlog or plan. The same missing target is listed once with its number of mentions.
- Documents column: a shell variable the document sets and expands itself, or sets from a command's output, is no longer reported as an undocumented environment variable.
- Rules column: branches named by a tool under its own prefix (`codex/`, `claude/`, `dependabot/` and others) and the first commit of a repository are not judged. `docs/defaults.md` says the same for branch names.
- Cleanup column: `jsdom`, `happy-dom` and `edge-runtime` count as used when a test-environment comment or setting names them.
- Versions column: each difference from a record is marked `behind`, `ahead` or `differs`, and the table is left out when nothing matches.

## [0.2.0] - 2026-12-06

This release turns the kit from a set of configuration modules into settled conventions, read-only checks and verified version records. The direction is described in `docs/redesign.md`.

Starters and a `kit create` command were built after 0.1.1 and removed again before this release; they were never part of a release and are not listed.

### Removed

- **Breaking:** the `react-vite`, `workspace` and `electrobun` modules. The kit no longer carries anything tied to one framework or application shape. Create a project with its framework's own generator, apply the remaining modules, and choose versions from `docs/records/`.

### Added

- CLI (`kit`), with no runtime dependencies, run from a clone: `list`, `init <module>`, `check` and `record`.
- `kit init <module>`: copies a module's files, merges its `package.json` snippet, applies the modules it requires first, installs, and runs the format and verify scripts when they exist. `--dry-run` shows what would change.
- Agent skill (`skill/threelight-kit/SKILL.md`) that points to an entry document read from this repository (`docs/START.md`).
- `docs/defaults.md`: settled conventions for license, package manager, linter, branch names, commit messages, pull requests, releases and protection of `main`.
- `kit check [directory]`: a read-only report of unfinished work (uncommitted changes, stashes, worktrees, unmerged branches) for one repository or every repository under a folder, with `docs/procedures/work-in-progress.md` describing how an agent uses it.
- `kit check` gains a rules column (license, package manager, formatter and linter, verify script, CI, pull request template, runtime pin, version, tags, changelog, branch names, commit messages) and a cleanup column (merged branches, worktrees to close, dependencies with no reference found, documents nothing links to), selected with `--only`. Procedures in `docs/procedures/rules.md` and `docs/procedures/cleanup.md`.
- `kit check` gains a documents-against-code column (`--only docs`): links and paths that do not exist, commands with no matching script, environment variables that differ between documents and code, versions that differ from the pinned ones, and documents older than the files they point to. Procedure in `docs/procedures/documents-against-code.md`.
- `kit check` gains a versions column (`--only versions`): the project against the closest verified record, installed packages whose `engines` reject the pinned Node, and peer dependencies that do not fit. `--target <name>@<version>` reports what blocks raising a package or Node, where the package is used, and where its change notes are. Procedure in `docs/procedures/versions.md`.
- `kit check --remove <path or package>`: evidence for "can I remove this?". For a file or folder: who imports it, where its path is named, and why it might be loaded without a reference. For a package: where it is declared, imports, scripts, config files, other mentions, what needs it, and related packages. Procedure in `docs/procedures/removal.md`.
- The cleanup column lists source files nothing imports, and withholds the list when it cannot resolve a project's imports.
- `docs/procedures/removal.md` says how to use `knip` for unused exports, from an actual run: the command, that it runs the project's configuration files, and how to tell when its result cannot be trusted.
- `kit record [directory]`: prints a draft report of a project's combination, with versions and environment only.
- Verified records under `docs/records/`: one file per stack, with the first three `reported` records (react-vite, node-ts, web-api) taken from real creation runs.
- `CONTRIBUTING.md` and a "Verified combination" Issue form: how to report a combination that passed, the verification conditions, optional measurements, and the three record levels.

### Changed

- **Breaking:** The four modules are a neutral baseline for a single-package Node/TypeScript project. Gone from them: the React lint plugin and rules, the `jsx` and DOM settings, the `apps/web` alias, the workspace `include`, and the Turbo and Electrobun ignore entries. Each module README says what to add back for a React or multi-package project.
- **Breaking:** the quality module requires the typescript module, so applying quality also adds a `tsconfig.json` and a Vitest config.
- quality: pnpm 10.33.2 → 12.9.1, Node `>=24.14.1` → `>=24.21.0`, oxfmt 0.68.0 → 0.71.0, oxlint 1.83.0 → 1.86.0, vitest ^3.2.4 → ^5.0.3. These are the versions in the verified records; a record wins when it differs.
- git: the workflow file is at `files/.github/workflows/verify.yml`, reads Node from `.node-version` and pnpm from `packageManager`, and runs on pull requests and on pushes to `main`.
- The agents module's `AGENTS.md` no longer names personal skills and points to `docs/defaults.md`.
- This repository follows its own defaults: a pinned pnpm, `.node-version`, Oxfmt and Oxlint as development tools, `pnpm verify`, a CI workflow, a pull request template and an `AGENTS.md`. The CLI still has no runtime dependencies and runs from a clone without an install.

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
