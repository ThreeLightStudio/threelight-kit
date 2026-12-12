# Contributing

The most useful contribution to this kit is a **verified combination**: a set of versions that you set up and that passed verification. Others, and their agents, then start from a combination known to work instead of deciding versions again.

You do not need to use TypeScript or any stack the kit already knows. A report for a new stack is how that stack comes into scope.

Two things that are often assumed and are not required:

- **The project does not have to be new.** A combination that an existing project runs on today is as useful as one from a fresh setup, and often more: it is known to hold up in use. Write "by hand, in an existing project" under "Set up with".
- **The project does not have to be public.** A report holds versions and environment, and nothing that identifies the project. If the work belongs to someone else, such as an employer or a client, their rules about disclosure still apply, and they decide.

## Report a verified combination

Open an Issue with the "Verified combination" form. One Issue is one combination.

From a clone of this repository, this prints a draft in the form's layout:

```sh
node <clone>/kit record <your project> --passed install,lint,typecheck,test,build
```

The draft holds versions and environment only. Read it before you post it.

To skip copying the draft into the form field by field, add `--url`. It prints the address of a new Issue with every field filled in:

```sh
node <clone>/kit record <your project> --passed install,lint,typecheck,test,build --setup "pnpm create vite 8.4.1, template react-ts" --url
```

Open the address, read the form, tick the box at the end and submit. The command sends nothing; the Issue exists only once you submit it.

When your project matches a stack that already has a record, the draft lists only the packages that stack's records name and gives the names of the others in one line. Add `--all` if one of those belongs to the combination.

### What goes in

| Section | Content |
| --- | --- |
| Stack | What the project is, in a few words: "React with Vite", "Godot 4 game", "Python CLI with uv" |
| Used for | Optional. The kind of thing built, in a few words: "web app", "CLI", "library", "browser extension". Not what the project is about |
| Set up with | What created the project: a generator and its version, a kit command, or "by hand" |
| Runtime | Language runtime and package manager, with exact versions: the ones that ran, not a range the project asks for |
| Packages | The frameworks and tools that define the setup, with exact installed versions. Not every dependency |
| Environment | Operating system and version, CPU architecture |
| Verification | Which of the conditions below passed, and which were not run |
| Measurements | Optional. See below |
| Replaces | Optional. A record this combination should replace, and a factual reason. See below |
| Notes | Anything a person repeating this needs: a setting that had to change, a step that failed first |

### What stays out

Do not include the project's name, code, file paths, repository address, or the name of any private package. "Used for" names a kind of program, not the product: "browser extension", not what the extension does. A combination is useful without them, and a public Issue is permanent.

### Verification conditions

Report each as `passed`, `failed` or `not run`. A report is accepted with some conditions not run; it says so in the record.

| Condition | Passed means |
| --- | --- |
| install | A clean install from the lockfile finished without errors |
| lint | The formatter check and the linter finished without errors |
| typecheck | The type checker, or the compiler in check mode, finished without errors |
| test | The test suite ran at least one test and all passed |
| build | The production build finished |
| run | The built or development program started and responded: a page loaded, a command printed its output, a window opened |

For a stack without one of these, such as a language with no separate type checker, write `not run` and say why in the notes.

### Measurements (optional)

Measurements let a later reader compare two combinations. They are only comparable on the same machine, so state the machine, and when you compare two combinations, measure both yourself.

| Item | How to measure |
| --- | --- |
| Install time | A clean install from the lockfile, with no `node_modules` and the package manager's store already filled, in seconds |
| Verify time | The verify command on a clean checkout after install, in seconds |
| Build time | The production build, in seconds |
| Installed size | Size of the dependency folder on disk |
| Machine | CPU model, core count, memory, and the operating system |

Take the middle of three runs. Say so if you took one.

### Proposing that it replaces a record

When this combination was set up to move away from a recorded one, because of an advisory, a step that failed, or a version whose support ended, name that record under "Replaces" with the reason. `kit record` fills it in with `--replaces <record id> --reason <text>`.

The reason is a fact someone can check: an advisory id such as `GHSA-5gmw-xhrv-c9v3`, the step that failed and its error, an end-of-support date. "Newer" or "nicer" is not a reason. A report only proposes the replacement; the maintainer decides it, as with levels.

