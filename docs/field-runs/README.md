# Field runs

A field run is a record of running the kit on real repositories: what was run, on what, what came out, and what it led to.

**These are records of past versions, not instructions.** An agent doing a task does not need them, and `docs/START.md` does not link here. What a run taught is written into the procedures and fixed by tests; the run itself is kept as evidence of where that came from.

They are not reproducible. The repositories change, so the same command gives other numbers later. What can be run again and give the same result is the test suite, which builds its own repositories.

## Runs

| Date | Kit | On | Led to |
| --- | --- | --- | --- |
| [2026-12-06](2026-12-06-five-public-repositories.md) | 0.2.0 | Five public repositories | Six kinds of wrong finding fixed |
| [2026-12-13](2026-12-13-design-viewer-performance.md) | 0.2.0 (unreleased) | Three canvases (two public, one private counts-only) | Design canvas viewer `0.1.2` pan/load optimizations |

## When to add one

Rarely: when the kit is run on a new set of repositories around a release, or on a kind of project it has not seen. A single wrong finding is an Issue and a test, not a field run. See "Report a wrong finding" in [`CONTRIBUTING.md`](../../CONTRIBUTING.md).

## What a record holds

One file per run, named `<date>-<what>.md`, in this order.

1. A first line that says which kit version it describes and that it is not an instruction.
2. **Kit**: version and commit.
3. **Targets**: public repositories only, each with the commit it was at.
4. **Command**: as it was run.
5. **Result**: counts per column.
6. **What was right** and **what was wrong**, by kind.
7. **What was not checked.**
8. **What changed afterward**: the pull request, and the counts on a second run.

Counts and kinds only. A record does not list a repository's unfinished work, branch names or file paths: that belongs to the repository, and is out of date the next day.
