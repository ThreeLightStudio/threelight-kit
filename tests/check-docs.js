#!/usr/bin/env node
/**
 * Tests for the docs column of `kit check`: builds throwaway repositories with real git in temp
 * directories and asserts on the report. No network, no dependency on the
 * user's global git configuration.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const KIT = path.resolve(__dirname, '..', 'kit');

let passed = 0;
let failed = 0;
const failures = [];
const tempDirs = [];

function check(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    failures.push({ name, message: e.message });
    console.log(`  ✗ ${name}\n      ${e.message.split('\n')[0]}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function assertIncludes(haystack, needle, label) {
  if (!haystack.includes(needle)) {
    throw new Error(
      `${label}\n      expected to include: ${JSON.stringify(needle)}\n      actual: ${haystack.slice(0, 1500)}`,
    );
  }
}

function assertNotIncludes(haystack, needle, label) {
  if (haystack.includes(needle)) {
    throw new Error(
      `${label}\n      expected NOT to include: ${JSON.stringify(needle)}\n      actual: ${haystack.slice(0, 1500)}`,
    );
  }
}

function assertEq(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(
      `${label}\n      expected: ${JSON.stringify(expected)}\n      actual:   ${JSON.stringify(actual)}`,
    );
  }
}

// --- helpers ----------------------------------------------------------------

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

function git(cwd, ...args) {
  return gitEnv(cwd, {}, ...args);
}

function gitEnv(cwd, env, ...args) {
  return execFileSync(
    'git',
    ['-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args],
    { cwd, env: { ...GIT_ENV, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

function runKit(args, { cwd } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [KIT, ...args], {
      cwd,
      env: GIT_ENV,
      encoding: 'utf8',
    });
    return { status: 0, stdout, stderr: '' };
  } catch (e) {
    return {
      status: e.status === undefined ? -1 : e.status,
      stdout: String(e.stdout || ''),
      stderr: String(e.stderr || ''),
    };
  }
}

function tempDir(label) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `kit-check-${label}-`)));
  tempDirs.push(dir);
  return dir;
}

function write(dir, file, content = 'x\n') {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

/** Creates a repository with one commit containing the given files. */
function makeRepo(dir, files = { 'README.md': 'hello\n' }, message = 'feat: initial') {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
  return dir;
}

function report(dir, extra = []) {
  const r = runKit(['check', dir, ...extra]);
  assertEq(r.status, 0, `exit status\n      stderr: ${r.stderr}`);
  return r.stdout;
}

function reportJson(dir, extra = []) {
  return JSON.parse(report(dir, ['--json', ...extra]));
}

/** Commits everything with an explicit author and committer date. */
function commitAt(dir, message, date) {
  git(dir, 'add', '-A');
  gitEnv(
    dir,
    { GIT_AUTHOR_DATE: `${date}T12:00:00`, GIT_COMMITTER_DATE: `${date}T12:00:00` },
    'commit',
    '-q',
    '-m',
    message,
  );
}

function repoWith(label, files, date = '2026-01-01') {
  const dir = path.join(tempDir(label), 'repo');
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  commitAt(dir, 'feat: initial', date);
  return dir;
}

function docsOf(dir) {
  return reportJson(dir, ['--only', 'docs']).repositories[0].docs;
}

const pkgJson = (extra = {}) =>
  JSON.stringify(
    { name: 'demo', version: '1.0.0', scripts: { build: 'x', verify: 'y' }, ...extra },
    null,
    2,
  );

console.log('\nA. Links');

check('links: relative, root-relative, directory, fragment and query are resolved', () => {
  const dir = repoWith('links', {
    'README.md':
      [
        '[a](docs/a.md) [b](/docs/a.md#top) [c](docs) [d](docs/a.md?x=1) [e](docs/missing.md)',
        '![img](images/none.png "title") [f](docs/a%20b.md)',
      ].join('\n') + '\n',
    'docs/a.md': '[up](../README.md) [sib](b.md) [gone](nope.md)\n',
    'docs/b.md': 'x\n',
    'docs/a b.md': 'x\n',
  });
  const links = docsOf(dir)
    .brokenLinks.map((l) => `${l.doc}:${l.line}:${l.target}`)
    .sort();
  assertEq(
    links.join(','),
    'README.md:1:docs/missing.md,README.md:2:images/none.png,docs/a.md:1:nope.md',
    'broken links',
  );
});

