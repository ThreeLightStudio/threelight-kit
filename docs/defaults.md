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
