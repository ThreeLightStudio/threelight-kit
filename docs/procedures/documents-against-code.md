# Procedure: documents against code

Use this when someone asks whether the documents still match the code, before a release or before making a repository public, or as part of a full check.

A document that is wrong costs more than no document: a reader, human or agent, acts on it. When a document and the code disagree, **the code is what the project does now**. The document is fixed or flagged. Change the code to match a document only when the user says the document states the intent.

## 1. Collect

From a local clone of this repository:

```sh
node <clone>/kit check <directory> --only docs
```

The command only reads. It lists seven kinds of finding.

| Finding | How it is found | How it can be wrong |
| --- | --- | --- |
| Links that lead nowhere | A relative link whose target does not exist | Rarely |
| Paths that do not exist | A path in inline code whose first folder exists but the rest does not | A path that is created at build time, or an example |
| Commands with no matching script | `pnpm <name>` and similar, where no `package.json` has that script | A command meant for another project |
| Environment variables found in no code | A name in a document that appears in no source or config file | A variable read by a tool or the platform, not by this code |
| Environment variables read in code but documented nowhere | Read through `process.env` or similar, and absent from every document and example env file | An internal or test-only variable |
| Versions that differ | A version of Node, the package manager or a dependency in a document, against the pinned one | A sentence about history that the command did not recognize |
| Documents older than the files they point to | The document's last commit is earlier than the last commit of files it references | Often: the file changed in a way the document does not describe |

Some documents are left out on purpose.

- **Point-in-time records** describe the state on the day they were written: changelogs, decision records, archives, and files in an issue, log, draft, snapshot, research, plan or report folder, or with a date in the name, and files named as a to-do list, roadmap, backlog or plan. The report says how many were not read.
- **Template and example documents**, under a `templates`, `examples` or `fixtures` folder, describe another project.

An upper-case name counts as an environment variable only where a document uses it as one: assigned, exported, expanded with `$`, or read from the environment. A name the document sets and then expands itself, or sets from a command's output without `export`, is the document's own shell variable and is not reported.

Missing paths are filtered and grouped before they are listed.

- A path that is missing at the repository root is also looked for under each workspace package, so `tests/a.test.ts` written next to `packages/core/src/a.ts` is found.
- A missing path is not listed when its sentence tells the reader to create it ("add a `docs/CNAME` file"). The report says how many were left out for this reason. This can hide a real mistake, so when that number is not small, read those sentences.
- The same missing target is listed once, with the number of mentions and documents.

Without a local clone, check links and commands by hand in the documents a newcomer reads first: the README, `AGENTS.md`, and setup guides.

## 2. Fix what is mechanical

The first six kinds are facts: something named does not exist, or a number differs. For each, find which side is right.

- The thing was renamed or moved: update the document.
- The thing was removed: remove the sentence, or the section if nothing is left of it.
- The document is right and the code lost something by mistake: say so, and do not fix the document.
- The finding is wrong, as in the third column above: leave it, and if it will come up every time, record it as an exception.

## 3. Read what the command cannot judge

The command cannot tell whether a description of behavior is true. The last kind of finding says where to look first: documents that point to files which changed after the document did.

For each such document, starting with the one with the most changed files:

1. Read the document.
2. For each statement about behavior, such as what a command does, what a setting defaults to, what happens on an error, or what order things run in, read the code it describes and compare.
3. Use `git log <document's date>.. -- <file>` on the files it points to, to see what changed since the document was written.

Limit this to the documents the request is about, or to the ones a newcomer reads first. Say which documents were read and which were not.

Do not report a document as correct because the command found nothing in it. That only means the names in it exist.

## 4. Report

One table: document and line, what it says, what the code does, suggestion. Lead with statements that would make a reader do the wrong thing. List the documents that were not read.

## 5. Outcomes

Each finding gets one outcome, chosen by the user. Change nothing before that.

| Outcome | What to do |
| --- | --- |
| Fix the document | Edit it on a branch, in a pull request |
| Mark as historical | The document describes a past state worth keeping: say so at its top, or move it under an archive folder |
| Remove | The document has nothing true left: delete it, as in the [cleanup procedure](cleanup.md) |
| Fix the code | Only when the user confirms the document states the intent. This is a code change with its own pull request |
| Keep | A finding that is wrong and will recur: record it in the repository's `AGENTS.md` |

A change to behavior and the document that describes it belong in the same pull request. That is how this column stays short.