check('links: URLs, anchors, placeholders and fenced or inline code are ignored', () => {
  const dir = repoWith('links-skip', {
    'README.md':
      [
        '[u](https://example.com/x) [m](mailto:a@b.c) [p](//cdn.example.com/x) [h](#section) [t](docs/{name}.md)',
        '`[x](inline-missing.md)`',
        '```md',
        '[y](fenced-missing.md)',
        '```',
      ].join('\n') + '\n',
  });
  assertEq(docsOf(dir).brokenLinks.length, 0, 'nothing broken');
});

console.log('\nB. Paths');

check('paths: missing path flagged only when the first segment exists at the root', () => {
  const dir = repoWith('paths', {
    'README.md':
      [
        'See `src/missing.ts`, `src/real.ts`, `./src/gone.ts`, `./src/real.ts`, `src/nowhere/`, `src/`.',
        'Other: `vendor/lib/x.js`, `src/*.ts`, `src/a:12`, `https://x.io/src/a`, `~/src/a`, `/src/route`.',
        '```',
        'src/fenced-missing.ts',
        '```',
      ].join('\n') + '\n',
    'docs/guide.md': 'Local `images/pic.png` and `src/real.ts` and `images/none.png`.\n',
    'docs/images/pic.png': 'x\n',
    'src/real.ts': 'x\n',
  });
  const paths = docsOf(dir).missingPaths.map((p) => `${p.doc}:${p.line}:${p.path}`);
  assertEq(
    paths.join(','),
    'README.md:1:src/missing.ts,README.md:1:src/gone.ts,README.md:1:src/nowhere/',
    'flagged',
  );
});

console.log('\nC. Commands');

check('commands: unknown script flagged, known and built-in ones are not', () => {
  const dir = repoWith('commands', {
    'package.json': pkgJson(),
    'README.md':
      [
        'Run `pnpm build`, `pnpm lint:fix`, `pnpm run verify`, `npm run nothing`, `pnpm install`, `yarn test`.',
        '`pnpm --filter web build` and `pnpm -r run verify` and `pnpm --filter web lint:web` and `pnpm run <script>` and `pnpm run $X`.',
        '```bash',
        '$ pnpm deploy-it',
        'pnpm build # pnpm ignored-comment',
        '```',
        '```ts',
        'pnpm in-typescript',
        '```',
      ].join('\n') + '\n',
  });
  const commands = docsOf(dir).missingCommands.map((c) => `${c.line}:${c.command}|${c.script}`);
  assertEq(
    commands.join(','),
    '1:pnpm lint:fix|lint:fix,1:npm run nothing|nothing,2:pnpm --filter web lint:web|lint:web,4:pnpm deploy-it|deploy-it',
    'commands',
  );
});

check('commands: a script defined only in a workspace package counts', () => {
  const dir = repoWith('commands-ws', {
    'package.json': pkgJson(),
    'packages/web/package.json': JSON.stringify({ name: 'web', scripts: { 'dev:web': 'x' } }),
    'README.md': 'Use `pnpm dev:web` or `pnpm dev:other`.\n',
  });
  assertEq(
    docsOf(dir)
      .missingCommands.map((c) => c.script)
      .join(','),
    'dev:other',
    'only the unknown one',
  );
});

check('commands: a repository with no package.json is skipped', () => {
  const dir = repoWith('commands-none', { 'README.md': 'Run `pnpm build`.\n' });
  assertEq(docsOf(dir).missingCommands.length, 0, 'skipped');
});

console.log('\nD. Environment variables');

