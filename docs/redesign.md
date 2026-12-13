# ThreeLight Kit redesign

- Status: direction confirmed on 2026-12-05. All five steps of section 11 are built, and the application skeletons are removed.
- This document is design background. An agent doing a task reads [`START.md`](START.md) instead.

## 1. Why redesign

The kit was built and then went unused.

| Symptom | Cause |
| --- | --- |
| The AI sets up each repository from scratch | Nothing tells an agent to use the kit |
| Linter, branch, pull request, versioning and license are discussed again each time | The `git` module explicitly leaves out the recurring Git conventions, and the kit does not cover license or policy files |
| It feels like you must know something before using it | Before the first run you have to know four presets, seven modules and two runtimes |

Of the author's 23 repositories, one was clearly created with the kit.

## 2. Purpose

**Lower the agent's cost of deciding.**

Everything in the kit is one of two things.

- **Record**: used as written. Fixed conventions, verified version combinations.
- **Procedure**: how to find out and check when there is no record. The result of a procedure becomes a record.

## 3. Principles

### Use

1. **There are two entry points.** The user remembers "set it up" and "check it". Modules, presets and runtimes are internals.
2. **Finding and fixing are separate.** Scripts go as far as a report. Changes and deletions happen only after approval.
3. **Nothing unrecoverable is deleted automatically.** Uncommitted changes, stashes and unmerged branches are backed up before removal.
4. **Exceptions are recorded.** What differs from a default on purpose, or was kept on purpose, goes in that repository's `AGENTS.md` so it is not asked again.
5. **Intent is left when work stops.** What was being done, why, how far it got and what is left.

### Distribution

6. **The installed file holds as little text as possible.** The aim is that nothing needs updating after installation. It holds only when the skill triggers, the address of the document to read, and a version marker.
7. **How to update the installed file also lives in the remote document.** The first remote document an agent reads says what to do when the installed version is too low. The installed file does not need to know how.
8. **Rules and procedures are read from the documents in the GitHub repository.** This is so the latest text is always the one read. The agent reads the original text at a fixed address, not a search result. Documents are split by topic so only the needed ones are read.
9. **A document that cannot be read is not made up.** The agent says so, uses a local copy if there is one, and otherwise stops.

### Versions and contribution

10. **Versions are not decided; they are recorded as verified.** "This combination passed on this date in this environment." Recommendations come from those records.
11. **"It works" and "it is recommended" are separate.** A record has one of three levels.

    | Level | Meaning | Who |
    | --- | --- | --- |
    | Reported | A report that setup and verification passed with this combination | Anyone, including an agent |
    | Reproduced | The maintainer or the kit's CI passed the same combination again | Maintainer, CI |
    | Recommended | A judgment that this combination is better in some situation, citing the records behind it | Maintainer |

12. **An agent may propose a contribution.** After succeeding with a new combination, or again with a recorded one, it asks the user whether to open an Issue in the format the contributing document gives.
    - It shows the whole Issue body and gets approval before posting.
    - Project names, code and paths are left out. Only versions and environment go in.
    - If a record of the same combination exists, a success is added to it instead of opening a new Issue.
13. **Scope grows through records.** The kit's own configuration files are for TypeScript projects. Other languages and stacks are not decided in advance by the maintainer; they come into scope as success records accumulate.
14. **Measurement is optional.** The kit defines the verification conditions (install, lint, typecheck, test, build, run) and the measured items (install time, build time, verify time and so on). A contributor may report only pass or fail, or add measurements. Absolute values from different machines cannot be compared, so a measurement states the machine, and comparison stays within one machine.

## 4. Parts

| Part | Where | Role |
| --- | --- | --- |
| Skill | The user's machine (`~/.claude/skills`; Codex uses `~/.agents/skills`, Antigravity `~/.gemini/config/skills`) | Trigger condition, remote document address, installed version. No other text |
| Entry document | Kit repository | The first document the skill reads: the flow, the installed-version check, the way to the other documents |
| Defaults document | Kit repository | Fixed conventions |
| Procedure documents | Kit repository | What to check and how, per column of the check report |
| Verified records | Kit repository | Combinations that passed, with their level |
| Contributing document | Kit repository, `CONTRIBUTING.md` and an Issue form | The format for submitting a record, verification conditions and measured items |
| CLI | Kit repository | Setup (copying files, repository settings) and the check report |
| Configuration modules | Kit repository | Configuration files not tied to an application (Git, quality, agents, TypeScript). Kept as the internals the CLI copies |
| Presets and starters (application skeletons) | — | Removed, together with `kit create`, the runtime declarations and the `react-vite`, `workspace` and `electrobun` modules. A new project is created with its framework's own generator |
| Inherited files | The account's public `.github` repository | Pull request template, `CONTRIBUTING.md`, `SECURITY.md` |

