# Repository checks

- Use the checked-in Oxfmt and Oxlint settings. Do not add broad disables or skip tests to pass checks.
- Run `pnpm format:check` and `pnpm lint` while working. Run focus tests for changed behavior.
- Run `pnpm verify` before handoff and report any failure. `verify` must not rewrite source or settings.
- Treat `pnpm-lock.yaml` as pnpm-owned output. Do not format or manually edit it.
- Before changing layout, navigation, hierarchy, interaction or visual emphasis, follow the project's UI principles document if it has one.
- Conventions not written here follow the ThreeLight Kit defaults: https://github.com/ThreeLightStudio/threelight-kit/blob/main/docs/defaults.md
