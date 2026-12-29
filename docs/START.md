# Start here

The entry document of the ThreeLight Kit skill. Read it in full, then read only the documents the task needs.

The kit exists to lower the cost of deciding. It holds **records**, which you use as written, and **procedures**, which tell you how to find out when there is no record.

## 1. Check the installed skill

The current skill version is **3**.

If the skill file that sent you here states a lower version, or none, tell the user. With their approval, replace the installed file with the text at:

`https://raw.githubusercontent.com/ThreeLightStudio/threelight-kit/main/skill/threelight-kit/SKILL.md`

| Agent | Installed at |
| --- | --- |
| Claude Code | `~/.claude/skills/threelight-kit/SKILL.md` |
| Codex | `~/.agents/skills/threelight-kit/SKILL.md` |
| Antigravity | `~/.gemini/config/skills/threelight-kit/SKILL.md` |

Continue with the task whether or not the file was updated.

The local clone that the CLI runs from is not checked this way, and it can be older than this document. When `kit` answers a command named here with its usage text, or says a module does not exist, the clone is out of date, not the command: tell the user, and with their approval update the clone to the latest `main` (`git pull --ff-only` on a clean `main`), then run the command again. Do not work around a missing command by hand.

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
4. Choose versions from the verified records, as [`procedures/versions.md`](procedures/versions.md) describes. Show the plan: files to add, repository settings to change, and each version with the record and level it came from, and any known defect of that record.
5. Apply after approval.
6. Run the verify command. Report what ran, and what did not.
7. If it passed with a combination that is not in the records, or repeats one that is, offer to report it. See "For agents" in [`CONTRIBUTING.md`](../CONTRIBUTING.md).

How to apply it:

- Create the project with the stack's own generator. The kit has no application skeletons.
- Configuration files come from this repository's [`modules/`](../modules) (`quality`, `typescript`, `git`, `agents`), applied with the CLI from a local clone. Run `kit init <module> --dry-run` first: `init` replaces files that already exist. For a stack the modules do not fit, apply the defaults by hand.
- The `design` module (a design canvas kept in the repository) is not part of setting up a repository and is not offered unasked. Follow it where a repository already has the canvas folder; apply it only when the user asks for it. See "Work on a design canvas".
- What the modules do not cover comes from the defaults: license, pull request template, protection of the default branch, runtime pin.

### Check a repository

The check report has five columns, each with a procedure. Read only the ones the request needs; "check it" with nothing more specific means all five.

| Column | Covers | Procedure |
| --- | --- | --- |
| Work in progress | Uncommitted changes, stashes, worktrees, unmerged branches | [`procedures/work-in-progress.md`](procedures/work-in-progress.md) |
| Rules | What differs from the defaults and what is missing | [`procedures/rules.md`](procedures/rules.md) |
| Cleanup | Merged branches, worktrees to close, unused dependencies, source files nothing imports, documents nothing links to | [`procedures/cleanup.md`](procedures/cleanup.md) |
| Documents against code | Links, paths, commands, environment variables and versions that the code contradicts; documents older than the files they point to | [`procedures/documents-against-code.md`](procedures/documents-against-code.md) |
| Versions | The project against verified records; packages that reject the pinned Node; peer dependencies that do not fit; what blocks a version you want to raise | [`procedures/versions.md`](procedures/versions.md) |

One command collects the five columns: `node <clone>/kit check <directory>`, from a local clone of this repository. `--only work,rules,cleanup,docs,versions` selects columns. For a folder that holds several repositories, run it with `--summary` first. The command only reads; every change follows the procedure and waits for approval.

### Remove something

"Can I remove this?", about a file, a folder, a package or a part of the stack, and requests to find unused code: follow [`procedures/removal.md`](procedures/removal.md). Find what uses it first, say what would have to change with it, and remove on a branch only after approval.

### Raise a version

Follow [`procedures/versions.md`](procedures/versions.md): look for what blocks the target before changing anything, read the change notes against where the package is used, apply on a branch, and record what passed.

### Work on a design canvas

When the repository has `design/canvas.json` and the work changes how something looks (a screen, a state, a value, a component, a draft to compare, a confirmed draft to build), or the canvas itself needs tidying: follow [`procedures/design-canvas.md`](procedures/design-canvas.md). The canvas comes first, then the owner's confirmation, then the code. Run `kit design check` after each change.

Where the repository has no canvas, do not bring it up. Start one only when the user asks, as section 10 of that procedure says.

### Set up or audit web SEO and GEO

When the repository ships a public website, landing page or documentation site and the work sets up, changes or audits SEO, GEO (AI search), metadata, share cards, multilingual routes, sitemaps, `robots.txt`, `llms.txt`, structured data, hosting headers or web Core Web Vitals: follow [`procedures/web-seo.md`](procedures/web-seo.md).

Where the repository has no public website, do not bring it up.

### Answer a convention question

Read the defaults and answer from them.

If they do not cover the question, say it is not settled and give one recommendation. When the user decides, record it in the repository's `AGENTS.md`.

## 5. Documents

Base address: `https://raw.githubusercontent.com/ThreeLightStudio/threelight-kit/main/`

| Document | Path | State |
| --- | --- | --- |
| Defaults | `docs/defaults.md` | Available |
| Procedure: work in progress | `docs/procedures/work-in-progress.md` | Available |
| Procedure: rules | `docs/procedures/rules.md` | Available |
| Procedure: cleanup | `docs/procedures/cleanup.md` | Available |
| Procedure: documents against code | `docs/procedures/documents-against-code.md` | Available |
| Procedure: versions | `docs/procedures/versions.md` | Available |
| Procedure: removal | `docs/procedures/removal.md` | Available |
| Procedure: design canvas | `docs/procedures/design-canvas.md` | Available |
| Procedure: web SEO and GEO | `docs/procedures/web-seo.md` | Available |
| Design canvas module: format, viewer, check | `modules/design/README.md` | Available |
| Verified version records | `docs/records/README.md`, then one file per stack | Available |
| How to contribute a record | `CONTRIBUTING.md` | Available |
| Design background | `docs/redesign.md` | Available; not needed for a task |
| Design canvas background | `docs/design-canvas.md` | Available; read for the format's reasons, not needed for a task |
