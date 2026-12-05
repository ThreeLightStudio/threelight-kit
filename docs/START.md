# Start here

The entry document of the ThreeLight Kit skill. Read it in full, then read only the documents the task needs.

The kit exists to lower the cost of deciding. It holds **records**, which you use as written, and **procedures**, which tell you how to find out when there is no record.

## 1. Check the installed skill

The current skill version is **1**.

If the skill file that sent you here states a lower version, or none, tell the user. With their approval, replace the installed file with the text at:

`https://raw.githubusercontent.com/ThreeLightStudio/threelight-kit/main/skill/threelight-kit/SKILL.md`

| Agent | Installed at |
| --- | --- |
| Claude Code | `~/.claude/skills/threelight-kit/SKILL.md` |
| Codex | `~/.agents/skills/threelight-kit/SKILL.md` |

Continue with the task whether or not the file was updated.

## 2. Rules for every task

1. **Use a record as written.** If a document here settles something, apply it. Do not weigh alternatives and do not ask the user to choose again.
2. **The repository's own exceptions win.** Read its `AGENTS.md` first. When the user decides to differ from a record, write that there.
3. **Find first, change after approval.** Show the plan or the report and wait for approval before changing or deleting anything.
4. **Never remove what cannot be restored.** Uncommitted changes, stashes and unmerged branches are backed up, and approved, before they go.
5. **Do not invent a document.** If one of these documents cannot be read, say so. Use a local clone of this repository if there is one. Otherwise stop.
6. **Read the text itself.** Fetch these fixed addresses with a tool that returns the text unchanged. Do not use a search result or a summary in its place.
7. **Leave the intent when you stop.** See "Stopping with work unfinished" in the defaults.

## 3. Whose defaults apply

[`defaults.md`](defaults.md) holds ThreeLight's own choices. Use it when the repository belongs to ThreeLight, or when the user says to use it.

For anyone else, use the defaults document their `AGENTS.md` names. If it names none, ask once which conventions to follow and record the answer in `AGENTS.md`.

Everything else in the kit applies to everyone.

## 4. Tasks

### Set up a repository

1. Read the defaults, and the repository's `AGENTS.md` if it exists.
2. Ask only what is not recorded: what is being built, one package or a workspace, public or private.
3. If the structure is undecided, propose it first: the parts, what is deployed separately, one package or a workspace. Get approval.
4. Show the plan: files to add, repository settings to change, and each version with where it came from.
5. Apply after approval.
6. Run the verify command. Report what ran, and what did not.

How to apply it today:

- Configuration files come from this repository's [`modules/`](../modules), applied with the CLI from a local clone. Run `kit init <module> --dry-run` first: `init` replaces files that already exist.
- For a TypeScript project the CLI can also create a runnable starter with `kit create <preset> <directory>`. See the [README](../README.md).
- For any other stack, create the project with the stack's official generator, then apply the defaults by hand.

### Check a repository

The check report has five columns. Two can be done today.

- **Work in progress** (uncommitted changes, stashes, worktrees, unmerged branches): follow [`procedures/work-in-progress.md`](procedures/work-in-progress.md).
- **Rules**: compare the repository with the defaults by hand. List what differs and what is missing. Change nothing; in an existing repository a difference is reported, not fixed.
- **Cleanup, documents against code, versions**: there is no procedure for these yet. If asked, say so, and work under the rules in section 2.

When the user returns to old work or asks what was left unfinished, that is the work-in-progress column on its own.

### Answer a convention question

Read the defaults and answer from them.

If they do not cover the question, say it is not settled and give one recommendation. When the user decides, record it in the repository's `AGENTS.md`.

## 5. Documents

Base address: `https://raw.githubusercontent.com/ThreeLightStudio/threelight-kit/main/`

| Document | Path | State |
| --- | --- | --- |
| Defaults | `docs/defaults.md` | Available |
| Procedure: work in progress | `docs/procedures/work-in-progress.md` | Available |
| Procedures for the other check columns | `docs/procedures/` | Planned |
| Verified version records | `docs/records/` | Planned |
| How to contribute a record | `CONTRIBUTING.md` | Planned |
| Design background | `docs/redesign.md` | Available; not needed for a task |

Do not read a planned document; it does not exist.
