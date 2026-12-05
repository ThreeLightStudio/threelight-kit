# agents

An `AGENTS.md` with repository check rules for coding agents, and an ADR template.

## Files

- `files/AGENTS.md`: rules for agents. Use the checked-in Oxfmt and Oxlint settings; run `format:check`, `lint` and focused tests while working; run `pnpm verify` before handoff; leave `pnpm-lock.yaml` to pnpm; follow the project's UI principles document if it has one; otherwise follow the ThreeLight Kit defaults.
- `files/decisions/0000-template.md`: template for architecture decision records (Status, Date, Scope, Context, Decision, Benefits, Trade-offs and consequences). ADR numbers use four digits (0001, 0002, ...).

## Needs

Nothing. The rules in `AGENTS.md` refer to the scripts from the quality module (`format:check`, `lint`, `verify`).

## Apply by hand

From the project root:

1. Copy `AGENTS.md`. If one exists, diff and merge instead of overwriting.
   ```sh
   cp <kit>/modules/agents/files/AGENTS.md AGENTS.md
   ```
2. Copy the ADR template.
   ```sh
   mkdir -p docs/decisions
   cp <kit>/modules/agents/files/decisions/0000-template.md docs/decisions/0000-template.md
   ```
3. To record a decision, copy the template and give it the next number.

## Adjust for the project

- Add project-specific rules to `AGENTS.md` below the existing bullets.