check('env vars: documented and read, doc only, code only', () => {
  const dir = repoWith('env', {
    'README.md':
      [
        'Set `API_URL` and `API_TOKEN`; also `NODE_ENV` and `LC_ALL` and `GITHUB_TOKEN`.',
        '```',
        'API_TOKEN=abc',
        'ANOTHER_GHOST=1',
        '```',
      ].join('\n') + '\n',
    'src/config.js':
      [
        'const a = process.env.API_URL;',
        "const b = process.env['API_SECRET'];",
        'const c = import.meta.env.VITE_FLAG;',
        "const d = Deno.env.get('DENO_THING');",
        'const e = Bun.env.BUN_THING;',
        'const f = process.env.NODE_ENV + process.env.CI + process.env.DEV + process.env.FROM_ENV_EXAMPLE;',
        'process.env.DOCUMENTED_IN_README_ONLY_AS_SPAN;',
      ].join('\n') + '\n',
    'src/config.test.js': 'process.env.ONLY_IN_TEST_FILE;\n',
    'tests/helper.js': 'process.env.ONLY_IN_TESTS_DIR;\n',
    '.env.example': 'FROM_ENV_EXAMPLE=1\n',
    'CHANGELOG.md': 'Mentions `GHOST_IN_CHANGELOG`.\n',
  });
  const docs = docsOf(dir);
  assertEq(
    docs.unknownEnvVars.map((e) => `${e.doc}:${e.line}:${e.name}`).join(','),
    'README.md:3:API_TOKEN,README.md:4:ANOTHER_GHOST',
    'doc only',
  );
  assertEq(
    docs.undocumentedEnvVars
      .map((e) => `${e.name}@${e.file}`)
      .sort()
      .join(','),
    'API_SECRET@src/config.js,BUN_THING@src/config.js,DENO_THING@src/config.js,DOCUMENTED_IN_README_ONLY_AS_SPAN@src/config.js,VITE_FLAG@src/config.js',
    'code only',
  );
});

check('env vars: a doc-only name is reported once at its first line', () => {
  const dir = repoWith('env-once', {
    'README.md': 'x\n`GHOST_VAR=1` and `$GHOST_VAR`\n`export GHOST_VAR=2`\n',
  });
  const list = docsOf(dir).unknownEnvVars;
  assertEq(list.length, 1, 'once');
  assertEq(list[0].line, 2, 'first line');
});

check('env vars: an upper-case word that is not used as a variable is not flagged', () => {
  const dir = repoWith('env-words', {
    'README.md': 'Status is `IN_PROGRESS` or `QA_PASS`. Set `YOUR_API_KEY=...` first.\n',
  });
  assertEq(docsOf(dir).unknownEnvVars.length, 0, 'none');
});

check('point-in-time and template documents are counted, not read', () => {
  const dir = repoWith('records', {
    'src/a.js': 'x\n',
    'README.md': 'See `src/gone.js`.\n',
    'docs/plan-2026-10-01.md': 'See `src/gone.js`.\n',
    'docs/issues/ISSUE-1.md': 'See `src/gone.js`.\n',
    '90_ARCHIVE/old.md': 'See `src/gone.js`.\n',
    'templates/app/README.md': 'See `src/gone.js`.\n',
  });
  const docs = docsOf(dir);
  assertEq(docs.missingPaths.map((p) => p.doc).join(','), 'README.md', 'only the living document');
  assertEq(docs.skippedRecords, 3, 'three records counted; the template is skipped silently');
  assertIncludes(
    report(dir, ['--only', 'docs']),
    '3 point-in-time documents were not read',
    'report says so',
  );
});

check('links: absolute paths inside the repository, routes and line suffixes', () => {
  const dir = repoWith('abs', { 'src/a.js': 'x\n', 'README.md': 'placeholder\n' });
  fs.writeFileSync(
    path.join(dir, 'README.md'),
    [
      `[ok](${dir.split(path.sep).join('/')}/src/a.js:12)`,
      `[gone](${dir.split(path.sep).join('/')}/src/gone.js:3)`,
      '[route](/projects/thing)',
      '[rooted](/src/missing.js)',
    ].join('\n') + '\n',
  );
  const targets = docsOf(dir)
    .brokenLinks.map((l) => l.target)
    .join(',');
  assertEq(targets, '/src/gone.js,/src/missing.js', 'route skipped, absolute path mapped');
});

console.log('\nE. Versions');

