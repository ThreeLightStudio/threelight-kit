# git module

GitHub Actions verify workflow and universal .gitignore. All values extracted from StateCarry, with project-specific items removed to make a universal version.

## Included Items

- `files/.gitignore` — Universal .gitignore. Moved from quality module without content changes.
- `files/.github/workflows/verify.yml` — GitHub Actions workflow. Runs checkout → Node setup from `.node-version` → pnpm install from `packageManager` → `pnpm install --frozen-lockfile` → `pnpm verify` on every push/PR. The nested path mirrors the project layout so the CLI copies it to the location GitHub Actions requires.

## Manual Application Procedure

From the project root:

1. Copy .gitignore
   ```sh
   cp <kit>/modules/git/files/.gitignore .
   ```
   If an existing file is present, merge it (diff before overwriting).
2. Copy verify workflow
   ```sh
   mkdir -p .github/workflows
   cp <kit>/modules/git/files/.github/workflows/verify.yml .github/workflows/verify.yml
   ```
3. The workflow hard-codes no versions. It needs two things in the project: a `.node-version` file (read by `actions/setup-node` through `node-version-file`) and a `packageManager` field in `package.json` such as `pnpm@<version>` (installed globally with npm). The quality module's snippet provides `packageManager`; `.node-version` is yours to add.

## Dependencies

- `verify.yml` runs `pnpm verify`, so **requires: quality**. Must be applied with the quality module.
- `.gitignore` can be used standalone.

## Intentionally Excluded

- **`.node-version`** — Not shipped, because the Node version belongs to the project. Add it before the first CI run.
- **Issue/PR templates, commit convention, branch operation rules** — None yet. Creating without verified originals would be speculation. Will be written when the first applying project appears, then added to this module.

## StateCarry Original Change History

- `verify.yml`: Changed default runner from `macos-15` to `ubuntu-latest`. Linux is the universal default. The Node and pnpm versions are no longer hard-coded: they come from `.node-version` and `packageManager`. Everything else remains the same (pinned action SHAs, `persist-credentials: false`, `--frozen-lockfile`, `pnpm verify`).
- `.gitignore`: Moved from quality module without content changes. Compared to StateCarry original, `.hutch/`, `.cottontail-tmp/`, `.statecarry/` lines were removed. `.hutch/`, `.cottontail-tmp/` are restored as tool artifacts (hutch, cottontail). `.statecarry/` is product-specific and remains removed; its section's comment changed to "Local caches and transient data". SQLite entries (`*.sqlite*`, `*.db`, `*.db-wal`, `*.db-shm`) retention is a deliberate decision.