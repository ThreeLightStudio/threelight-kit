# ThreeLight Kit

**Settled conventions, read-only checks and verified version records, so that an agent or a person does not decide the same things again in every repository.**

[한국어](README.ko.md) · [Agent skill](#agent-skill) · [CLI](#cli) · [Verified records](docs/records/README.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

The kit holds two kinds of thing.

- **Records** are used as written: [fixed conventions](docs/defaults.md), and [version combinations that passed](docs/records/README.md).
- **Procedures** say how to find out when there is no record: [what was left unfinished](docs/procedures/work-in-progress.md), [what differs from the conventions](docs/procedures/rules.md), [what can be cleaned up](docs/procedures/cleanup.md), [whether something can be removed](docs/procedures/removal.md), [where documents and code disagree](docs/procedures/documents-against-code.md), [what a version change will touch](docs/procedures/versions.md), [how work moves through a design canvas](docs/procedures/design-canvas.md), and [how to set up or audit web SEO and GEO](docs/procedures/web-seo.md).

The kit does not ship application skeletons. A new project is created with its framework's own generator, the kit's configuration modules are applied to it, and the versions come from the records. Earlier versions had a `kit create` command and starters; they pinned versions that aged faster than they could be maintained, and were removed. The direction is described in [`docs/redesign.md`](docs/redesign.md).

## Agent skill

An agent can use the kit without knowing its structure. Copy [`skill/threelight-kit/SKILL.md`](skill/threelight-kit/SKILL.md) to `~/.claude/skills/threelight-kit/` (Claude Code), `~/.agents/skills/threelight-kit/` (Codex) or `~/.gemini/config/skills/threelight-kit/` (Antigravity).

The installed file only points to [`docs/START.md`](docs/START.md), which the agent reads from this repository each time, so the installed copy rarely needs updating. After that, ordinary requests are enough: "set up this repository", "check this repository", "what was I doing here", "can I raise this version", in a repository with a design canvas "redesign this screen", and in a repository with a public website "audit SEO for this site".

## CLI

The CLI runs from a clone. It has no dependencies.

```sh
node /path/to/threelight-kit/kit
```

| Command | What it does |
| --- | --- |
| `kit check [directory]` | A read-only report in five columns. Changes nothing |
| `kit record [directory]` | Prints a draft report of the project's version combination. Sends nothing |
| `kit records` | Lists the verified records in choosing order, with known defects and what replaced them. Changes nothing |
| `kit init <module>` | Applies a configuration module to the current project |
| `kit list` | Lists the configuration modules |
| `kit design check [directory]` | A read-only report of where a design canvas folder breaks its format |

### `kit check`

```sh
kit check [directory] [--only work,rules,cleanup,docs,versions] [--remove <path or package>] [--target <name>@<version>] [--summary] [--json] [--remote]
```

| Column | Reports | Procedure |
| --- | --- | --- |
| `work` | Uncommitted changes grouped by date and folder, stashes and the branch each was made on, linked worktrees, unmerged branches | [work-in-progress](docs/procedures/work-in-progress.md) |
| `rules` | What differs from [the defaults](docs/defaults.md) and what is missing | [rules](docs/procedures/rules.md) |
| `cleanup` | Candidates: merged branches, worktrees to close, dependencies with no reference found, source files nothing imports, documents nothing links to | [cleanup](docs/procedures/cleanup.md) |
| `docs` | Links, paths, commands, environment variables and versions in documents that the repository contradicts; documents older than the files they point to | [documents-against-code](docs/procedures/documents-against-code.md) |
| `versions` | The project against the closest verified record (its known defects, and what replaced it), installed packages that reject the pinned Node, peer dependencies that do not fit | [versions](docs/procedures/versions.md) |

- Given a folder that holds several repositories, it scans all of them and leads with one row per repository. `--summary` prints only those rows.
- `--remove <path or package>` answers "can I remove this?": what imports it, where it is named, which scripts and config files belong to it, what needs it, and what would go with it ([removal procedure](docs/procedures/removal.md)).
- `--target <name>@<version>` reports what blocks raising a package, or `node`, to that version, where the package is imported, and where its change notes are.
- `--remote` adds what needs the network: pull request state, repository settings on GitHub (protection of the default branch, required checks, merge method, auto-merge), what a target version itself requires, and advisories for the versions of the closest record.
- Without `--remote` the command never fetches. It never writes or deletes. Every change follows a procedure and waits for approval.

### `kit record`

```sh
kit record [directory] [--passed install,lint,typecheck,test,build,run] [--for <kind>] [--setup <text>] [--replaces <record id> --reason <text>] [--all] [--url] [--json]
```

Prints a draft in the layout of the "Verified combination" Issue form. It holds versions and environment only: no repository name, no paths, no private packages. See [CONTRIBUTING.md](CONTRIBUTING.md).

- `--url` prints one line instead: the address of a new Issue with the form already filled in. Open it, read it, submit it. The command itself sends nothing.
- `--setup <text>` fills "Set up with", and `--for <kind>` fills "Used for": the kind of thing built, such as web app, CLI or browser extension.
- `--replaces <record id> --reason <text>` fills "Replaces": a proposal that this combination replaces a record, with a reason someone can check. The maintainer decides.
- When the project matches a stack in the records, only the packages those records name are listed, and the rest are named in one line. `--all` lists every package.
- The Node version in the draft is the one that ran the command, because a record holds what ran. When the project asks for another version or a range, or pins none, the notes say so.

### `kit records`

```sh
kit records [--stack <id>] [--for <kind>] [--remote] [--json]
```

Lists each stack's verified records as candidates for a new project, in the order [the records document](docs/records/README.md) gives: superseded records apart, records with a known critical defect after the rest, then level, matching kind, date and successes. Defects come from the kit's own list in [`docs/records/defects.json`](docs/records/defects.json), and with `--remote` also from the advisory databases.

### `kit init` and the configuration modules

```sh
kit list
kit init <module> --dry-run
kit init <module>
```

`init` copies the module's files into the current project, merges its `package.json` snippet, installs, and runs the format and verify scripts when the applied modules provide them. It resolves a module's requirements first. It replaces files that already exist, so run `--dry-run` first in an existing project.

| Module | Provides | Needs |
| --- | --- | --- |
| [quality](modules/quality/) | Oxfmt and Oxlint settings, quality scripts including `verify`, and the tools | typescript, which `init` applies first |
| [typescript](modules/typescript/) | A root `tsconfig` and a Vitest config that resolves aliases from it | Vitest, which quality supplies |
| [git](modules/git/) | An ignore file and a GitHub Actions workflow that runs a frozen install and `verify` | `.node-version`, a `packageManager` field, and quality's `verify` |
| [agents](modules/agents/) | An `AGENTS.md` and a decision-record template | Nothing |
| [design](modules/design/) | A read-only design canvas viewer and an empty canvas, kept in the repository. Copies files only: no install, and the project's scripts are not run. Not offered unasked | Nothing |

Each module's README describes how to apply it by hand. A module carries no application code: entry points and tests belong to the project.

## Setting up a new project

1. Create the project with its framework's own generator.
2. Choose versions from the [verified records](docs/records/README.md) for the stack, if there is one.
3. Apply the configuration modules, and the [defaults](docs/defaults.md) the modules do not cover: license, pull request template, protection of the default branch.
4. Run the verify command.
5. If it passed with a combination that is not in the records, consider [reporting it](CONTRIBUTING.md).

With the skill installed, an agent does this from "set up this repository".

## Tests

```sh
pnpm install
pnpm verify
```

`verify` checks formatting, lints and runs the tests. The tests alone need no install: `node kit` and `npm test` work from a fresh clone, because the CLI has no runtime dependencies and Oxfmt and Oxlint are development tools only.

The suites build throwaway repositories in temporary directories and do not touch real projects. The check tests include one that asserts a scanned repository is byte-identical after a run.

## Documentation language

**All documentation, comments and commit messages in this repository are written in English.** `README.ko.md` is the one translated page.

## Versioning

This project follows [Semantic Versioning](https://semver.org/). While the version is `0.y.z`, breaking changes bump the minor version and are called out in the changelog. The version lives only in `package.json`; the latest `CHANGELOG.md` entry and the latest tag carry the same version. The release procedure is in [`docs/defaults.md`](docs/defaults.md).

[MIT license](LICENSE)
