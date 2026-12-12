# Procedure: rules

Use this when someone asks whether a repository follows the conventions, before a repository is made public, or as part of a full check.

The aim is a short list of what differs from the defaults and what is missing. In an existing repository a difference is reported, not fixed.

## 1. Collect

From a local clone of this repository:

```sh
node <clone>/kit check <directory> --only rules
```

- Add `--remote` to also check the repository settings on GitHub: protection of the default branch, the `verify` check it requires, the merge method, "Allow auto-merge" and "delete branch on merge". It needs `gh` and the network.
- The command only reads.

Each rule comes back as one of four states.

| State | Meaning |
| --- | --- |
| `ok` | Matches the default |
| `missing` | The default asks for something that is not there |
| `different` | Something else is in its place |
| `n/a` | Does not apply, for example a package rule in a repository with no `package.json` |

The command checks the defaults in [`defaults.md`](../defaults.md). If the repository follows another owner's defaults, the states are measured against the wrong list; say so and compare by hand instead.

Without a local clone, compare the repository with the defaults document by hand.

## 2. Remove the recorded exceptions

Read the repository's `AGENTS.md`. Anything it records as a deliberate exception is not a finding. Drop it from the list, and mention once that it was skipped because it is recorded.

## 3. Judge what the command cannot

- **Pull request template**: the command only sees that a template exists. Check that it has the three sections.
- **Commit messages and branch names**: old history does not change. Report the count, and treat it as a rule for new work, not a task. The first commit of a repository is not judged. Branches named by a tool under its own prefix (`codex/`, `claude/`, `cursor/`, `copilot/`, `devin/`, `dependabot/`, `renovate/`) are not judged either; the report says how many.
- **`n/a`**: decide whether the rule should apply. A repository with no `package.json` may still need a license and a pull request template.
- **Repository settings on GitHub**: without `--remote` the command says nothing about protection of the default branch, required checks, merge method or auto-merge. Either run with `--remote` or say they were not checked. The command reads classic branch protection only; a default branch protected by a ruleset shows up as `missing`, so check the rulesets by hand before reporting it.

## 4. Report

One table: rule, state, what is there now, what the default is. Lead with `missing`, then `different`. Do not list the rules that are `ok`.

## 5. Outcomes

Each finding gets one outcome, chosen by the user. Change nothing before that.

| Outcome | What to do |
| --- | --- |
| Add | For `missing`: add it from the kit's configuration modules or the defaults |
| Move | For `different`: change to the default. This is a migration, so do it in its own pull request |
| Keep | Record it as an exception in `AGENTS.md`, with one line of why |
| Later | Leave it. It will show up again at the next check |

In a new repository, `missing` items are added as part of setup without asking again. In an existing one, ask.
