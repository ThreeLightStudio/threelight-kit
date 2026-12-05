import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import tsconfig from './tsconfig.json' with { type: 'json' };

// Tests resolve the same aliases TypeScript checks.
const stripWildcard = (value: string) => value.replace(/\/\*$/, '');
const alias = Object.fromEntries(
  Object.entries(tsconfig.compilerOptions.paths).map(([name, [path]]) => [
    stripWildcard(name),
    fileURLToPath(new URL(stripWildcard(path), import.meta.url)),
  ]),
);

export default defineConfig({
  resolve: { alias },
  test: { include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'] },
});