check('versions: Node, package manager and dependencies are compared', () => {
  const dir = repoWith('versions', {
    '.node-version': 'v24.21.0\n',
    'package.json': pkgJson({
      packageManager: 'pnpm@10.33.2+sha512.abc',
      dependencies: {
        react: '^18.2.0',
        ajv: '8.0.0',
        next: 'workspace:*',
        zod: '^3.0.0 || ^4.0.0',
      },
    }),
    'README.md':
      [
        'Needs Node 24.14.1 and pnpm 10.33.2 and react@18.3.0.',
        'Node.js v24.21.0 and pnpm@10.0.0 and React 18.2.0 and ajv 8.0.1 and next 9.9.9 and zod 3.1.1.',
        'Upgrade from Node 24.14.1 to 24.21.0 and Node 20.0.0 → 24.21.0 and `bump react 1.0.0`.',
        '```',
        'node@22.1.1',
        '```',
      ].join('\n') + '\n',
  });
  const list = docsOf(dir).versionMismatches.map(
    (v) => `${v.line}:${v.name}:${v.documented}>${v.actual}:${v.source}`,
  );
  assertEq(
    list.join(','),
    '1:Node:24.14.1>24.21.0:.node-version,1:react:18.3.0>18.2.0:package.json,2:pnpm:10.0.0>10.33.2:packageManager,2:ajv:8.0.1>8.0.0:package.json,5:Node:22.1.1>24.21.0:.node-version',
    'mismatches',
  );
});

check('versions: a major-only .node-version agrees with any matching full version', () => {
  const dir = repoWith('versions-major', {
    '.node-version': '24\n',
    'README.md': 'Node 24.14.1 or Node 22.1.0.\n',
  });
  assertEq(
    docsOf(dir)
      .versionMismatches.map((v) => v.documented)
      .join(','),
    '22.1.0',
    'only the other major',
  );
});

console.log('\nF. Stale documents');

check('stale documents: counted, newest reported, ordered', () => {
  const dir = repoWith(
    'stale',
    {
      'README.md': 'Uses `src/a.ts`, [b](src/b.ts), `src/c.ts` and [d](docs/other.md).\n',
      'docs/old.md': 'Uses `src/a.ts`.\n',
      'docs/fresh.md': 'Uses `src/c.ts`.\n',
      'src/a.ts': 'x\n',
      'src/b.ts': 'x\n',
      'src/c.ts': 'x\n',
      'docs/other.md': 'x\n',
    },
    '2026-01-01',
  );
  write(dir, 'src/a.ts', 'y\n');
  write(dir, 'src/b.ts', 'y\n');
  commitAt(dir, 'fix: change a and b', '2026-03-10');
  write(dir, 'src/a.ts', 'z\n');
  commitAt(dir, 'fix: change a again', '2026-04-20');
  write(dir, 'docs/fresh.md', 'Uses `src/c.ts` again.\n');
  commitAt(dir, 'docs: refresh', '2026-05-01');
  write(dir, 'docs/other.md', 'changed\n');
  commitAt(dir, 'docs: other', '2026-06-01');
  const stale = docsOf(dir).staleDocuments;
  assertEq(
    stale.map((s) => s.doc).join(','),
    'README.md,docs/old.md',
    'ordered, fresh and a doc-only change excluded',
  );
  assertEq(stale[0].changedPaths, 2, 'two referenced files changed');
  assertEq(stale[0].docDate, '2026-01-01', 'doc date');
  assertEq(`${stale[0].newest.path} ${stale[0].newest.date}`, 'src/a.ts 2026-04-20', 'newest');
  assertEq(stale[1].changedPaths, 1, 'one for old.md');
  const md = report(dir, ['--only', 'docs']);
  assertIncludes(
    md,
    '- `README.md` (2026-01-01): 2 referenced files changed later, newest `src/a.ts` on 2026-04-20',
    'markdown line',
  );
  assertIncludes(md, 'changed later', 'section');
});

check('stale documents: a repository with no commits has none', () => {
  const dir = path.join(tempDir('stale-empty'), 'repo');
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  write(dir, 'README.md', '`src/a.ts`\n');
  const r = reportJson(dir, ['--only', 'docs']).repositories[0];
  assertEq(r.docs.staleDocuments.length, 0, 'empty');
});

console.log('\nG. Exclusions');

