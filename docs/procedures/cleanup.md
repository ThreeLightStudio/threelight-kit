# Procedure: cleanup

Use this when someone asks to tidy a repository: unused dependencies and code, merged branches, worktrees left open, documents nobody reads.

Less clutter means less to search through and less on the disk. Everything the command lists is a **candidate**. Nothing is removed until the user approves.

## 1. Collect

From a local clone of this repository:

```sh
node <clone>/kit check <directory> --only cleanup
```

The command only reads. It lists four kinds of candidate.

| Candidate | How it is found | How it can be wrong |
| --- | --- | --- |
| Merged branches | The branch is fully contained in the default branch, and is not checked out anywhere | A branch that was squash-merged is not contained, so it is not listed here; it shows up as unmerged in the work-in-progress column |
| Worktrees | The folder is gone, or the branch is merged and nothing is uncommitted | Rarely |
| Dependencies with no reference found | The package name, and its command names, appear in no tracked source or config file | Often: a plugin loaded by naming convention, a peer of another package, a tool run by hand |
| Documents nothing links to | No other tracked file mentions the file name | Often: a document reached from outside the repository, or loaded by a glob |

The command does not look for unused code inside files. For that, a dedicated tool such as `knip` can be run in the repository with the user's approval. It downloads and runs a package, so ask first, and treat its output as candidates too.

## 2. Confirm each candidate

- **Merged branch**: nothing to confirm beyond the list. If its upstream is gone, the remote branch was already deleted.
- **Worktree**: for "folder is gone", only the record remains. For "merged and clean", look once for ignored files worth keeping, such as a local `.env`.
- **Dependency**: search for the name yourself, including config files and scripts, and check whether another package needs it as a peer. Removing one is only confirmed when install and the verify command pass afterwards.
- **Document**: read it. Sort it into one of three:
  - **Keep**: still describes how something works. Link it from where a reader would look.
  - **Archive**: no longer current, but explains a past decision. Move it under an archive folder or mark it as historical at the top.
  - **Delete**: wrong or duplicated. Git history still holds it.

  A decision record is always kept, even when nothing links to it. The command already leaves those out.

## 3. Report

One table: candidate, kind, what confirms it, suggestion. Group by kind. Say what was not checked.

## 4. Remove, after approval

| Kind | How |
| --- | --- |
| Merged branch | `git branch -d <name>`. `-d` refuses a branch that is not merged, so do not use `-D` here |
| Worktree, folder gone | `git worktree prune` |
| Worktree, merged and clean | `git worktree remove <path>`, then the branch as above |
| Dependency | Remove it with the package manager on a branch, run install and the verify command, and open a pull request |
| Document | Delete or move it on a branch, in a pull request. Fix any link the change breaks |

Branches and worktrees are local and are removed directly. Dependencies and documents change the repository, so they go through a pull request.

Unmerged branches, stashes and uncommitted changes are not cleanup. They belong to the [work-in-progress procedure](work-in-progress.md), and are backed up before they go.

## 5. Record

When something is kept on purpose, such as a dependency the command cannot see being used or a branch that stays, write it in the repository's `AGENTS.md` so the next check does not raise it again.
