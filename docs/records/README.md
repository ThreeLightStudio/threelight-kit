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

| Level | Meaning |
| --- | --- |
| `reported` | Someone reports who set it up, when and with what, and that it passed. It works for them |
| `reproduced` | The maintainer set up the same combination again, separately from the report, and it passed |
| `recommended` | The maintainer judges it better in the stated situation |

## Choosing

1. Prefer `recommended` when its stated situation matches the project. Otherwise prefer `reproduced`, then `reported`.
2. Between records of the same level, prefer one whose `usedFor` matches what is being built, then the newer one, then the one with more successes.
3. Tell the user which record the versions come from and its level. A `reported` record is a lead, not a guarantee.
4. A record says a combination passed on its date. Newer versions may exist; raising one follows the [versions procedure](../procedures/versions.md).

`node <clone>/kit check <directory> --only versions` compares a project with these records.