### Reporting a defect

A defect in a recorded version, such as an advisory, is not a new record and does not change the record. Most are found when a command runs with `--remote`. One that the advisory databases do not attach to the record's own packages, such as an advisory on a package that one of them always installs, goes in [`docs/records/defects.json`](docs/records/defects.json) by pull request: the package, the version range, the severity, the reason and a link to the evidence. One entry marks every record that uses a matching version.

### If the combination is already recorded

Look in [`docs/records/`](docs/records/README.md) first. If the same combination is there, comment on its Issue, or open a new Issue that names the record. It is added as another success to that record, not as a new one. The number of successes is what tells the next reader how much to trust it.

## What happens to a report

A record has one of three levels.

| Level | Meaning | Who sets it |
| --- | --- | --- |
| Reported | A report that says who set it up, when, with what, and that verification passed | Anyone, including an agent acting for a user |
| Reproduced | The maintainer set up the same combination again, separately from the report, and it passed | Maintainer |
| Recommended | The maintainer judges this combination better in a stated situation, and says why | Maintainer |

Every record starts as `reported`, including the maintainer's own first run of a combination. Who reported it is the account that opened the Issue; when is the date of the run.

"It works" and "it is recommended" are different claims. A reported combination is a fact about one project. A recommendation is a judgment, and it always names the situation it applies to and the records it rests on. When the reason is speed or size, it rests on measurements taken on one machine.

The maintainer moves an accepted Issue into a record file under `docs/records/` by pull request. This is done by hand for now.

When the Issue proposes a replacement and the new combination is accepted, the maintainer may mark the old record `superseded`, with `supersededBy` naming the new one and the reason. A record is marked superseded only when a successor was verified; a defect alone does not do it. Superseded records stay in the file, so an existing project can still be compared with them and pointed at what replaced them. See "Defects and replacement" in [`docs/records/README.md`](docs/records/README.md).

## For agents

An agent that has just set up a project, or raised a version and passed verification, may offer to report the combination. It must:

1. Ask the user first. Do not open an Issue unasked.
2. Show the complete Issue text, and post only after the user approves that text.
3. Leave out everything listed under "What stays out".
4. Check the existing records, and add a success to a matching record instead of opening a duplicate.

Do not write the report yourself. `kit record` produces it, so the cost is one command:

1. Run `kit record <directory> --passed <conditions> --setup "<what created the project>"` and show the user the output as it is.
2. After approval, either give the user the address from the same command with `--url`, for them to open and submit, or post that exact text with `gh issue create --title "Verified combination: <stack>" --label verified-combination --body-file <file>`.

List under `--passed` only the conditions that ran and passed in this session. Add `--replaces <record id> --reason <fact>` only when the combination was raised away from that record for a reason that can be checked, such as an advisory the record's versions have. Pass `--for` when the kind of thing built is plain from the project. Do not write a reason for choosing the stack; put one in the notes only if the user stated it, in their words.

## Report a wrong finding

`kit check` reads a repository and reports what it found. It is wrong sometimes: it reports something that is fine, or misses something. Each of those is worth an Issue, because the same mistake shows up in everyone's report.

Open an Issue with the "Wrong finding" form. It asks for the kit version, the column, what the report said, what is true, and the smallest case that shows it. Replace real names with made-up ones of the same shape; the project's name and address stay out.

A wrong finding is fixed in this order: a test that builds the case in a throwaway repository and fails, then the change to the check, then the procedure document if what it says changed. A fix without a test is not merged, because nothing would stop the mistake from coming back.

An agent that notices a wrong finding while reading a report may offer to report it, under the same rules as "For agents" above: ask first, show the full text, post only what the user approved.

[`docs/field-runs/`](docs/field-runs/README.md) keeps records of running the kit on real repositories, and what each run led to.

## Other changes

Bug fixes and improvements to the CLI and the documents are welcome by pull request. Run `pnpm install` and `pnpm verify` first. All documentation, comments and commit messages are in English. Conventions are in [`docs/defaults.md`](docs/defaults.md).
