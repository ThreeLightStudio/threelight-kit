# git

A `.gitignore` and a GitHub Actions workflow that runs `pnpm verify` on every pull request and on pushes to `main`.

## Files

- `files/.gitignore`: ignores dependencies and build output, local caches and databases, logs, local configuration and credentials (with `.env.example` kept), editor backups and OS metadata.
- `files/.github/workflows/verify.yml`: checks out the repository, sets up Node from `.node-version`, installs pnpm from the `packageManager` field, runs `pnpm install --frozen-lockfile`, then `pnpm verify`. No versions are hard-coded in the workflow.

## Needs

- A `.node-version` file in the project (read through `node-version-file`). It is not shipped, because the Node version belongs to the project.
- A `packageManager` field in `package.json` such as `pnpm@<version>`. The quality module's snippet provides it.
- A `verify` script in `package.json`. The quality module provides it.

## Apply by hand

From the project root:

1. Copy `.gitignore`. If one exists, diff and merge instead of overwriting.
   ```sh
   cp <kit>/modules/git/files/.gitignore .
   ```
2. Copy the workflow.
   ```sh
   mkdir -p .github/workflows
   cp <kit>/modules/git/files/.github/workflows/verify.yml .github/workflows/verify.yml
   ```
3. Add `.node-version`, and make sure `package.json` has `packageManager` and `verify`.

## Adjust for the project

- If the repository's default branch is not `main`, change `branches: [main]` under `push` in the workflow to its name. GitHub Actions cannot read the default branch there.
- Add `.gitignore` entries for the output of the project's own tools.
