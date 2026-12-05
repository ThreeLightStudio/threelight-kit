# Repository rules

- Write all documentation, comments and commit messages in English. `README.ko.md` is the one translated page.
- The CLI has no runtime dependencies. Do not add any. Oxfmt and Oxlint are development tools only, and `node kit` must keep working from a clone without an install.
- `kit check` and `kit record` are read-only: no fetch, no write, no running the scanned repository's code. Keep the test that asserts a scanned repository is byte-identical after a run.
- This repository is public. Keep names, paths and details of private repositories out of documents, tests and records.
- Use the checked-in Oxfmt and Oxlint settings. Do not add broad disables or skip tests to pass checks.
- Run `pnpm verify` before handoff and report any failure. Treat `pnpm-lock.yaml` as pnpm-owned output.
- Records in `docs/records/` state only what was run, by whom, when and with what. A record starts at the `reported` level.
- Conventions not written here follow [`docs/defaults.md`](docs/defaults.md).
