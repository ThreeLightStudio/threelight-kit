# typescript

A root `tsconfig.json` and a Vitest config that resolves the same path aliases, for a single-package Node/TypeScript project.

## Files

- `files/tsconfig.json`: compiler options (strict, `Bundler` module resolution, `noEmit`, `lib` of `ES2023`), the `@/*` path alias for `./src/*`, and `include` for `src`, `tests`, `scripts` and `vitest.config.ts`.
- `files/vitest.config.ts`: builds Vitest's `resolve.alias` from the `paths` in `tsconfig.json`, so tests resolve the same aliases TypeScript checks. A trailing `/*` is stripped from the key and the target, so `@/*` -> `./src/*` becomes `@` -> the absolute `src` directory. Tests are picked up from `src/**/*.test.{ts,tsx}` and `tests/**/*.test.{ts,tsx}`.
- `package.json.snippet`: `typescript` and `@types/node` devDependencies.

## package.json changes

The snippet adds `typescript` and `@types/node` to `devDependencies`. If the quality module is applied, `typescript` is already there, so add only `@types/node`.

## Needs

- Vitest. The quality module supplies it. `vitest.config.ts` is in `include`, so `tsc --noEmit` type-checks it and needs `vitest/config` installed.

## Apply by hand

From the project root:

1. Copy the files. If a file already exists, diff and merge instead of overwriting.
   ```sh
   cp <kit>/modules/typescript/files/tsconfig.json .
   cp <kit>/modules/typescript/files/vitest.config.ts .
   ```
2. Merge `package.json.snippet` into the project's `package.json`.
3. Install and type-check.
   ```sh
   pnpm install
   pnpm run typecheck
   ```

## Adjust for the project

- Browser or React project: add `"DOM"` and `"DOM.Iterable"` to `lib`, and add `"jsx": "react-jsx"`.
- Several packages: add one `paths` entry per package (for example `"@scope/pkg": ["./packages/pkg/src/index.ts"]`) and extend `include` to cover the package folders. Vitest picks up the new aliases from `paths`.
- `allowImportingTsExtensions` is enabled. TypeScript accepts it only together with `"noEmit": true`, and `moduleResolution` of `Bundler` is the intended setting here; both are set in the file. Remove the option if the project does not import files with their `.ts` or `.tsx` extension.
