# Procedure: removal

Use this when someone asks "can I remove this?" about a file, a folder, a package, or a whole part of the stack, or asks to find and remove unused code.

The aim is an answer with evidence: what uses it, what would break, what goes with it. Nothing is removed until the user approves, and a removal is proven only by removing it on a branch and passing verification.

## 1. Look for what uses it

From a local clone of this repository:

```sh
node <clone>/kit check <directory> --only cleanup --remove <path or package>
```

`--remove` can be repeated. The command only reads. Each target gets one of three verdicts.

| Verdict | Meaning |
| --- | --- |
| `referenced` | Something imports it, names its path, runs it, or needs it. The report lists where |
| `no reference found` | Nothing in the tracked files points to it. That is not proof |
| `cannot tell` | It may be loaded without a reference: a test, a tool's config, a file in a folder a framework loads by convention, a file matched by a glob, or a package whose dependencies are not installed |

For a file or folder the report lists who imports it, where its path is named (documents, `package.json` fields, HTML, CI, config), and why it might be loaded without a reference.

For a package it lists where it is declared, who imports it, which scripts run its commands, its config files, other files that name it, the documents that mention it, which installed packages need it, and which other packages would probably go with it.

## 2. Removing a part of the stack

A stack is more than one package. Run the command on its main package first, then on each package in "would probably go with it". Together the reports give the whole footprint:

- the packages to remove,
- the config files to delete,
- the scripts to change,
- the imports to replace, which is the real work,
- the documents and CI steps to update.

If the stack is being replaced, not dropped, say what replaces each of these. Check [the verified records](../records/README.md) for the replacement.

## 3. Finding unused code

```sh
node <clone>/kit check <directory> --only cleanup
```

"Source files nothing imports" lists files that no other file imports and that nothing names by path. Entry points, tests, configs, and files in folders loaded by convention are left out.

- The list is withheld when too many files look unused or too many imports cannot be resolved. That means the command does not understand how this project resolves imports, and its answer would be wrong.
- The command works at the level of files. It does not find an unused function inside a file that is used. For that, use a dedicated tool; the next section covers one.

### Unused exports inside files that are used

`knip` finds exported functions, values and types that nothing imports. What follows was observed with knip 6.51.1 on 2026-12-06; check `knip --help` if the version differs.

Ask before running it, and say both of these:

- It downloads a package from the registry.
- **It runs the project's own configuration files.** A `vitest.config.ts` with a side effect ran when knip analysed the project. `kit check` never does this, so the read-only promise of the check does not cover knip. Do not run it on a repository whose code is not trusted.

Run it from the project root, with dependencies installed:

```sh
pnpm dlx knip --exports --no-exit-code
```

- `--exports` limits the report to unused exports and types. Without it knip also reports unused files and dependencies, which `kit check` already lists.
- `--no-exit-code` is there because knip exits with 1 whenever it finds something.
- `--reporter json` gives the same result as JSON.
- Without `--fix` it changed no file. Do not pass `--fix` or `--allow-remove-files`; removal follows this procedure and waits for approval.

Read the result as candidates:

- First run it without `--exports` and look at "Unused files". If that list holds files that are plainly in use, knip has not found the project's entry points, and its export list is wrong for the same reason. This happened on a CLI whose entry file has no extension: every library file was listed as unused. Give knip the entry points in its configuration, or do not use the result.
- An export that only tests import, or that is part of a package's public interface, is reported or kept depending on what knip takes as an entry. Check each one with a search before proposing to remove it.
- On a project with one entry file, one unused file, one unused dependency, one unused export and one unused type, knip reported all four and `kit check` reported the first two.

Removing one file can leave another with no importer. After a removal, run the command again.

## 4. Confirm what the command cannot see

Before reporting `no reference found` or `cannot tell` as safe, look for the ways a thing is used without being named:

- a path or a name built at run time, such as a dynamic import with a variable, or a plugin loaded by naming convention;
- a file read by another tool: a framework's routing folder, a build step, a deployment config;
- a package used only through another package's configuration;
- something outside the repository: another repository that imports it, a published package's public API, a link from a website.

Say which of these were checked.

## 5. Report

Per target: the verdict, the evidence, what must change with it, and what was not checked. Then one recommendation: remove, remove together with the listed items, or keep.

When the answer is "it is used", say by what, in one line, before the details. That is usually all the user wanted to know.

## 6. Remove, after approval

1. Create a branch.
2. Remove the target together with what goes with it: related packages, config files, scripts, imports. Remove packages with the package manager so the lockfile follows.
3. Install, then run the verify command. Run the program when the removed thing could matter at run time and the tests would not notice.
4. Update the documents the report listed.
5. Open a pull request. In "How it was checked", say what the verification covers. A pass means as much as the project's tests do.

If verification fails, the failure names a use the search missed. Keep the branch, report it, and do not work around it by loosening a check.

Git history keeps what was removed. For something large, or something the user was unsure about, name the last commit that had it in the pull request, so it can be found again.

## 7. Record

When something that looks unused is kept on purpose, write it in the repository's `AGENTS.md`, so the next check does not raise it again.
