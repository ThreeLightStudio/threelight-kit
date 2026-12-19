# Procedure: work in progress

Use this when someone returns to a repository, asks what was left unfinished, or asks about uncommitted changes, stashes, worktrees or old branches.

The aim is to say what each leftover was, with evidence, so the user does not have to work it out again. Nothing is changed or removed in this procedure until the user approves.

## 1. Collect

From a local clone of this repository:

```sh
node <clone>/kit check <directory> --only work
```

- `<directory>` is one repository, or a folder that holds several. For a folder, every repository under it is scanned.
- For a folder, run it with `--summary` first. That prints one row per repository. Then run it on the repositories that matter; the full report of a large workspace is long.
- Add `--remote` to attach pull request state. It needs `gh` and the network.
- Add `--json` for the same data as JSON.
- The command only reads. It does not fetch, so upstream counts are as of the last fetch.

Without a local clone, collect the same facts by hand with `git status --porcelain`, `git stash list`, `git worktree list` and `git branch --no-merged <default branch>`. That last command also lists branches that were squash-merged; the kit command leaves those out.

## 2. Work out what each item was

The report says where and when. It does not say what for. For each group of uncommitted changes, each stash, each worktree and each unmerged branch, find the purpose from evidence, in this order:

1. The diff itself. Read it; do not guess from file names.
2. Commits from the same days, on this branch and on the branch a stash was made on.
3. Decision records from the same days, which the report lists.
4. The pull request for the branch, with `--remote`.
5. Earlier sessions, if you have a tool that searches them. Search by the dates and file names in the report.

Changes from different days or folders in one repository are often different pieces of work. Treat each group separately unless the diff shows they belong together.

If the evidence does not show the purpose, say that. Do not make one up.

## 3. Report

Give the user one table. Lead with the oldest and largest items.

| Column | Content |
| --- | --- |
| Item | Repository, and the group, stash, worktree or branch |
| What it was | One sentence, or "unclear" |
| Evidence | What that rests on: the diff, a commit, a record, a session |
| State | Finished or not, as far as the diff shows |
| Suggestion | One of the outcomes below |

## 4. Outcomes

Each item gets one outcome, chosen by the user.

| Outcome | What to do |
| --- | --- |
| Continue | Leave it, and note the next step |
| Keep for later | Commit it on a work branch as described under "Stopping with work unfinished" in the defaults, so the intent is recorded |
| Finish | Commit, open a pull request |
| Drop | Back it up first, then remove it |

Backing up before a drop:

- Uncommitted changes: commit them on a branch, or save `git diff HEAD` and the untracked files outside the repository.
- A stash: `git stash show -p --include-untracked <stash>` saved to a file, or `git stash branch <name> <stash>`.
- An unmerged branch: push it, or tag its tip, before deleting.
- A worktree: handle its uncommitted changes and its branch as above, then `git worktree remove`.

A branch that is already merged, and a worktree on such a branch with nothing uncommitted, carries no unfinished work. Removing it is cleanup, and still needs approval.

## 5. Record

When the user decides to keep something on purpose, such as a long-lived branch or a worktree that stays open, write it in the repository's `AGENTS.md` so the next check does not ask again.
