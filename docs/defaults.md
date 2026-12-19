# ThreeLight defaults

Settled conventions for ThreeLight repositories. Apply them as written. Do not reopen them, and do not ask the user to choose again.

These are one owner's choices. The procedures and records elsewhere in this kit apply to anyone; this file is the part another owner replaces with their own.

A repository's own `AGENTS.md` wins over this file. When the user decides to differ from a default, write the exception there so it is not asked again.

## Fixed

| Topic | Default |
| --- | --- |
| License | MIT, `LICENSE` at the repository root, copyright holder `ThreeLight Studio` |
| Package manager | pnpm, pinned in the manifest `packageManager` field |
| Formatter and linter | Oxfmt and Oxlint, with the settings in [`modules/quality/files`](../modules/quality/files) |
| Verify command | `pnpm verify` runs format check, lint, typecheck and tests |
| CI | On push and pull request: `pnpm install --frozen-lockfile`, then `pnpm verify` |
| Branch names | `feat/`, `fix/`, `docs/`, `chore/` or `refactor/`, then a short lowercase slug with hyphens, for example `fix/login-redirect`. A branch a tool names under its own prefix, such as `codex/` or `dependabot/`, is left as the tool named it |
| Commit messages | [Conventional Commits](https://www.conventionalcommits.org/), in English |
| Default branch | Whatever the repository's default branch is. `main` for a new repository. This file says "default branch" for it |
| Merge method | Squash. Allow only squash merging in the repository settings and turn off merge commits and rebase merging. Set the default squash commit message to the pull request title, so it is used even when the pull request has one commit. The title follows Conventional Commits |
| Auto-merge | Turn on "Allow auto-merge" in the repository settings. Whether a pull request uses it is the owner's choice for that pull request: `gh pr merge --auto --squash` merges it once the required checks pass. It needs the protection below; without a required check it merges at once |
| Merged branches | Deleted after merge. Turn on "Automatically delete head branches" |
| Version | [Semantic Versioning](https://semver.org/). A new project starts at `0.1.0`. The version lives only in the manifest |
| Tags | `vX.Y.Z` |

## Pull requests

The description has three sections:

1. **What**: what changed and why.
2. **How it was checked**: commands run and their result, and what was not checked.
3. **Impact**: what else this touches, including documents that describe the changed behavior.

If the change makes a document wrong, fix the document in the same pull request.

## Releases

1. Open a release pull request that only bumps the manifest version and renames `[Unreleased]` in `CHANGELOG.md` to `[X.Y.Z] - YYYY-MM-DD`.
2. After it merges, tag the commit it made on the default branch `vX.Y.Z` and push the tag.
3. The manifest, the latest changelog entry and the latest tag always carry the same version.

Before `1.0.0` the version is `0.minor.patch`: features and breaking changes bump minor, fixes bump patch. Call out breaking changes in the changelog entry.

## Protecting the default branch

- Public repository: turn on branch protection for the default branch. Require a pull request before merging, require the `verify` status check to pass, and block force pushes and deletion.
- Private repository on a plan that does not allow branch protection: write the rule in `AGENTS.md` instead: no direct commits to the default branch, changes go through a branch and a pull request, and a pull request is merged only after `verify` passes. Auto-merge does not work without protection, so it is not used there.

## After a pull request merges

When a pull request the work was done on has merged, remove what was left locally for it without asking: its worktree, then its local branch. The remote branch is already gone through "Automatically delete head branches".

Remove them only when both hold:

- The worktree has no uncommitted changes. Ignored files are not checked, so look once for one worth keeping, such as a local `.env`.
- The branch's change is in the default branch. `kit check --only cleanup` lists it as merged or squash-merged. A branch with commits added after the merge is not listed, and stays.

`git branch -d` refuses a squash-merged branch, because its commits are not in the default branch. Use `git branch -D` only for a branch the check lists as squash-merged. When either condition fails, leave both and say why.

## Stopping with work unfinished

This rule is provisional; its exact form is not settled.

Do not leave uncommitted changes without a note of what they are. When work stops before it is done:

1. Offer to commit it on the work branch, never on the default branch, as `chore(wip): <what>`. In the body write why the work started, what is done and what is left.
2. If the user declines the commit, put the same three points in the last message.

## Design canvas

ThreeLight's choices for a canvas kept in the repository. How the work moves is in the [design canvas procedure](procedures/design-canvas.md). A canvas that already uses other names keeps them; these apply to a new canvas and to new notes.

Pages and board names:

| Page id | Name | Holds | Board names |
| --- | --- | --- | --- |
| `elements` | 요소 | Confirmed values: color, type, spacing, motion, logo | `Foundation-…` |
| `components` | 컴포넌트 | Parts and their rules of use | `Component-…` |
| `screens` | 화면 | Confirmed screens and their states | `Screen-…`, or the feature's name where the canvas names screens that way |
| `trials` | 시험판 | Drafts not yet decided | `Trial-…`, with the decision number when there is one: `Trial-216-EvidenceTag` |

- More pages may be added, such as demo videos or references, or domain-split screen pages (`screens-<area>`) once a single `screens` page grows large (around 30+ boards). Do not keep a `legacy` page or accumulate decided/discarded drafts on `trials`; Git history holds retired versions.
- Boards that come with a topic: `-Narrow` (390 wide), `-Ko` and `-En`, `-States`.
- Board title: `<screen> · <situation> · <path>`.
- Shared tokens: link or share the product's CSS token file at `design/shared/tokens.css` so new or updated boards use `var(--...)` from the same source as the product code instead of hardcoding hex values.

Notes:

- Written in Korean, in 해요체, with "제가" for the agent.
- The first line of every note carries the date, `YYYY-MM-DD`.
- A note picks the lines it needs from: `정해짐`, `정할 것`, `권고 / 대안`, `제가 정한 것 (바꾸려면 말씀해 주세요)`, `아직 가정인 것`, `넣지 않은 것`, `확인하지 못한 것`, each followed by ` · ` and the text.
- Color: blue (`fill: "blue"`) for the basis and confirmation records, orange for undecided drafts, yellow for how to use the canvas. Older notes are recolored only when the owner asks for a tidy-up.

Fixed wording, which the next session and the owner's own check look for:

| What | Wording |
| --- | --- |
| Draft group heading | `<topic> (YYYY-MM-DD · 정해지지 않음)` |
| Confirmed group heading | `확정 · YYYY-MM-DD · <topic> · (Decision N)` |
| Past draft group (existing canvases only; new confirmations delete discarded drafts instead) | `지나온 시안 · 확정 YYYY-MM-DD · <topic>` |
| Basis note | `기준: main <commit> (YYYY-MM-DD)`, then `캔버스가 앞선 것: <topic> (확정 YYYY-MM-DD, 구현 전)` |
| Top of a value board | `확정 값 (YYYY-MM-DD)` |
| Closing a draft's note | `PR #N로 구현·배포`, or `PR #N 병합까지 확인` when deployment was not seen |

A ThreeLight canvas names this wording in its `canvas.json`, so `kit design check` reads the notes for it:

```json
"wording": { "dated": true, "basis": "기준:", "confirmed": "확정", "past": "지나온 시안", "undecided": "정해지지 않음" }
```

What every ThreeLight product keeps, whatever its values. The one test is whether it leaves the viewer less to judge.

- One primary button per screen, or per section.
- One meaning per color. The accent does one job. Green and red only for good and bad.
- Color is never the only difference; a shape or words go with it.
- Motion is a short, countable list, and nothing outside it. Reduced motion is honored.
- A 1px line rather than a shadow, small corner radii.
- Notices appear in place, not in a dialog. Undo rather than a confirmation dialog for deleting; ask again only for what cannot be undone.
- Plain verbs and the reader's own words. An error says what is still intact.
- A stated status carries its date (`as of Dec 2026`), so it does not read as stale months later.

Each product's own values (colors, fonts, spacing) live on its canvas's `elements` page, not here.

## Versions

Versions of runtimes, frameworks and tools are not defaults. They come from verified records: combinations that passed, with the date and environment.

Read [`records/README.md`](records/README.md) and the record file for the stack, and choose as it describes. Do not answer a version from memory. A stack with no record is handled as the [versions procedure](procedures/versions.md) says.

The kit's configuration modules carry tool versions in the `package.json.snippet` of each module under [`modules/`](../modules). When a record for the stack names a different version, the record wins.

Pin the runtime with `.node-version`, manifest `engines` and `packageManager`.

## Inherited files

A pull request template, `CONTRIBUTING.md` and `SECURITY.md` are meant to come from the account's public `.github` repository, so each repository does not carry its own copy. Those files are not there yet. Until they are, add a pull request template with the three sections above to the repository. `LICENSE` is never inherited; every repository has its own.

## Asked every time

These depend on the project and are not defaults. Ask only for the ones the repository does not already answer.

- What is being built.
- One package or a workspace.
- Public or private.

## Existing repositories

Defaults apply to new repositories. A check on an existing repository reports where it differs and changes nothing. Move it to the defaults only when the user asks, or record the difference as an exception in its `AGENTS.md`.
