# Verified records

Combinations of versions that were set up and passed verification. Use one as the starting point for a new project, or compare an existing project against it. The kit does not decide versions; it records what passed.

## Stacks

| Stack | File | Identified by |
| --- | --- | --- |
| React with Vite | [`react-vite.json`](react-vite.json) | `react`, `vite` |
| Node with TypeScript | [`node-ts.json`](node-ts.json) | `typescript`, `tsx` |
| React with Vite and a Node API, in a workspace | [`web-api.json`](web-api.json) | `react`, `vite`, `tsx` |

Each file is at `https://raw.githubusercontent.com/ThreeLightStudio/threelight-kit/main/docs/records/<file>`.

A stack that is not listed has no record yet. Say so, as [`procedures/versions.md`](../procedures/versions.md) describes; do not invent one. After a successful setup, offer to report it, as [`CONTRIBUTING.md`](../../CONTRIBUTING.md) describes.

## Reading a record

| Field | Meaning |
| --- | --- |
| `level` | `reported`, `reproduced` or `recommended`. See below |
| `date` | When it last passed |
| `usedFor` | Optional. The kind of thing built: web app, CLI, library, browser extension. Absent when the reporter did not say |
| `runtime`, `packages` | Exact versions that were installed |
| `environment` | Where it passed |
| `verification` | Which conditions passed and which were not run. The conditions are defined in `CONTRIBUTING.md` |
| `successes` | Each time it passed: `by` (who), `date` (when), `with` (what set it up). More successes, in more environments, mean more trust |
| `measurements` | Optional timings and sizes, each with the machine. Compare only values from the same machine |
| `recommendation` | Present only at level `recommended`: the situation it is recommended for, and why |
| `status` | Optional. `current` (the same as absent) or `superseded`. See "Defects and replacement" |
| `supersededBy` | Present only when `superseded`: the id of the record that replaces it |
| `reason` | Present only when `superseded`: why, as a fact someone can check |

| Level | Meaning |
| --- | --- |
| `reported` | Someone reports who set it up, when and with what, and that it passed. It works for them |
| `reproduced` | The maintainer set up the same combination again, separately from the report, and it passed |
| `recommended` | The maintainer judges it better in the stated situation |

## Defects and replacement

A record says a combination passed on its date. It stays true, and a record is not deleted or edited because a defect turns up later. Two things are kept apart:

**A defect belongs to a package and a version range, not to a record.** It is looked up when records are read, so one defect marks every record that uses a matching version.

- Advisory databases (the GitHub advisory database, as `npm audit` reads it) are asked for each record's packages when a command runs with `--remote`. Without it nothing is fetched.
- [`defects.json`](defects.json) holds what those lookups do not find for a record's own packages: an advisory on a package that one of them always installs, or a defect no database lists. Each entry has `package`, `range`, `severity` (`low`, `moderate`, `high`, `critical`), `reason`, `evidence` (one or more links) and, when there are any, `advisories` (GHSA ids). Record files are not edited for a defect.

**Replacement belongs to a record.** A record is marked `superseded`, with `supersededBy` and `reason`, only when a successor combination was set up and verified. A defect alone leaves the record `current`, and the commands warn that it has no successor yet.

A `reason` is a fact someone can check: an advisory id, a step that failed and its error, an end-of-support date. "Newer" is not a reason. Only the maintainer sets `superseded`, as with levels; a report can propose it under "Replaces".

## Choosing

`node <clone>/kit records [--stack <id>] [--for <kind>] [--remote]` lists the records of each stack in this order. Use it rather than ordering them by hand.

1. Superseded records are not candidates. They are listed apart, with what replaced them and why.
2. A record with a known critical defect comes after every record without one, whatever the levels.
3. Prefer `recommended` when its stated situation matches the project. Otherwise prefer `reproduced`, then `reported`.
4. Between records of the same level, prefer one whose `usedFor` matches what is being built, then the newer one, then the one with more successes.
5. Tell the user which record the versions come from, its level, and any known defect. A `reported` record is a lead, not a guarantee. When every candidate has a known defect, say so, and raise the affected packages as the [versions procedure](../procedures/versions.md) describes.
6. A record says a combination passed on its date. Newer versions may exist; raising one follows the [versions procedure](../procedures/versions.md).

## Comparing

`node <clone>/kit check <directory> --only versions` compares a project with these records. Every record is a candidate here, superseded ones included, because the closest record is the one the project resembles.

- When the closest record is superseded, the report follows `supersededBy` to the end of the chain, gives each reason, and compares the project with the last record too.
- When the closest record has a known defect and no successor, the report lists the defect and warns.
