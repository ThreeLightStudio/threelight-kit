# quality

Formatter, linter and verification scripts for a single-package Node/TypeScript project: Oxfmt, Oxlint, and a `verify` script that chains them with the type check and tests.

## Files

- `files/.oxfmtrc.json`: Oxfmt settings (formatting options and ignore patterns).
- `files/.oxlintrc.json`: Oxlint settings. All categories are off; a short list of rules is set to `error`. Plugins are `eslint` and `typescript`.
- `package.json.snippet`: `packageManager`, `engines.node`, the `format`, `format:check`, `lint`, `lint:fix`, `typecheck`, `test` and `verify` scripts, and the `devDependencies` for Oxfmt, Oxlint, TypeScript and Vitest.

## package.json changes

The snippet adds the scripts and devDependencies listed above. `verify` runs `format:check`, `lint`, `typecheck` and `test` in order.

The pinned versions (`packageManager`, `engines.node`, and the tool versions) are the ones in the [verified records](../../docs/records/README.md) ([GitHub](https://github.com/ThreeLightStudio/threelight-kit/blob/main/docs/records/README.md)) when the module was last updated. If a record differs, the record wins. Set `engines.node` and `.node-version` to the project's own runtime.

## Needs

- `typecheck` runs `tsc --noEmit`, so it needs a `tsconfig.json`. `kit init quality` applies the typescript module first for that reason; by hand, apply it first or keep the project's own `tsconfig.json`.
- `test` runs Vitest. With no test files it still passes (`--passWithNoTests`).

## Apply by hand

From the project root:

1. Copy the config files. If a file already exists, diff and merge instead of overwriting.
   ```sh
   cp <kit>/modules/quality/files/.oxfmtrc.json .
   cp <kit>/modules/quality/files/.oxlintrc.json .
   ```
2. Merge `package.json.snippet` into the project's `package.json`. Keep existing scripts unless they conflict, and merge `devDependencies`.
3. Set `engines.node` to the project's runtime, and add a matching `.node-version`.
4. Install and run the checks.
   ```sh
   pnpm install
   pnpm run verify
   ```

## Adjust for the project

- React project: add `"react"` to `plugins` in `.oxlintrc.json`, and add the rules `"react/jsx-key": "error"` and `"react/rules-of-hooks": "error"`.
- Generated folders: add them to `ignorePatterns` in both `.oxfmtrc.json` and `.oxlintrc.json`.