check(
  'exclusions: changelog, license, decisions, archive and dot-directories are not scanned',
  () => {
    const broken = '[x](nowhere.md)\n';
    const dir = repoWith('exclude', {
      'README.md': 'ok\n',
      'CHANGELOG.md': broken,
      'docs/CHANGELOG-old.md': broken,
      'LICENSE.md': broken,
      'decisions/0001.md': broken,
      'docs/decisions/0002.md': broken,
      'archive/a.md': broken,
      'docs/archived/b.md': broken,
      'node_modules/p/README.md': broken,
      '.claude/notes.md': broken,
      'docs/.hidden/c.md': broken,
      '.github/pull_request_template.md': broken,
      'docs/guide.mdx': broken,
    });
    const docs = [...new Set(docsOf(dir).brokenLinks.map((l) => l.doc))].sort();
    assertEq(
      docs.join(','),
      '.github/pull_request_template.md,docs/guide.mdx',
      'only scanned documents',
    );
  },
);

console.log('\nH. Selection, summary and JSON');

check('--only docs: section, summary column and JSON shape', () => {
  const ws = tempDir('select');
  repoWith('select-a', { 'README.md': '[x](nope.md)\n' });
  fs.renameSync(path.join(tempDirs[tempDirs.length - 1], 'repo'), path.join(ws, 'broken'));
  const clean = path.join(ws, 'clean');
  fs.mkdirSync(clean);
  git(clean, 'init', '-q');
  write(clean, 'README.md', 'ok\n');
  commitAt(clean, 'init', '2026-01-01');
  const md = report(ws, ['--only', 'docs']);
  assertIncludes(md, '### Documents against code (1 to look at)', 'heading');
  assertIncludes(md, '**Links that lead nowhere**', 'label');
  assertIncludes(md, '- `README.md:1` → `nope.md`', 'line');
  assertNotIncludes(md, '### Rules', 'no rules');
  assertNotIncludes(md, '### Uncommitted', 'no work');
  const summary = report(ws, ['--only', 'docs', '--summary']);
  assertIncludes(summary, '| Repository | Docs to look at |', 'header');
  assertIncludes(summary, '| broken | 1 |', 'row');
  assertIncludes(summary, 'Clean: clean', 'clean list');
  const json = JSON.parse(runKit(['check', ws, '--json', '--only', 'docs']).stdout);
  assertEq(json.columns.join(','), 'docs', 'columns');
  const docs = json.repositories.find((r) => r.name === 'broken').docs;
  assertEq(
    Object.keys(docs).join(','),
    'brokenLinks,missingPaths,missingCommands,unknownEnvVars,undocumentedEnvVars,versionMismatches,staleDocuments,notes,skippedRecords',
    'keys',
  );
  assertEq(docs.brokenLinks[0].target, 'nope.md', 'entry');
  assertEq(json.repositories.find((r) => r.name === 'broken').findings, true, 'findings');
  assertEq(json.repositories.find((r) => r.name === 'clean').findings, false, 'clean has none');
  assert(!('rules' in json.repositories[0]), 'no rules key');
});

check('lists are capped at 30 in markdown and complete in JSON', () => {
  const lines = [];
  for (let i = 0; i < 33; i++) lines.push(`[x](missing-${i}.md)`);
  const dir = repoWith('cap', { 'README.md': lines.join('\n') + '\n' });
  assertEq(docsOf(dir).brokenLinks.length, 33, 'JSON keeps all');
  assertIncludes(report(dir, ['--only', 'docs']), '… and 3 more', 'cap line');
});

check('the docs column leaves the repository byte-identical', () => {
  const dir = repoWith('ro', {
    'README.md': '[x](nope.md) `src/a.ts` `pnpm nope`\n',
    'src/a.ts': 'x\n',
    'package.json': pkgJson(),
  });
  const tree = (d) => {
    const out = [];
    const walk = (p) => {
      for (const e of fs.readdirSync(p, { withFileTypes: true })) {
        const full = path.join(p, e.name);
        if (e.isDirectory()) walk(full);
        else
          out.push(
            `${path.relative(d, full)}:${fs.statSync(full).mtimeMs}:${fs.statSync(full).size}`,
          );
      }
    };
    walk(d);
    return out.sort().join('\n');
  };
  const before = tree(dir);
  report(dir, ['--only', 'docs']);
  assertEq(tree(dir), before, 'unchanged');
});

for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });

console.log(`\nDocs tests: ${passed} passed, ${failed} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f.name}\n      ${f.message}`);
  process.exit(1);
}
