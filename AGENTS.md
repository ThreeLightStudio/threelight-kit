# Repository rules

- Write all documentation, comments and commit messages in English. `README.ko.md` is the one translated page.
- The CLI has no runtime dependencies. Do not add any. Oxfmt and Oxlint are development tools only, and `node kit` must keep working from a clone without an install.
- `kit check`, `kit record` and `kit records` are read-only: no write, no running the scanned repository's code, and no fetch unless `--remote` is given. Keep the test that asserts a scanned repository is byte-identical after a run.
- This repository is public. Keep names, paths and details of private repositories out of documents, tests and records.
- Use the checked-in Oxfmt and Oxlint settings. Do not add broad disables or skip tests to pass checks.
- Run `pnpm verify` before handoff and report any failure. Treat `pnpm-lock.yaml` as pnpm-owned output.
- Records in `docs/records/` state only what was run, by whom, when and with what. A record starts at the `reported` level.
- The kit's own design canvas is `design/` (moved in on 2026-12-11). It is content, not the module: `design/index.html` is a copy of `modules/design/files/design/index.html`, refreshed with `node kit init design`, and is never edited in place. `design/shared/tokens.css` mirrors the viewer's `:root` tokens and is verified against `modules/design/files/design/index.html` by `tests/design.js`. Run `node kit design check` after changing the canvas.
- Conventions not written here follow [`docs/defaults.md`](docs/defaults.md).