## 5. Where each decision goes

| Kind | Items | State |
| --- | --- | --- |
| Fixed, already the same across repositories | MIT, pnpm, `pnpm verify` in CI, `vX.Y.Z` tags, delete branch after merge | Fixed |
| Fixed, differed between repositories | Linter, branch names, commit messages, pull request template, release process | Confirmed on 2026-12-05, values below |
| Fixed, newly added | Leaving intent in a work-in-progress commit when stopping, checking documents in a pull request, when to clean up worktrees | Not settled |
| Verified record | Versions of the runtime, package manager, framework and linter | The format has to be created |
| Inherited | Pull request template, `CONTRIBUTING.md`, `SECURITY.md` | `.github` repository |
| Asked every time | What is being built, one package or a workspace, public or private | — |

Confirmed values for the items that differed:

- Linter: Oxlint and Oxfmt
- Branch names: `feat/`, `fix/`, `docs/`, `chore/` or `refactor/`, then a short slug
- Commit messages: Conventional Commits, in English
- Pull request template: three sections (what, how it was checked, impact)
- Releases: a release pull request, then a tag and a changelog entry; `0.minor.patch` before 1.0

Protection of `main` is applied through GitHub settings in a public repository and through a rule in `AGENTS.md` in a private one. On a free account the setting could not be enforced for a private repository.

The values themselves live in [`defaults.md`](defaults.md).

## 6. Check report

"Check it" produces one report with five columns.

| Column | What the script finds | What the agent judges |
| --- | --- | --- |
| Rules | What differs from the defaults, what is missing | Whether to change or keep each difference |
| Work in progress | Uncommitted changes grouped by time and folder, where each stash came from, work branches and pull request state, decision records from the same day | What it was, and whether to keep or drop it |
| Cleanup | Unused dependencies and code, merged branches, worktrees to close, documents nothing links to | What to do with unmerged branches and documents |
| Documents against code | Paths, commands and environment variables that do not exist, versions that differ from the real ones, broken links, places where only the code changed | Whether a description of behavior matches the behavior |
| Versions | The current combination against the verified records, `engines` and `peerDependencies` conflicts, usage sites, links to change notes | Which changes are a risk for the usage sites |

- The "work in progress" column must be able to cover the whole workspace at once, not one repository.
- When a document and the code disagree, the code is taken as the current behavior, and the document is fixed or flagged.
- Documents are sorted into keep, archive and delete instead of only deleted. Decision records are kept even when nothing links to them.
- A version is raised on a branch, the verify command is run, and a pass is recorded. A script cannot decide automatically whether behavior changed. What a pass means depends on that repository's tests, so the report states what the verification covered.

## 7. User flows

| Situation | Handling |
| --- | --- |
| New repository, stack decided | Three questions, recommended verified versions, plan approval, apply |
| Structure undecided | Approve a structure proposal (parts, deployed units, one package or a workspace), then the flow above |
| Repository already set up | Check report, add only what is missing, only report what differs |
| Convention question during work | Answered from the defaults document |
| Returning to a repository after a long break | The "work in progress" column reconstructs what was stopped |
| Ending a session | If there are uncommitted changes, leave the intent in a work-in-progress commit |
| Just before making a repository public | Check report, plus `LICENSE`, protection of `main` and policy files |
| Release | Follow the procedure in the defaults document. Automation comes later |
| Raising a version | Check the versions column, verify on a branch, record a pass and propose a contribution |
| A stack the kit has no configuration for | Apply the Git conventions, license and release rules. Recommend the stack's versions from verified records, or say there is no record. After a successful setup, propose a contribution |

## 8. What to reuse and what to build

Reuse:

