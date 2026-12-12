# Procedure: cleanup

Use this when someone asks to tidy a repository: unused dependencies and code, merged branches, worktrees left open, documents nobody reads.

Less clutter means less to search through and less on the disk. Everything the command lists is a **candidate**. Nothing is removed until the user approves.

## 1. Collect

From a local clone of this repository:

```sh
node <clone>/kit check <directory> --only cleanup
```

The command only reads. It lists five kinds of candidate.

| Candidate | How it is found | How it can be wrong |
| --- | --- | --- |
| Merged branches | The branch is fully contained in the default branch, or one commit on the default branch carries its whole change (a squash merge), and it is not checked out anywhere | A squash merge whose commit was edited, for example to resolve a conflict, is not recognized; the branch shows up as unmerged in the work-in-progress column. The search looks at the last 1000 commits on the default branch since the branch left it |
| Worktrees | The folder is gone, or the branch is merged (or squash-merged) and nothing is uncommitted | Rarely |
| Dependencies with no reference found | The package name, and its command names, appear in no tracked source or config file | Often: a plugin loaded by naming convention, a peer of another package, a tool run by hand |
| Source files nothing imports | No other file imports it and nothing names its path. Entry points, tests, configs and convention folders are left out | A file loaded at run time by a name built in code. The list is withheld when the command cannot resolve the project's imports |
| Documents nothing links to | No other tracked file mentions the file name | Often: a document reached from outside the repository, or loaded by a glob |

The command works at the level of files; it does not find an unused function inside a file that is used. For that, and for the question "can I remove this particular thing?", see the [removal procedure](removal.md).

## 2. Confirm each candidate

- **Merged branch**: nothing to confirm beyond the list. If its upstream is gone, the remote branch was already deleted.
- **Worktree**: for "folder is gone", only the record remains. For "merged and clean", look once for ignored files worth keeping, such as a local `.env`.
- **Source file**: run `--remove <path>` on it for the full list of references, and check the ways a file is used without being named, as the removal procedure lists.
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
| Merged branch | `git branch -d <name>`. `-d` refuses a branch that is not merged, so do not use `-D` here. The one exception is a branch listed as squash-merged, which `-d` always refuses: use `git branch -D <name>` for it |
| Worktree, folder gone | `git worktree prune` |
| Worktree, merged and clean | `git worktree remove <path>`, then the branch as above, `-D` when it is listed as squash-merged |
| Dependency, source file | Remove it on a branch (a dependency with the package manager), run install and the verify command, and open a pull request |
| Document | Delete or move it on a branch, in a pull request. Fix any link the change breaks |

Branches and worktrees are local and are removed directly. Dependencies and documents change the repository, so they go through a pull request.

Unmerged branches, stashes and uncommitted changes are not cleanup. They belong to the [work-in-progress procedure](work-in-progress.md), and are backed up before they go.

## 5. Record

When something is kept on purpose, such as a dependency the command cannot see being used or a branch that stays, write it in the repository's `AGENTS.md` so the next check does not raise it again.
