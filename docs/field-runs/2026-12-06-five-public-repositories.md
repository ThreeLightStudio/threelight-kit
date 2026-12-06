# Field run, 2026-12-06: five public repositories

A record of kit 0.2.0 on the day it was released. It is not an instruction, and later versions behave differently.

## Kit

| | Version | Commit |
| --- | --- | --- |
| First run | 0.2.0 | `5089ab7` |
| Second run | 0.2.0 plus [#12](https://github.com/ThreeLightStudio/threelight-kit/pull/12) | `faba7f9` |

## Targets

Five public repositories of the maintainer, each in its working clone with whatever was unfinished in it that day.

| Repository | Commit | What it is |
| --- | --- | --- |
| `statecarry` | `011e0a4` | A workspace with several packages and many agent-made branches and worktrees |
| `webside` | `6737e0e` | A small application, in active development |
| `polyharness` | `67c5b92` | An archived project |
| `datepack` | `b7d4df5` | An application |
| `rendium-workspace` | `eb1105c` | A workspace with many documents |

## Command

```sh
node kit check <repository>
```

Once per repository, with no options. Each run took about one second or less. The list of changed files in every repository was the same before and after.

## Result

Number of items in each column, first run then second run.

| Repository | Rules | Cleanup | Documents against code |
| --- | --- | --- | --- |
| `statecarry` | 4 → 3 | 20 → 20 | 32 → 23 |
| `webside` | 3 → 3 | 2 → 2 | 0 → 0 |
| `polyharness` | 2 → 1 | 0 → 0 | 4 → 0 |
| `datepack` | 4 → 3 | 4 → 4 | 3 → 1 |
| `rendium-workspace` | 6 → 4 | 11 → 11 | 38 → 10 |

The work-in-progress column was the same in both runs. The versions column compared four of the five with the closest record; the fifth has no package the records know.

## What was right

- **Work in progress.** Uncommitted changes, stashes, worktrees and unmerged branches matched what `git` showed by hand.
- **Cleanup.** The merged branches and worktrees listed were merged. One dependency reported as unreferenced looked like a mistake and was not: the package that declared it had no test that used it.
- **Rules**, apart from the two kinds below.

## What was wrong

All but the last were in the documents column.

1. **Paths the sentence says to create.** "Create `x/y.md`" was reported as a missing path.
2. **Plan documents read as current.** To-do lists, roadmaps and backlogs name files that do not exist yet.
3. **The same missing target listed many times.** One renamed folder produced a line for every mention.
4. **Paths inside a workspace package.** A path was looked for from the root only.
5. **The document's own shell variables.** A name a script example sets and uses itself was reported as an undocumented environment variable.
6. **Rules: names a person did not choose.** Branches a tool named under its own prefix, and the first commit of a repository, were judged against the naming rules.

Two smaller things were changed with them: a test-environment package named only in a comment or a setting counts as used, and the versions table says which side is ahead and is left out when nothing matches.

## What was not checked

- The items left after the second run, 34 in the documents column, were not read one by one. Some are certainly still wrong.
- `--remote`, on any of the five.
- A private repository, a repository that is not JavaScript or TypeScript, and a repository the maintainer does not own.
- Whether an agent, given the report, interprets it as the procedures say.

## What changed afterward

[#12](https://github.com/ThreeLightStudio/threelight-kit/pull/12) fixed the six kinds, each with a test that builds the case in a throwaway repository. The procedures for rules, documents and versions, and the branch-name rule in the defaults, were updated to say the same.