- `pnpm` and `npm-check-updates`: version candidates, `peerDependencies` checks
- A detector for unused code and dependencies (the `knip` family)
- `git` and `gh`: branch, worktree and stash state
- Prior art for the question, plan, approval flow (the brainstorming and writing-plans skills in obra/superpowers)
- Default files inherited from the account's `.github` repository

Build:

- The skill, the entry document, the defaults document, the procedure documents
- The verified record format, the contributing document and Issue form, the definitions of verification conditions and measured items
- A CLI entry point that takes no arguments, repository settings, the check report
- Collection of work-in-progress groups
- The documents-against-code check
- An `engines` check, a usage-site search, a lockfile comparison summary, a release note collector

Change in the kit (confirmed on 2026-12-05):

- Application skeletons (presets and starters) are removed in step 5. A new repository is made by creating it with the official generator, applying the kit's configuration files, verifying, and recording the combination that passed. `kit create <preset>` changes, so this ships in a version that breaks compatibility.
- Add branch and commit conventions to the `git` module.
- Fix the stale version pins in `modules/git/files/.github/workflows/verify.yml`, which disagree with `runtimes/`.

Not found in the survey, and so where this kit can differ:

- A skill that applies an individual's defaults to a new repository from start to finish.
- A tool that keeps passed version combinations as an open record for other repositories and agents to reuse. The closest, Renovate Merge Confidence, does not publish how it is computed and is visible only inside a pull request.

## 9. Out of scope

- Converting existing repositories to the new conventions.
- Deciding type or behavior changes automatically.
- Building starters for stacks other than TypeScript in advance. That is judged after records accumulate.

## 10. Confirmed and open

Confirmed on 2026-12-05:

- The values in section 5 for the items that differed.
- Configuration modules stay; application skeletons are removed in step 5 (sections 4 and 8).
- Existing repositories are not converted in bulk. Defaults apply to new repositories; an existing one is only reported as "different" until there is a reason to touch it.
- Remote documents are read from the latest `main`. The text on `main` becomes the instructions of every session, so this depends on protection of `main` and pull request review in this repository.
- Documents are split in two from the start: "ThreeLight's defaults" (one owner's choices) and "procedures and records for anyone" (not tied to a stack or a person). Someone else replaces only the defaults document.
- What cleanup treats as a candidate: a branch fully merged into the default branch, a worktree whose folder is gone or whose branch is merged with nothing uncommitted, a dependency with no reference in tracked files, a document no other tracked file names. Age alone is not a criterion. (Chosen during step 3; open to revision.)
- Verified records (chosen during step 5; open to revision): one JSON file per stack under `docs/records/`, with an index in `docs/records/README.md`. A report arrives as an Issue through a form and the maintainer moves it into a record file by pull request. Measured items are install time, verify time, build time and installed size, each with the machine. Every record starts as `reported` and says who, when and with what. `Recommended` requires a `reproduced` record, a stated situation and a reason; when the reason is speed or size, measurements from one machine.
- No skeleton is kept as an exception, Electrobun included (decided on 2026-12-06). A skeleton held here cannot keep up with a stack that is still changing; a record contributed by someone who set it up is the reference instead.

Open:

- The values of the newly added fixed rules in section 5.
- The conditions for protecting `main` in a private repository (to be checked on a real one).
- Whether the CLI runs straight from the repository without installation. That fits principle 6, but needs the network on every run and means running remote code on other people's machines.
- Whether the kit's CI writes `reproduced` records automatically. Not yet: the CI only runs `verify`.
- Whether moving an Issue into a record file is automated. By hand for now.
- Whether leaving intent at the end of a session is only a rule, or enforced by a hook.
- Whether release automation belongs in the same skill.
- Methods that are still only inferred: checking `peerDependencies` against a version that is not installed, the options of `ls-engines`. (`knip` was run on 2026-12-06; what was observed is in `procedures/removal.md`.)

## 11. Order

Building everything at once risks ending up unused again.

1. Defaults document, entry document, skill. This is where the repeated discussions shrink. The rule about leaving intent when stopping goes here too.
2. The "work in progress" column. It is a set of Git commands, so there is little new code.
3. The rules and cleanup columns. Mostly wrapping existing commands.
4. The documents-against-code column.
5. Verified records, the contribution format, the versions column. The most new work.
