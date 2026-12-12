# Procedure: versions

Use this when choosing versions for a new project, when asked whether a project's versions are sound, and when raising a runtime or a dependency.

The kit does not decide versions. It keeps [verified records](../records/README.md): combinations that passed. This procedure uses them, and says how to find out when there is no record.

## 1. Choosing versions for a new project

1. Read [`records/README.md`](../records/README.md) and the record file for the stack.
2. Run `node <clone>/kit records --stack <id> --for <kind> --remote` for the candidates in choosing order, with known defects. Without the network, leave out `--remote`: only the kit's own defect list is used, and say so.
3. Pick a record as that document describes, and tell the user which record and level the versions come from, and any known defect.
4. No record for the stack: say so, use the versions the stack's own generator installs, and after setup passes, offer to report the combination.

When there is no record, the user has not seen the records and may not know what the kit is. "There is no record" alone reads as if something were wrong. Say three things, in the user's language:

- **Where you looked**: the verified records of the threelight-kit skill.
- **What you found**: the combination this project uses is not among them yet. That says nothing against the project.
- **What happens next**: the generator's versions are used, and if verification passes, the combination can be reported so the next project finds it.

For example: "I looked through the verified records of the threelight-kit skill and did not find the combination this project uses. I will go with the versions the generator installs. If everything passes, we can report it so it is there next time."

The same holds for an existing project when the check report has no closest record.

Do not answer a version from memory.

## 2. Checking an existing project

From a local clone of this repository:

```sh
node <clone>/kit check <directory> --only versions
```

The command only reads. It reports:

| Finding | Meaning |
| --- | --- |
| Closest verified record | How the project differs from the nearest combination that passed. A difference is not a fault: the record may simply be older. Each difference is marked `behind`, `ahead` or `differs`. When nothing matches, the table is left out, because the record describes a different project |
| Known defects | Defects of the versions the closest record names, from the kit's own list and, with `--remote`, the advisory databases. They are about the record; the project has them only where its version is the same |
| Superseded by | When the closest record was replaced: the chain of successors, each reason, and how the project differs from the last one. Raising toward it is the usual next step |
| No successor yet | The closest record has a known defect and nothing verified replaces it. Raise the affected packages as section 3 describes, and report the combination that passes |
| Installed packages that do not accept this Node | A package's `engines` excludes the pinned Node version |
| Peer dependencies that do not fit | A direct dependency needs a peer that is missing or at a version it does not accept |

Engines and peers are read from the installed packages, so run it after an install. Without one, the command says what it could not check. Advisory databases are asked only with `--remote`; without it the report says they were not checked.

## 3. Raising a version

Raising a version is cheap to try and costly to get wrong, so find the conflicts before changing anything.

### 3.1 Look before changing

```sh
node <clone>/kit check <directory> --only versions --target <name>@<version>
```

`<name>` is a package, or `node` for the runtime. `--target` can be repeated. For each target the command reports:

| Finding | Meaning |
| --- | --- |
| Major change | The major version changes, so breaking changes are expected |
| Blocked by | Installed packages whose `engines` or `peerDependencies` reject the target. These must be raised first, or together |
| Used in | How many source files import the package, with examples. This is how far a breaking change can reach |
| Change notes | Where the package publishes its release notes |

With `--remote` the command also asks the registry what the target version itself requires, and compares that with what is installed. It needs the network.

### 3.2 Read the change notes

For a major change, or when anything is blocked, read the release notes between the current and the target version. Read the notes themselves, not a summary. Match each breaking change against the files in "Used in": most breaking changes do not touch a given project, and the ones that do are the work.

### 3.3 Report before changing

Give the user, per target: what blocks it and what must move with it, which breaking changes reach this project and where, and what cannot be known before trying. Then one recommendation: raise it now, raise the blockers first, or wait.

### 3.4 Apply on a branch

1. Create a branch. Raise one thing at a time, together with what it requires.
2. Install, then run the verify command.
3. Run the program, when the change could affect behavior that tests do not cover.
4. Open a pull request. In "How it was checked", say what the verification covers. A pass means as much as the project's tests do; a project with few tests has learned little from a pass.

A script cannot decide whether behavior changed. If verification passes and the change notes list a behavior change in code this project uses, say so in the pull request.

### 3.5 If it fails

Keep the branch. Report the error and what it points to. Do not work around a failure by loosening the check, pinning a transitive package without saying so, or skipping a test.

## 4. Record it

A combination that passed is worth keeping.

- In the project: the pull request already records it.
- For others: offer to report it as a verified combination. `node <clone>/kit record <directory> --passed <conditions>` prints a draft with versions and environment only. When it was raised away from a record's known defect or failure, add `--replaces <record id> --reason <fact>` to propose that it replaces that record. Follow "For agents" in [`CONTRIBUTING.md`](../../CONTRIBUTING.md): ask first, show the full text, post only what the user approved.
