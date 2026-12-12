#!/usr/bin/env node
/**
 * Tests for the versions column of `kit check` and for `kit record`: builds
 * throwaway repositories with real git and FAKE node_modules trees (plain
 * directories holding package.json files) in temp directories. Verified records
 * come from a temp directory passed through KIT_RECORDS_DIR. No network.
 *
 * Not covered: the real `npm view` call behind `--remote` (a fake `npm` script
 * stands in for it), the real advisory lookup (KIT_ADVISORIES_FILE stands in), and the "npm is not installed" branch, because the test
 * machine's PATH cannot be emptied of npm portably.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { normaliseRepository } = require('../lib/check-versions');

const KIT = path.resolve(__dirname, '..', 'kit');
const NO_RECORDS = path.join(os.tmpdir(), 'kit-check-versions-no-records-dir');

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
      `${label}\n      expected to include: ${JSON.stringify(needle)}\n      actual: ${haystack.slice(0, 2500)}`,
    );
  }
}

function assertNotIncludes(haystack, needle, label) {
  if (haystack.includes(needle)) {
    throw new Error(
      `${label}\n      expected NOT to include: ${JSON.stringify(needle)}\n      actual: ${haystack.slice(0, 2500)}`,
    );
  }
}

function assertEq(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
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
  KIT_RECORDS_DIR: NO_RECORDS,
};

function git(cwd, ...args) {
  return execFileSync(
    'git',
    ['-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args],
    { cwd, env: GIT_ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

function runKit(args, { cwd, env } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [KIT, ...args], {
      cwd,
      env: { ...GIT_ENV, ...env },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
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
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `kit-versions-${label}-`)));
  tempDirs.push(dir);
  return dir;
}

function write(dir, file, content = 'x\n') {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  return full;
}

function makeRepo(dir, files = { 'README.md': 'hello\n' }) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'feat: initial');
  return dir;
}

/** Writes a fake installed package: node_modules/<name>/package.json (under `base`). */
function install(dir, name, fields = {}, base = 'node_modules') {
  write(dir, `${base}/${name}/package.json`, { name, version: '1.0.0', ...fields });
}

function repoOf(args, env) {
  const r = runKit(['check', ...args], { env });
  assert(r.status === 0, `exit status ${r.status}\n      stderr: ${r.stderr}`);
  return r.stdout;
}

function versionsOf(dir, extra = [], env) {
  return JSON.parse(repoOf([dir, '--json', '--only', 'versions', ...extra], env)).repositories[0]
    .versions;
}

function markdown(dir, extra = [], env) {
  return repoOf([dir, '--only', 'versions', ...extra], env);
}

function recordsDir(files) {
  const dir = tempDir('records');
  for (const [name, content] of Object.entries(files))
    write(dir, name, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  return dir;
}

function record(id, extra = {}) {
  return {
    id,
    level: 'reproduced',
    date: '2026-12-05',
    runtime: { node: '24.21.0', pnpm: '12.9.1' },
    packages: { react: '19.3.0', vite: '8.3.2' },
    environment: { os: 'macOS 26.7', arch: 'arm64' },
    verification: { install: 'passed' },
    successes: [{ date: '2026-12-05', by: 'maintainer', source: 'kit create react-vite' }],
    measurements: [],
    recommendation: null,
    notes: '',
    ...extra,
  };
}

function stackFile(records, extra = {}) {
  return {
    stack: 'react-vite',
    title: 'React with Vite',
    identifiedBy: ['react', 'vite'],
    records,
    ...extra,
  };
}

/** A repository with a flat node_modules tree. */
function flatRepo(label, { files = {}, packageJson = {} } = {}) {
  const dir = makeRepo(path.join(tempDir(label), 'repo'), {
    '.gitignore': 'node_modules\n',
    '.node-version': 'v24.21.0\n',
    'package.json': {
      name: 'demo-app',
      version: '1.0.0',
      packageManager: 'pnpm@12.9.1+sha512.abcdef',
      engines: { node: '>=22 <26' },
      dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0', '@scope/ui': '^2.0.0' },
      devDependencies: {
        vite: '^8.0.0',
        tiny: '^0.4.0',
        'not-installed': '^3.1.0',
        'local-lib': 'workspace:*',
      },
      ...packageJson,
    },
    ...files,
  });
  install(dir, 'react', { version: '19.3.0' });
  install(dir, 'react-dom', { version: '19.3.0', peerDependencies: { react: '^19.3.0' } });
  install(dir, '@scope/ui', {
    version: '2.1.0',
    engines: { node: '>=20' },
    peerDependencies: { react: '^18 || ^19' },
  });
  install(dir, 'vite', { version: '8.3.2', engines: { node: '^20.19.0 || >=22.12.0' } });
  install(dir, 'tiny', { version: '0.4.2' });
  return dir;
}

console.log('\nG. Versions column');

// --- combination ------------------------------------------------------------

check('combination: node source, package manager, installed versus declared', () => {
  const dir = flatRepo('combo');
  const v = versionsOf(dir);
  assertEq(
    v.combination.runtime,
    {
      node: '24.21.0',
      nodeSource: '.node-version',
      packageManager: 'pnpm',
      packageManagerVersion: '12.9.1',
    },
    'runtime',
  );
  const byName = Object.fromEntries(v.combination.packages.map((p) => [p.name, p]));
  assertEq(
    byName.react,
    { name: 'react', declared: '^19.0.0', installed: '19.3.0', manifest: 'package.json' },
    'installed react',
  );
  assertEq(byName['not-installed'].installed, null, 'not installed');
  assertEq(byName['not-installed'].declared, '^3.1.0', 'declared kept');
  assert(!byName['local-lib'], 'workspace: entries skipped');
  assertEq(v.combination.packages.length, 6, 'every dependency and devDependency once');
  assert(!v.notes.some((n) => n.includes('not installed')), 'tree exists, so no install note');
});

check('combination: node falls back to engines.node, then to nothing', () => {
  const dir = makeRepo(path.join(tempDir('engines'), 'repo'), {
    'package.json': { name: 'a', engines: { node: '>=22' } },
  });
  assertEq(
    versionsOf(dir).combination.runtime,
    { node: '>=22', nodeSource: 'engines', packageManager: null, packageManagerVersion: null },
    'engines',
  );
  const bare = makeRepo(path.join(tempDir('bare'), 'repo'), { 'package.json': { name: 'a' } });
  assertEq(versionsOf(bare).combination.runtime.node, null, 'none');
  const preferred = makeRepo(path.join(tempDir('both'), 'repo'), {
    'package.json': { name: 'a', engines: { node: '>=22' } },
    '.node-version': '22.1.0\n',
  });
  assertEq(
    versionsOf(preferred).combination.runtime.nodeSource,
    '.node-version',
    '.node-version wins',
  );
});

check(
  'combination: other manifests contribute packages and installs resolve from their directory',
  () => {
    const dir = makeRepo(path.join(tempDir('multi'), 'repo'), {
      '.gitignore': 'node_modules\n',
      'package.json': { name: 'root', dependencies: { shared: '^1.0.0' } },
      'packages/web/package.json': {
        name: 'web',
        dependencies: { shared: '^2.0.0', local: '^1.0.0' },
      },
      'node_modules/ignored/package.json': { name: 'ignored', dependencies: { nope: '1' } },
    });
    install(dir, 'shared', { version: '1.4.0' });
    install(dir, 'shared', { version: '2.2.0' }, 'packages/web/node_modules');
    const v = versionsOf(dir);
    const shared = v.combination.packages
      .filter((p) => p.name === 'shared')
      .map((p) => `${p.manifest}=${p.installed}`)
      .sort();
    assertEq(
      shared,
      ['package.json=1.4.0', 'packages/web/package.json=2.2.0'],
      'each manifest sees its own copy',
    );
    assert(
      !v.combination.packages.some((p) => p.name === 'nope'),
      'node_modules manifests ignored',
    );
  },
);

check('no node_modules: declared ranges and one note, no conflicts', () => {
  const dir = makeRepo(path.join(tempDir('noinstall'), 'repo'), {
    'package.json': { name: 'a', dependencies: { react: '^19.0.0' } },
    '.node-version': '24.21.0\n',
  });
  const v = versionsOf(dir);
  assertEq(v.combination.packages[0].installed, null, 'declared only');
  assert(
    v.notes.includes(
      'dependencies are not installed: engines and peers not checked, versions are the declared ranges',
    ),
    'note',
  );
  assertEq([v.engineConflicts, v.peerConflicts], [[], []], 'no conflicts');
});

check('no package.json: one note and no findings', () => {
  const dir = makeRepo(path.join(tempDir('nopkg'), 'repo'));
  const json = JSON.parse(repoOf([dir, '--json', '--only', 'versions']));
  const r = json.repositories[0];
  assertEq(r.versions.notes, ['no package.json: versions not checked'], 'note');
  assertEq(
    [r.versions.records, r.versions.targets, r.versions.combination.packages],
    [[], [], []],
    'empty',
  );
  assertEq(r.findings, false, 'no findings');
  assertIncludes(
    markdown(dir, ['--target', 'react@20.0.0']),
    '- no package.json: versions not checked',
    'rendered note',
  );
});

// --- records ----------------------------------------------------------------

function matchWith(dir, files) {
  return versionsOf(dir, [], { KIT_RECORDS_DIR: recordsDir(files) });
}

check('records: a stack applies only when every identifiedBy name is declared', () => {
  const dir = flatRepo('applies');
  const v = matchWith(dir, {
    'a.json': stackFile([record('a-1')]),
    'b.json': stackFile([record('b-1')], { stack: 'svelte', identifiedBy: ['react', 'svelte'] }),
    'c.json': stackFile([record('c-1')], { stack: 'free', identifiedBy: [] }),
    'd.json': (() => {
      const s = stackFile([record('d-1')], { stack: 'unmarked' });
      delete s.identifiedBy;
      return s;
    })(),
  });
  assertEq(
    v.records.map((r) => r.stack),
    ['react-vite'],
    'only the matching stack',
  );
  assertEq(v.records[0].title, 'React with Vite', 'title');
});

check('records: no applicable stack gives an empty list and a note', () => {
  const dir = flatRepo('nostack');
  const v = matchWith(dir, {
    'svelte.json': stackFile([record('s-1')], { stack: 'svelte', identifiedBy: ['svelte'] }),
  });
  assertEq(v.records, [], 'empty');
  assert(v.notes.includes('no verified record matches this stack'), 'note');
  const absent = versionsOf(dir, [], {
    KIT_RECORDS_DIR: path.join(os.tmpdir(), 'kit-versions-does-not-exist'),
  });
  assertEq(absent.records, [], 'absent directory does not crash');
});

check('records: all items the same means a verified combination and no finding', () => {
  const dir = flatRepo('allsame');
  const files = {
    'a.json': stackFile([
      record('exact', {
        runtime: { node: '24.21.0', pnpm: '12.9.1' },
        packages: { react: '19.3.0', vite: '8.3.2' },
      }),
    ]),
  };
  const env = { KIT_RECORDS_DIR: recordsDir(files) };
  const r = JSON.parse(repoOf([dir, '--json', '--only', 'versions'], env)).repositories[0];
  assertEq(r.versions.records[0].same, 4, 'same');
  assertEq(r.versions.records[0].total, 4, 'total');
  assertEq(r.versions.records[0].differences, [], 'no differences');
  assertEq(r.findings, false, 'no finding');
  const md = repoOf([dir, '--only', 'versions', '--target', 'react@20.0.0'], env);
  assertIncludes(md, 'On a verified combination: `exact` (reproduced).', 'rendered');
});

check('records: differences are different or absent, shown, and not counted as findings', () => {
  const dir = flatRepo('diffs');
  const env = {
    KIT_RECORDS_DIR: recordsDir({
      'a.json': stackFile([
        record('r1', {
          runtime: { node: '22.0.0', pnpm: '12.9.1', npm: '11.0.0' },
          packages: { react: '18.3.1', vite: '8.3.2', svelte: '5.0.0' },
        }),
      ]),
    }),
  };
  const r = JSON.parse(repoOf([dir, '--json', '--only', 'versions'], env)).repositories[0];
  const rec = r.versions.records[0];
  assertEq(
    rec.differences,
    [
      { name: 'node', yours: '24.21.0', recorded: '22.0.0', kind: 'different', compared: 'ahead' },
      { name: 'npm', yours: null, recorded: '11.0.0', kind: 'absent', compared: null },
      { name: 'react', yours: '19.3.0', recorded: '18.3.1', kind: 'different', compared: 'ahead' },
      { name: 'svelte', yours: null, recorded: '5.0.0', kind: 'absent', compared: null },
    ],
    'differences',
  );
  assertEq(
    [rec.same, rec.total],
    [3, 7].map((n, i) => (i === 0 ? 2 : 6)),
    'counts',
  );
  assertEq(r.findings, false, 'a difference from a record is not a finding');
  const md = repoOf([dir, '--only', 'versions'], env);
  assertIncludes(md, '| Item | Yours | Recorded | Compared |', 'table');
  assertIncludes(md, '| node | 24.21.0 | 22.0.0 | ahead |', 'direction in the table');
  assertNotIncludes(md, '| svelte |', 'absent is not a table row');
  assertIncludes(
    md,
    'In the record but not in this project: `npm`, `svelte`',
    'absent listed in one line',
  );
  assertIncludes(md, '### Versions\n', 'section shown without a count');
  assertIncludes(
    md,
    'Closest verified record: `r1` (reproduced, 2026-12-05, 1 success): 2 of 6 the same.',
    'line',
  );
});

check(
  'records: direction is behind, ahead or differs by the lower bound of what is declared',
  () => {
    const dir = makeRepo(path.join(tempDir('direction'), 'repo'), {
      'package.json': {
        name: 'a',
        dependencies: { react: '^19.0.0', vite: '^8.0.0', zed: '>=2 <4', odd: 'latest' },
      },
    });
    const v = matchWith(dir, {
      'a.json': stackFile(
        [
          record('r1', {
            runtime: {},
            packages: { react: '20.0.0', vite: '8.0.0', zed: '1.0.0', odd: '3.0.0' },
          }),
        ],
        { identifiedBy: ['react', 'vite'] },
      ),
    });
    const by = Object.fromEntries(v.records[0].differences.map((d) => [d.name, d.compared]));
    assertEq(by.react, 'behind', 'declared range starts below the record');
    assertEq(by.vite, undefined, 'range satisfied is not a difference');
    assertEq(by.zed, 'ahead', 'lower bound above the record');
    assertEq(by.odd, 'differs', 'unparsable range cannot be ordered');
  },
);

check('records: a record with nothing in common is not tabulated', () => {
  const dir = flatRepo('far');
  const env = {
    KIT_RECORDS_DIR: recordsDir({
      'a.json': stackFile([
        record('far-1', {
          runtime: { node: '18.0.0', pnpm: '8.0.0' },
          packages: { react: '17.0.0', vite: '3.0.0' },
        }),
      ]),
    }),
  };
  const md = repoOf([dir, '--only', 'versions'], env);
  assertIncludes(md, 'Closest verified record: `far-1`', 'closest line');
  assertIncludes(md, '0 of 4 the same.\n\nToo far apart to compare item by item.', 'message');
  assertNotIncludes(md, '| Item |', 'no table');
  const r = JSON.parse(repoOf([dir, '--json', '--only', 'versions'], env)).repositories[0];
  assertEq(r.versions.records[0].differences.length, 4, 'JSON still lists the differences');
  assertEq(r.versions.records[0].differences[0].compared, 'ahead', 'with a direction');
  assertEq(r.findings, false, 'not a finding');
});

check('records: a declared but not installed package is compared through its range', () => {
  const dir = makeRepo(path.join(tempDir('declared'), 'repo'), {
    'package.json': { name: 'a', dependencies: { react: '^19.0.0', vite: '^7.0.0' } },
  });
  const v = matchWith(dir, {
    'a.json': stackFile([
      record('r1', { runtime: {}, packages: { react: '19.3.0', vite: '8.3.2' } }),
    ]),
  });
  assertEq(
    v.records[0].differences,
    [{ name: 'vite', yours: '^7.0.0', recorded: '8.3.2', kind: 'different', compared: 'behind' }],
    'range not satisfied',
  );
  assertEq(v.records[0].same, 1, 'react range satisfied');
});

check('records: the closest record wins, ties go to level, then newest date', () => {
  const dir = flatRepo('closest');
  const pick = (records) => matchWith(dir, { 'a.json': stackFile(records) }).records[0];
  const full = { runtime: { node: '24.21.0' }, packages: { react: '19.3.0' } };
  const half = { runtime: { node: '22.0.0' }, packages: { react: '19.3.0' } };
  // most same items beat level and date
  let chosen = pick([
    record('low-match-recommended', { ...half, level: 'recommended', date: '2027-01-01' }),
    record('full-match-reported', { ...full, level: 'reported', date: '2025-01-01' }),
  ]);
  assertEq(chosen.record.id, 'full-match-reported', 'most same');
  // tie: higher level
  chosen = pick([
    record('t-reported', { ...full, level: 'reported', date: '2027-01-01' }),
    record('t-recommended', { ...full, level: 'recommended', date: '2025-01-01' }),
    record('t-reproduced', { ...full, level: 'reproduced', date: '2026-01-01' }),
  ]);
  assertEq(chosen.record.id, 't-recommended', 'level breaks the tie');
  // tie on level: newest date
  chosen = pick([
    record('d-old', { ...full, date: '2026-01-01' }),
    record('d-new', { ...full, date: '2026-11-01' }),
    record('d-mid', { ...full, date: '2026-06-01' }),
  ]);
  assertEq(chosen.record.id, 'd-new', 'newest wins');
  assertEq(chosen.otherRecords, 2, 'other records counted');
  const rec = pick([
    record('with-advice', {
      ...full,
      recommendation: { when: 'new projects', why: 'it works' },
      successes: [],
    }),
  ]);
  assertEq(
    rec.record.recommendation,
    { when: 'new projects', why: 'it works' },
    'recommendation kept',
  );
  assertEq(rec.record.successes, 0, 'successes counted');
  const md = repoOf([dir, '--only', 'versions', '--target', 'react@20.0.0'], {
    KIT_RECORDS_DIR: recordsDir({
      'a.json': stackFile([
        record('with-advice', {
          ...full,
          recommendation: { when: 'new projects', why: 'it works' },
        }),
      ]),
    }),
  });
  assertIncludes(md, 'Recommended when: new projects. Why: it works', 'recommendation rendered');
});

check('records: a malformed or invalid record file is skipped with a note', () => {
  const dir = flatRepo('badrecords');
  const v = matchWith(dir, {
    'broken.json': '{ not json',
    'nolevel.json': stackFile([{ ...record('x'), level: 'great' }]),
    'nostack.json': { records: [] },
    'good.json': stackFile([record('good-1')]),
  });
  assertEq(
    v.records.map((r) => r.record.id),
    ['good-1'],
    'good file still used',
  );
  for (const file of ['broken.json', 'nolevel.json', 'nostack.json'])
    assert(
      v.notes.some((n) => n.includes(`record file ${file} skipped`)),
      `note for ${file}`,
    );
});

// --- engines ----------------------------------------------------------------

check('engine conflicts: flat tree, nested packages, scoped names and de-duplication', () => {
  const dir = flatRepo('engineflat');
  install(dir, 'future', { version: '3.0.0', engines: { node: '>=26' } });
  install(
    dir,
    'future',
    { version: '3.0.0', engines: { node: '>=26' } },
    'node_modules/vite/node_modules',
  );
  install(dir, '@scope/old', { version: '0.1.0', engines: { node: '<20' } });
  install(
    dir,
    'deep',
    { version: '1.0.0', engines: { node: '>=40' } },
    'node_modules/vite/node_modules/mid/node_modules',
  );
  install(
    dir,
    'toodeep',
    { version: '1.0.0', engines: { node: '>=40' } },
    'node_modules/a/node_modules/b/node_modules/c/node_modules',
  );
  const v = versionsOf(dir);
  const found = v.engineConflicts.map((c) => `${c.name}@${c.version} ${c.range}`).sort();
  assertEq(
    found,
    ['@scope/old@0.1.0 <20', 'deep@1.0.0 >=40', 'future@3.0.0 >=26'],
    'conflicts, once each',
  );
  assertEq(v.engineConflicts[0].node, '24.21.0', 'node recorded');
  const md = markdown(dir);
  assertIncludes(md, '**Installed packages that do not accept this Node**', 'heading');
  assertIncludes(md, '- `future@3.0.0` requires Node `>=26`', 'line');
});

check('engine conflicts: only for an exact Node from .node-version', () => {
  const dir = makeRepo(path.join(tempDir('engineinexact'), 'repo'), {
    '.gitignore': 'node_modules\n',
    'package.json': { name: 'a', engines: { node: '>=22' }, dependencies: { future: '1' } },
  });
  install(dir, 'future', { engines: { node: '>=26' } });
  assertEq(versionsOf(dir).engineConflicts, [], 'engines range is not exact');
  write(dir, '.node-version', '22\n');
  assertEq(versionsOf(dir).engineConflicts, [], 'partial version is not exact');
  write(dir, '.node-version', '22.1.0\n');
  assertEq(versionsOf(dir).engineConflicts.length, 1, 'exact version');
});

function pnpmRepo(label) {
  const dir = makeRepo(path.join(tempDir(label), 'repo'), {
    '.gitignore': 'node_modules\n',
    '.node-version': '24.21.0\n',
    'package.json': {
      name: 'pnpm-app',
      dependencies: {
        'react-dom': '^19.0.0',
        react: '^19.0.0',
        'ui-lib': '^1.0.0',
        '@scope/ui': '^1.0.0',
        'opt-lib': '^1.0.0',
        'bad-lib': '^1.0.0',
      },
    },
  });
  const nm = path.join(dir, 'node_modules');
  const store = (id, name, fields) => {
    install(dir, name, fields, `node_modules/.pnpm/${id}/node_modules`);
    return path.join(nm, '.pnpm', id, 'node_modules');
  };
  const link = (from, target) => {
    fs.mkdirSync(path.dirname(from), { recursive: true });
    fs.symlinkSync(path.relative(path.dirname(from), target), from);
  };
  const pkgDir = (id, name) => path.join(nm, '.pnpm', id, 'node_modules', ...name.split('/'));
  store('react@19.3.0', 'react', { version: '19.3.0' });
  store('helper@2.0.0', 'helper', { version: '2.0.0', engines: { node: '>=30' } });
  store('react-dom@19.3.0_react@19.3.0', 'react-dom', {
    version: '19.3.0',
    peerDependencies: { react: '^19.3.0' },
  });
  link(
    path.join(nm, '.pnpm', 'react-dom@19.3.0_react@19.3.0', 'node_modules', 'react'),
    pkgDir('react@19.3.0', 'react'),
  );
  store('ui-lib@1.0.0', 'ui-lib', { version: '1.0.0', peerDependencies: { helper: '^2.0.0' } });
  link(
    path.join(nm, '.pnpm', 'ui-lib@1.0.0', 'node_modules', 'helper'),
    pkgDir('helper@2.0.0', 'helper'),
  );
  store('@scope+ui@1.0.0', '@scope/ui', {
    version: '1.0.0',
    peerDependencies: { helper: '^1.0.0', 'gone-peer': '^1.0.0' },
  });
  link(
    path.join(nm, '.pnpm', '@scope+ui@1.0.0', 'node_modules', 'helper'),
    pkgDir('helper@2.0.0', 'helper'),
  );
  store('opt-lib@1.0.0', 'opt-lib', {
    version: '1.0.0',
    peerDependencies: { 'optional-peer': '^1.0.0' },
    peerDependenciesMeta: { 'optional-peer': { optional: true } },
  });
  store('bad-lib@1.0.0', 'bad-lib', { version: '1.0.0', peerDependencies: { react: '^18.0.0' } });
  for (const [name, id] of [
    ['react', 'react@19.3.0'],
    ['react-dom', 'react-dom@19.3.0_react@19.3.0'],
    ['ui-lib', 'ui-lib@1.0.0'],
    ['@scope/ui', '@scope+ui@1.0.0'],
    ['opt-lib', 'opt-lib@1.0.0'],
    ['bad-lib', 'bad-lib@1.0.0'],
  ]) {
    link(path.join(nm, ...name.split('/')), pkgDir(id, name));
  }
  return dir;
}

check(
  'pnpm layout: store packages are enumerated once and symlinked siblings are not duplicated',
  () => {
    const dir = pnpmRepo('pnpmengine');
    const v = versionsOf(dir);
    assertEq(
      v.engineConflicts.map((c) => `${c.name}@${c.version}`),
      ['helper@2.0.0'],
      'the transitive package that needs Node 30',
    );
    assert(!v.notes.some((n) => n.includes('stopped after')), 'not capped');
  },
);

check('peer conflicts: missing, mismatch, optional skipped, and siblings in the pnpm store', () => {
  const dir = pnpmRepo('pnpmpeer');
  const v = versionsOf(dir);
  const key = (c) => `${c.name}>${c.peer} ${c.kind} ${c.installedPeer}`;
  assertEq(
    v.peerConflicts.map(key).sort(),
    [
      '@scope/ui>gone-peer missing null',
      '@scope/ui>helper mismatch 2.0.0',
      'bad-lib>react mismatch 19.3.0',
    ],
    'conflicts',
  );
  const mismatch = v.peerConflicts.find((c) => c.name === 'bad-lib');
  assertEq(
    mismatch,
    {
      name: 'bad-lib',
      version: '1.0.0',
      peer: 'react',
      range: '^18.0.0',
      installedPeer: '19.3.0',
      kind: 'mismatch',
      manifest: 'package.json',
    },
    'fields',
  );
  // react-dom's peer resolves next to it in the store; ui-lib's helper exists only there, not at the top
  assert(
    !v.peerConflicts.some(
      (c) => c.name === 'react-dom' || c.name === 'ui-lib' || c.name === 'opt-lib',
    ),
    'satisfied and optional peers are not reported',
  );
  assert(
    !fs.existsSync(path.join(dir, 'node_modules', 'helper')),
    'helper is not hoisted, so only the sibling lookup can find it',
  );
  const md = markdown(dir);
  assertIncludes(md, '**Peer dependencies that do not fit**', 'heading');
  assertIncludes(
    md,
    '- `bad-lib@1.0.0` needs `react` `^18.0.0`; installed `19.3.0`',
    'mismatch line',
  );
  assertIncludes(
    md,
    '- `@scope/ui@1.0.0` needs `gone-peer` `^1.0.0`; not installed',
    'missing line',
  );
});

check(
  'peer conflicts: a flat layout resolves peers next to the dependency and from the manifest directory',
  () => {
    const dir = flatRepo('peerflat');
    install(dir, 'plugin', { peerDependencies: { vite: '^7.0.0', react: '^19' } });
    write(dir, 'package.json', {
      ...JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')),
      dependencies: { react: '^19', plugin: '^1', '@scope/ui': '^2' },
    });
    const v = versionsOf(dir);
    assertEq(
      v.peerConflicts.map((c) => `${c.name}>${c.peer} ${c.kind}`),
      ['plugin>vite mismatch'],
      'react ok, vite not',
    );
  },
);

// --- targets ----------------------------------------------------------------

check('node target: blocked packages include the repository own engines', () => {
  const dir = flatRepo('nodetarget');
  install(dir, 'legacy', { version: '1.2.3', engines: { node: '>=18 <25' } });
  const v = versionsOf(dir, ['--target', 'node@26.0.0']);
  const t = v.targets[0];
  assertEq(
    [t.target, t.kind, t.current, t.majorChange],
    ['node@26.0.0', 'node', '24.21.0', true],
    'header',
  );
  const names = t.blocked
    .map((b) => `${b.name}${b.version ? `@${b.version}` : ''} ${b.range}`)
    .sort();
  assertEq(names, ['(this repository) package.json >=22 <26', 'legacy@1.2.3 >=18 <25'], 'blocked');
  const same = versionsOf(dir, ['--target', 'node@24.30.0']).targets[0];
  assertEq(same.majorChange, false, 'same major');
  assertEq(same.blocked, [], 'nothing blocked');
  const md = markdown(dir, ['--target', 'node@26.0.0']);
  assertIncludes(md, '**Target `node@26.0.0`** (now 24.21.0, major change)', 'heading');
  assertIncludes(md, '- `legacy@1.2.3` requires Node `>=18 <25`', 'bullet');
});

check('package target: current, major change including 0.x, declaredIn', () => {
  const dir = flatRepo('pkgtarget');
  const get = (target) => versionsOf(dir, ['--target', target]).targets[0];
  let t = get('react@20.0.0');
  assertEq(
    [t.kind, t.current, t.majorChange, t.declaredIn],
    ['package', '19.3.0', true, ['package.json']],
    'major',
  );
  assertEq(get('react@19.9.0').majorChange, false, 'same major');
  assertEq(get('tiny@0.5.0').majorChange, true, '0.x minor change');
  assertEq(get('tiny@0.4.9').majorChange, false, '0.x patch change');
  assertEq(get('tiny@1.0.0').majorChange, true, '0.x to 1.x');
  t = get('not-installed@4.0.0');
  assertEq([t.current, t.majorChange], ['^3.1.0', false], 'declared range when not installed');
  t = versionsOf(dir, ['--target=@scope/ui@3.0.0']).targets[0];
  assertEq(
    [t.target, t.current, t.majorChange],
    ['@scope/ui@3.0.0', '2.1.0', true],
    'scoped name and the = form',
  );
  assertEq(
    versionsOf(dir, ['--target', 'react@20.0.0', '--target', 'vite@9.0.0']).targets.map(
      (x) => x.target,
    ),
    ['react@20.0.0', 'vite@9.0.0'],
    'repeatable',
  );
});

check('package target: peerBlocked comes from the whole installed tree', () => {
  const dir = pnpmRepo('peerblocked');
  const t = versionsOf(dir, ['--target', 'react@20.0.0']).targets[0];
  assertEq(
    t.peerBlocked.map((b) => `${b.name}@${b.version} ${b.range}`).sort(),
    ['bad-lib@1.0.0 ^18.0.0', 'react-dom@19.3.0 ^19.3.0'],
    'blocked',
  );
  const md = markdown(dir, ['--target', 'react@20.0.0']);
  assertIncludes(md, '- `react-dom@19.3.0` needs `react` `^19.3.0`', 'rendered');
  const ok = versionsOf(dir, ['--target', 'react@19.4.0']).targets[0];
  assertEq(
    ok.peerBlocked.map((b) => b.name),
    ['bad-lib'],
    'a version inside the range is not blocked',
  );
});

check(
  'package target: usage counts imports, requires, dynamic imports and subpaths, not mere mentions',
  () => {
    const dir = flatRepo('usage', {
      files: {
        'src/a.js': "import React from 'react';\n",
        'src/b.ts': "const r = require('react');\n",
        'src/c.tsx': 'const m = await import("react/jsx-runtime");\n',
        'src/d.js': "export { x } from 'react';\n",
        'src/e.js': "const label = 'react';\n",
        'src/f.js': 'console.log("use react/jsx please");\n',
        'src/g.js': "import dom from 'react-dom';\nimport c from 'react-dom/client';\n",
        'src/h.md': "import x from 'react';\n",
        'src/i.vue': '<script>import { ref } from "react"</script>\n',
      },
    });
    write(dir, 'node_modules/other/index.js', "import x from 'react';\n");
    const t = versionsOf(dir, ['--target', 'react@20.0.0']).targets[0];
    assertEq(t.usage.files, 5, 'a, b, c, d, i');
    assertEq(
      t.usage.examples,
      ['src/a.js', 'src/b.ts', 'src/c.tsx', 'src/d.js', 'src/i.vue'],
      'examples sorted',
    );
    const md = markdown(dir, ['--target', 'react@20.0.0']);
    assertIncludes(md, '- Used in 5 files: src/a.js, src/b.ts', 'rendered');
    const dom = versionsOf(dir, ['--target', 'react-dom@20.0.0']).targets[0];
    assertEq(dom.usage.files, 1, 'react-dom file, subpath import included once');
    const many = flatRepo('usage-many', {
      files: Object.fromEntries(
        Array.from({ length: 14 }, (_, i) => [
          `src/f${String(i).padStart(2, '0')}.js`,
          "import 'react';\n",
        ]),
      ),
    });
    const t2 = versionsOf(many, ['--target', 'react@20.0.0']).targets[0];
    assertEq([t2.usage.files, t2.usage.examples.length], [14, 10], 'examples capped at ten');
  },
);

check('change notes: repository forms are normalised to a releases page', () => {
  const rows = [
    ['git+https://github.com/o/r.git', 'https://github.com/o/r/releases'],
    ['github:o/r', 'https://github.com/o/r/releases'],
    ['git@github.com:o/r.git', 'https://github.com/o/r/releases'],
    ['o/r', 'https://github.com/o/r/releases'],
    ['https://github.com/o/r', 'https://github.com/o/r/releases'],
    ['git://github.com/o/r.git', 'https://github.com/o/r/releases'],
    ['https://github.com/o/r/tree/main/packages/x', 'https://github.com/o/r/releases'],
    [
      { type: 'git', url: 'git+https://github.com/o/r.git', directory: 'packages/x' },
      'https://github.com/o/r/releases',
    ],
    ['https://gitlab.com/o/r.git', 'https://gitlab.com/o/r'],
    ['nonsense', null],
    [undefined, null],
  ];
  for (const [input, expected] of rows)
    assertEq(normaliseRepository(input), expected, JSON.stringify(input));
  const dir = flatRepo('notes');
  install(dir, 'vite', {
    version: '8.3.2',
    repository: { type: 'git', url: 'git+https://github.com/vitejs/vite.git' },
    homepage: 'https://vite.dev',
  });
  const t = versionsOf(dir, ['--target', 'vite@9.0.0']).targets[0];
  assertEq(
    t.changeNotes,
    ['https://github.com/vitejs/vite/releases', 'https://vite.dev'],
    'repository then homepage',
  );
  assertEq(t.targetRequirements, null, 'no network data without --remote');
});

check('package target: an undeclared package has no current version and a note', () => {
  const dir = flatRepo('ghost');
  const v = versionsOf(dir, ['--target', 'ghost@1.0.0']);
  assertEq(
    [v.targets[0].current, v.targets[0].declaredIn, v.targets[0].majorChange],
    [null, [], false],
    'target',
  );
  assert(v.notes.includes('target ghost@1.0.0: ghost is not declared in any package.json'), 'note');
});

check('--target values that do not parse are usage errors', () => {
  const dir = flatRepo('badtarget');
  for (const bad of [
    'react',
    'react@',
    '@1.0.0',
    'react@latest',
    'react@1.2',
    'Bad Name@1.0.0',
    'node@lts',
    '@scope@1.0.0',
  ]) {
    const r = runKit(['check', dir, '--only', 'versions', '--target', bad]);
    assert(r.status !== 0, `expected non-zero for ${bad}`);
    assertIncludes(r.stderr, 'Invalid --target', `usage error for ${bad}`);
  }
  assert(runKit(['check', dir, '--target']).status !== 0, 'missing value');
  assert(runKit(['check', dir, '--target=nope']).status !== 0, 'bad = form');
});

// --- remote -----------------------------------------------------------------

function fakeNpm(script) {
  const bin = tempDir('npmbin');
  const file = write(
    bin,
    'npm',
    `#!/bin/sh\nif [ "$1" = "--version" ]; then echo 10.0.0; exit 0; fi\n${script}\n`,
  );
  fs.chmodSync(file, 0o755);
  return { PATH: `${bin}${path.delimiter}${process.env.PATH}` };
}

check('--remote with npm: target requirements are compared with what is installed', () => {
  const dir = flatRepo('remote');
  const env = fakeNpm(
    'echo \'{"engines":{"node":">=22"},"peerDependencies":{"react":"^20","scheduler":"^1"},"peerDependenciesMeta":{"scheduler":{"optional":true}}}\'',
  );
  const v = versionsOf(
    dir,
    ['--remote', '--target', 'react-dom@20.0.0', '--target', 'node@26.0.0'],
    env,
  );
  const req = v.targets[0].targetRequirements;
  assertEq(req.engines, { node: '>=22' }, 'engines');
  assertEq(req.nodeOk, true, 'node fits');
  assertEq(
    req.peerProblems,
    [{ peer: 'react', range: '^20', installed: '19.3.0', kind: 'mismatch' }],
    'optional peer skipped, react mismatch',
  );
  assertEq(v.targets[1].blocked.length, 1, 'node target unchanged by --remote');
  assertIncludes(
    markdown(dir, ['--remote', '--target', 'react-dom@20.0.0'], env),
    '- Peer `react` `^20`: installed `19.3.0`',
    'rendered',
  );
});

check('--remote with a failing npm becomes a note, not a crash', () => {
  const dir = flatRepo('remotefail');
  const env = fakeNpm('echo "npm error code E404" >&2\nexit 1');
  const v = versionsOf(dir, ['--remote', '--target', 'react-dom@20.0.0'], env);
  assertEq(v.targets[0].targetRequirements, null, 'no data');
  assert(
    v.notes.some((n) => n.startsWith('npm view react-dom@20.0.0: ')),
    `note: ${JSON.stringify(v.notes)}`,
  );
});

// --- summary, columns, json, read-only --------------------------------------

check('summary has a "Versions to look at" column and --only versions selects the column', () => {
  const ws = tempDir('ws');
  const dirty = flatRepo('wsdirty');
  fs.renameSync(dirty, path.join(ws, 'dirty'));
  install(path.join(ws, 'dirty'), 'future', { version: '3.0.0', engines: { node: '>=26' } });
  makeRepo(path.join(ws, 'plain'), { 'package.json': { name: 'plain' } });
  const all = repoOf([ws, '--summary']);
  assertIncludes(
    all,
    '| Repository | Uncommitted | Oldest change | Stashes | Worktrees | Unmerged branches | Ahead of upstream | Rules to look at | Cleanup candidates | Docs to look at | Versions to look at |',
    'all headers',
  );
  const only = repoOf([ws, '--summary', '--only', 'versions']);
  assertIncludes(only, '| Repository | Versions to look at |', 'only header');
  assertIncludes(only, '| dirty | 1 |', 'count of one engine conflict');
  assertIncludes(only, 'Clean: plain', 'clean list');
  const json = JSON.parse(repoOf([ws, '--json']));
  assertEq(json.columns, ['work', 'rules', 'cleanup', 'docs', 'versions'], 'five default columns');
});

check('--only versions JSON keys and Markdown section', () => {
  const dir = flatRepo('keys');
  const r = JSON.parse(repoOf([dir, '--json', '--only', 'versions'])).repositories[0];
  assertEq(
    Object.keys(r.versions).sort(),
    ['combination', 'engineConflicts', 'notes', 'peerConflicts', 'records', 'targets'],
    'keys',
  );
  assertEq(Object.keys(r.versions.combination).sort(), ['packages', 'runtime'], 'combination keys');
  assert(!('rules' in r) && !('docs' in r) && !('cleanup' in r), 'only versions');
  const md = markdown(dir);
  assertNotIncludes(md, '### Versions', 'nothing to look at and no notes: no section');
  const withTarget = markdown(dir, ['--target', 'react@20.0.0']);
  assertIncludes(withTarget, '### Versions', 'a target always renders');
  assertIncludes(withTarget, 'Node 24.21.0 (.node-version), pnpm 12.9.1', 'runtime line');
  assertNotIncludes(withTarget, 'declared', 'the package list is JSON only');
});

check('other --only selections do not change', () => {
  const dir = flatRepo('unchanged');
  const out = repoOf([dir, '--only', 'rules,docs']);
  assertNotIncludes(out, 'Versions', 'no versions output');
  const json = JSON.parse(repoOf([dir, '--json', '--only', 'docs'])).repositories[0];
  assert(!('versions' in json), 'no versions key');
  const bad = runKit(['check', dir, '--only', 'versions,nope']);
  assert(bad.status !== 0, 'unknown still rejected');
  assertIncludes(bad.stderr, 'work,rules,cleanup,docs,versions', 'usage lists versions');
});

function tree(dir) {
  const out = [];
  const walk = (p) => {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const full = path.join(p, e.name);
      if (e.isSymbolicLink()) out.push(`${path.relative(dir, full)}:link:${fs.readlinkSync(full)}`);
      else if (e.isDirectory()) walk(full);
      else
        out.push(
          `${path.relative(dir, full)}:${fs.statSync(full).mtimeMs}:${fs.statSync(full).size}`,
        );
    }
  };
  walk(dir);
  return out.sort().join('\n');
}

check('the versions column and kit record leave the repository byte-identical', () => {
  const dir = pnpmRepo('readonly');
  const before = tree(dir);
  const env = fakeNpm('echo \'{"engines":{"node":">=22"}}\'');
  repoOf(
    [dir, '--only', 'versions', '--target', 'react@20.0.0', '--target', 'node@26.0.0', '--remote'],
    env,
  );
  repoOf([dir, '--json']);
  assertEq(runKit(['record', dir]).status, 0, 'record');
  assertEq(runKit(['record', dir, '--json']).status, 0, 'record --json');
  assertEq(
    tree(dir),
    before,
    'every file including .git and node_modules has the same size, mtime and links',
  );
});

// --- kit record -------------------------------------------------------------

function recordRepo() {
  const parent = tempDir('secret-company-parent');
  const dir = makeRepo(path.join(parent, 'secret-company-app'), {
    '.gitignore': 'node_modules\n',
    '.node-version': '24.21.0\n',
    'package.json': {
      name: '@acme/secret-app',
      version: '1.0.0',
      packageManager: 'pnpm@12.9.1+sha512.abc',
      dependencies: {
        react: '^19.0.0',
        vite: '^8.0.0',
        lonely: '^1.0.0',
        zeta: '^1.0.0',
        '@acme/internal': '^1.0.0',
        'ws-lib': 'workspace:*',
        'file-lib': 'file:../x',
        'git-lib': 'github:acme/git-lib',
        'url-lib': 'https://example.com/url-lib.tgz',
        'short-lib': 'acme/short-lib',
        'alias-lib': 'npm:@acme/real@^1.0.0',
        '@acme/secret-app': '^1.0.0',
      },
    },
    'packages/web/package.json': { name: '@acme/web', dependencies: { react: '^19.0.0' } },
  });
  git(dir, 'remote', 'add', 'origin', 'git@github.com:acme-secret-org/secret-repo.git');
  install(dir, 'react', { version: '19.3.0' });
  install(dir, 'vite', { version: '8.3.2' });
  install(dir, 'zeta', { version: '1.5.0' });
  install(dir, '@acme/internal', { version: '1.0.0', private: true });
  for (const name of ['file-lib', 'git-lib', 'url-lib', 'short-lib', 'alias-lib'])
    install(dir, name, { version: '9.9.9' });
  install(dir, '@acme/secret-app', { version: '1.0.0' });
  return dir;
}

check(
  'kit record: sections, runtime, sorted packages, declared marker and default verification',
  () => {
    const dir = recordRepo();
    const r = runKit(['record', dir]);
    assertEq(r.status, 0, `exit ${r.stderr}`);
    const headings = r.stdout.split('\n').filter((l) => l.startsWith('### '));
    assertEq(
      headings,
      [
        '### Stack',
        '### Used for',
        '### Set up with',
        '### Runtime',
        '### Packages',
        '### Environment',
        '### Verification',
        '### Measurements',
        '### Notes',
      ],
      'headings in order',
    );
    assertIncludes(r.stdout, '### Stack\n\nnot in the records yet\n', 'stack');
    assertIncludes(
      r.stdout,
      `### Runtime\n\n- node: ${process.versions.node}\n- pnpm: 12.9.1\n`,
      'runtime is the Node that ran',
    );
    assertIncludes(
      r.stdout,
      '### Packages\n\n- react: 19.3.0\n- vite: 8.3.2\n- zeta: 1.5.0\n\n(1 declared package is not installed and left out.',
      'packages sorted, uninstalled left out',
    );
    assert(
      new RegExp(`### Environment\\n\\n- os: \\S+ [0-9][^\\n]*\\n- arch: ${process.arch}\\n`).test(
        r.stdout,
      ),
      'environment',
    );
    if (process.platform === 'darwin')
      assertNotIncludes(r.stdout, `macOS ${os.release()}`, 'not the kernel version');
    assertIncludes(
      r.stdout,
      '### Verification\n\n- install: not run\n- lint: not run\n- typecheck: not run\n- test: not run\n- build: not run\n- run: not run\n',
      'verification',
    );
    assertIncludes(
      r.stdout,
      '### Measurements\n\n(optional)\n\n### Notes\n',
      'measurements and notes',
    );
  },
);

check('kit record: nothing identifying leaks into the output', () => {
  const dir = recordRepo();
  const parent = path.dirname(dir);
  for (const args of [[], ['--json'], ['--passed', 'install,test']]) {
    const r = runKit(['record', dir, ...args]);
    assertEq(r.status, 0, `exit ${r.stderr}`);
    for (const secret of [
      dir,
      parent,
      path.basename(dir),
      path.basename(parent),
      os.tmpdir(),
      'acme',
      'secret',
      'internal',
      'ws-lib',
      'file-lib',
      'git-lib',
      'url-lib',
      'short-lib',
      'alias-lib',
      'workspace:',
      'github.com',
      'demo-app',
    ]) {
      assertNotIncludes(r.stdout, secret, `output of record ${args.join(' ')} mentions ${secret}`);
    }
  }
  const fromInside = runKit(['record'], { cwd: dir });
  assertEq(fromInside.status, 0, 'default directory');
  assertNotIncludes(fromInside.stdout, path.basename(dir), 'cwd form leaks nothing');
});

check('kit record --passed marks the listed steps and rejects unknown ones', () => {
  const dir = recordRepo();
  const r = runKit(['record', dir, '--passed', 'install,lint,build']);
  assertIncludes(
    r.stdout,
    '- install: passed\n- lint: passed\n- typecheck: not run\n- test: not run\n- build: passed\n- run: not run\n',
    'passed list',
  );
  assertEq(runKit(['record', dir, '--passed=test']).status, 0, '= form');
  for (const bad of ['install,bogus', '', 'Install']) {
    const failure = runKit(['record', dir, '--passed', bad]);
    assert(failure.status !== 0, `expected non-zero for ${JSON.stringify(bad)}`);
    assertIncludes(failure.stderr, 'Unknown step', 'usage error');
  }
  assert(runKit(['record', dir, '--passed']).status !== 0, 'missing value');
  assert(runKit(['record', dir, '--nope']).status !== 0, 'unknown option');
  assert(runKit(['record', tempDir('notgit')]).status !== 0, 'not a repository');
});

check('kit record --json and the stack name from the records', () => {
  const dir = recordRepo();
  const env = {
    KIT_RECORDS_DIR: recordsDir({
      'a.json': stackFile([record('r1')]),
      'b.json': stackFile([record('b1')], { stack: 'other', identifiedBy: ['react', 'lonely'] }),
      'c.json': stackFile([record('c1')], { stack: 'nope', identifiedBy: ['svelte'] }),
    }),
  };
  const r = runKit(['record', dir, '--json', '--passed', 'install'], { env });
  assertEq(r.status, 0, r.stderr);
  const json = JSON.parse(r.stdout);
  assertEq(
    Object.keys(json),
    [
      'stack',
      'usedFor',
      'setup',
      'runtime',
      'nodeFromRunning',
      'nodeDeclared',
      'packages',
      'environment',
      'replaces',
      'verification',
      'packagesLeftOut',
      'omittedNotInstalled',
    ],
    'keys',
  );
  assertEq(json.stack, ['react-vite', 'other'], 'applicable stacks');
  assertEq(json.runtime, { node: process.versions.node, pnpm: '12.9.1' }, 'runtime');
  assertEq(json.nodeDeclared, '24.21.0', 'what the project asks for is kept apart');
  assertEq(json.packages, { react: '19.3.0', vite: '8.3.2' }, 'only packages a record names');
  assertEq(json.packagesLeftOut, ['zeta'], 'the rest are named');
  assertEq(json.nodeFromRunning, false, 'node came from the pin');
  assertEq(json.verification.install, 'passed', 'verification');
  assertEq(Object.keys(json.environment), ['os', 'arch'], 'environment');
  const md = runKit(['record', dir], { env }).stdout;
  assertIncludes(md, '### Stack\n\nreact-vite, other\n', 'markdown stack line');
});

check('kit record: a matched stack narrows the packages; --all lists every one', () => {
  const dir = recordRepo();
  const env = { KIT_RECORDS_DIR: recordsDir({ 'a.json': stackFile([record('r1')]) }) };
  const narrow = runKit(['record', dir], { env }).stdout;
  assertIncludes(
    narrow,
    '### Packages\n\n- react: 19.3.0\n- vite: 8.3.2\n\n(1 package no record',
    'narrowed',
  );
  assertIncludes(narrow, 'left out: zeta. `--all` lists them.)', 'left-out names');
  const all = runKit(['record', dir, '--all'], { env }).stdout;
  assertIncludes(all, '- vite: 8.3.2\n- zeta: 1.5.0\n', 'all listed');
  assertNotIncludes(all, 'no record of this stack names', 'no left-out line');
});

check(
  'kit record: --setup fills the line, and an unpinned Node is the running one with a note',
  () => {
    const dir = recordRepo();
    const pinned = runKit(['record', dir, '--setup', 'pnpm create vite 8.4.1']).stdout;
    assertIncludes(pinned, '### Set up with\n\npnpm create vite 8.4.1\n', 'setup');
    assertIncludes(
      pinned,
      '### Used for\n\n(optional: the kind of thing built',
      'used for is a hint when not given',
    );
    const kind = runKit(['record', dir, '--for', 'browser extension']).stdout;
    assertIncludes(kind, '### Used for\n\nbrowser extension\n', 'used for');
    assertNotIncludes(pinned, 'Node is not pinned', 'no such note when pinned');
    if (process.versions.node !== '24.21.0')
      assertIncludes(pinned, 'The project asks for Node 24.21.0. The version above', 'pin differs');
    fs.writeFileSync(path.join(dir, '.node-version'), `${process.versions.node}\n`);
    assertNotIncludes(runKit(['record', dir]).stdout, 'The project asks for', 'no note when equal');
    fs.rmSync(path.join(dir, '.node-version'));
    const unpinned = runKit(['record', dir]).stdout;
    assertIncludes(unpinned, `- node: ${process.versions.node}\n`, 'running node');
    assertIncludes(unpinned, '### Notes\n\nNode is not pinned in the project.', 'note');
  },
);

check('a record with usedFor: the report shows it; one that is not text is skipped', () => {
  const dir = recordRepo();
  const good = {
    KIT_RECORDS_DIR: recordsDir({ 'a.json': stackFile([record('r1', { usedFor: 'web app' })]) }),
  };
  const md = runKit(['check', dir, '--only', 'versions'], { env: good }).stdout;
  assertIncludes(md, '1 success, used for web app):', 'shown beside the closest record');
  const v = matchWith(flatRepo('usedfor'), { 'a.json': stackFile([record('r1', { usedFor: 3 })]) });
  assert(
    v.notes.some((n) => n.includes('record file a.json skipped') && n.includes('"usedFor"')),
    'a usedFor that is not text skips the file with a note',
  );
});

check('kit record --url: a filled-in new-Issue address that leaks nothing', () => {
  const dir = recordRepo();
  const r = runKit([
    'record',
    dir,
    '--url',
    '--passed',
    'install,test',
    '--setup',
    'by hand',
    '--for',
    'web app',
  ]);
  assertEq(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assertEq(lines.length, 1, 'one line');
  assert(!lines[0].includes('+'), 'spaces are %20');
  const url = new URL(lines[0]);
  assertEq(
    url.origin + url.pathname,
    'https://github.com/ThreeLightStudio/threelight-kit/issues/new',
    'address',
  );
  const q = url.searchParams;
  assertEq(q.get('template'), 'verified-combination.yml', 'template');
  assertEq(q.get('title'), 'Verified combination: not in the records yet', 'title');
  assertEq(q.get('setup'), 'by hand', 'setup');
  assertEq(q.get('used-for'), 'web app', 'used for');
  assertEq(q.get('runtime'), `- node: ${process.versions.node}\n- pnpm: 12.9.1`, 'runtime');
  assertEq(q.get('packages'), '- react: 19.3.0\n- vite: 8.3.2\n- zeta: 1.5.0', 'packages');
  assertIncludes(q.get('verification'), '- install: passed\n- lint: not run', 'verification');
  assertEq(q.get('measurements'), null, 'empty fields are left out');
  const text = decodeURIComponent(url.search);
  for (const secret of [path.basename(dir), os.tmpdir(), 'acme', 'secret', 'internal', 'ws-lib'])
    assertNotIncludes(text, secret, `link mentions ${secret}`);
  const both = runKit(['record', dir, '--url', '--json']);
  assert(both.status !== 0, '--url with --json is a usage error');
});

// --- defects and replacement ------------------------------------------------

console.log('\nH. Defects and replacement');

const DEFECT = {
  package: 'vite',
  range: '<8.4.0',
  severity: 'critical',
  reason: 'Always installs a dependency covered by the advisory.',
  advisories: ['GHSA-aaaa-bbbb-cccc'],
  evidence: ['https://github.com/advisories/GHSA-aaaa-bbbb-cccc'],
};

function defectsFile(defects = [DEFECT]) {
  return { defects };
}

function listOf(env, extra = []) {
  const r = runKit(['records', '--json', ...extra], { env });
  assert(r.status === 0, `exit status ${r.status}\n      stderr: ${r.stderr}`);
  return JSON.parse(r.stdout);
}

check('defects: one defect flags every record that uses a matching version', () => {
  const env = {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([
        record('old-a', { packages: { react: '19.3.0', vite: '8.3.2' } }),
        record('old-b', { packages: { react: '19.2.0', vite: '8.0.1' } }),
        record('new', { packages: { react: '19.3.0', vite: '8.4.1' } }),
      ]),
      'defects.json': defectsFile(),
    }),
  };
  const stack = listOf(env).stacks[0];
  const byId = Object.fromEntries(stack.candidates.map((r) => [r.id, r]));
  assertEq(byId['old-a'].defects.length, 1, 'old-a flagged');
  assertEq(byId['old-b'].defects.length, 1, 'old-b flagged');
  assertEq(byId.new.defects, [], 'new not flagged');
  assertEq(byId['old-a'].defects[0].source, 'kit', 'source');
  assertEq(byId['old-a'].status, 'current', 'a defect alone leaves the record current');
  assert(byId['old-a'].noSuccessor, 'no successor yet');
});

check('choosing: a critical defect ranks below a clean record, ahead of level', () => {
  const env = {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([
        record('flawed', { level: 'recommended', packages: { vite: '8.3.2' } }),
        record('clean', { level: 'reported', date: '2026-12-01', packages: { vite: '8.4.1' } }),
      ]),
      'defects.json': defectsFile(),
    }),
  };
  assertEq(
    listOf(env).stacks[0].candidates.map((r) => r.id),
    ['clean', 'flawed'],
    'order',
  );
  const moderate = {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([
        record('flawed', { level: 'recommended', packages: { vite: '8.3.2' } }),
        record('clean', { level: 'reported', packages: { vite: '8.4.1' } }),
      ]),
      'defects.json': defectsFile([{ ...DEFECT, severity: 'moderate' }]),
    }),
  };
  assertEq(
    listOf(moderate).stacks[0].candidates.map((r) => r.id),
    ['flawed', 'clean'],
    'a moderate defect does not move a record',
  );
});

check('choosing: superseded records are not candidates and show their chain', () => {
  const env = {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([
        record('a', {
          status: 'superseded',
          supersededBy: 'b',
          reason: 'GHSA-aaaa-bbbb-cccc covers vite 8.3.2',
        }),
        record('b', { status: 'superseded', supersededBy: 'c', reason: 'build fails: E123' }),
        record('c', { packages: { react: '19.3.0', vite: '8.4.1' } }),
      ]),
    }),
  };
  const stack = listOf(env).stacks[0];
  assertEq(
    stack.candidates.map((r) => r.id),
    ['c'],
    'only the current record',
  );
  assertEq(
    stack.superseded.map((r) => [r.id, r.chain]),
    [
      ['a', ['b', 'c']],
      ['b', ['c']],
    ],
    'chains',
  );
  const md = runKit(['records'], { env }).stdout;
  assertIncludes(md, '- `a` → `b` → `c`: GHSA-aaaa-bbbb-cccc covers vite 8.3.2', 'listed apart');
});

check('comparing: a superseded closest record is followed to the end of its chain', () => {
  const dir = flatRepo('superseded');
  const env = {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([
        record('a', {
          status: 'superseded',
          supersededBy: 'b',
          reason: 'GHSA-aaaa-bbbb-cccc covers vite 8.3.2',
        }),
        record('b', {
          status: 'superseded',
          supersededBy: 'c',
          reason: 'build fails: E123',
          packages: { react: '19.1.0', vite: '8.3.9' },
        }),
        record('c', { packages: { react: '19.3.0', vite: '8.4.1' } }),
      ]),
      'defects.json': defectsFile(),
    }),
  };
  const v = versionsOf(dir, [], env);
  const r = v.records[0];
  assertEq(r.record.id, 'a', 'every record is a candidate when comparing');
  assertEq(r.record.status, 'superseded', 'status');
  assertEq(r.successor.chain, ['b', 'c'], 'chain');
  assertEq(
    r.successor.reasons,
    [
      { id: 'a', reason: 'GHSA-aaaa-bbbb-cccc covers vite 8.3.2' },
      { id: 'b', reason: 'build fails: E123' },
    ],
    'reasons',
  );
  assertEq(r.successor.record.id, 'c', 'end of the chain');
  assertEq(
    r.successor.differences.map((d) => [d.name, d.yours, d.recorded, d.compared]),
    [['vite', '8.3.2', '8.4.1', 'behind']],
    'difference against the successor',
  );
  assertEq(r.noSuccessor, false, 'has a successor');
  const md = markdown(dir, [], env);
  assertIncludes(md, '`a` is superseded by `b` → `c`.', 'chain line');
  assertIncludes(md, '- `b`: build fails: E123', 'reason line');
  assertIncludes(md, 'Against `c` (reproduced, 2026-12-05): 3 of 4 the same.', 'comparison');
});

check('comparing: a defect without a successor warns and keeps the record current', () => {
  const dir = flatRepo('defect-warning');
  const env = {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([record('only')]),
      'defects.json': defectsFile(),
    }),
  };
  const r = versionsOf(dir, [], env).records[0];
  assertEq(r.record.status, 'current', 'status');
  assertEq(
    r.record.defects.map((d) => [d.package, d.version, d.severity]),
    [['vite', '8.3.2', 'critical']],
    'defects',
  );
  assert(r.noSuccessor, 'no successor');
  assertEq(r.successor, null, 'successor');
  const md = markdown(dir, [], env);
  assertIncludes(md, 'Known defects in `only`:', 'defects table');
  assertIncludes(md, '| vite | 8.3.2 | critical |', 'defect row');
  assertIncludes(md, 'Warning: `only` has known defects and no verified successor yet.', 'warning');
  assertIncludes(md, 'advisory databases not checked', 'offline note');
});

check('--remote: advisories are added, kit duplicates and runtime names are left out', () => {
  const dir = flatRepo('advisories');
  const advisories = write(tempDir('advisories'), 'bulk.json', {
    vite: [
      {
        url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc',
        title: 'Same advisory as the kit entry',
        severity: 'critical',
        vulnerable_versions: '<8.4.0',
      },
      {
        url: 'https://github.com/advisories/GHSA-dddd-eeee-ffff',
        title: 'Vite: files outside the allow list',
        severity: 'moderate',
        vulnerable_versions: '>=8.0.0 <=8.3.2',
      },
      {
        url: 'https://github.com/advisories/GHSA-gggg-hhhh-jjjj',
        title: 'Only old vite',
        severity: 'high',
        vulnerable_versions: '<7.0.0',
      },
    ],
    node: [
      {
        url: 'https://github.com/advisories/GHSA-mmmm-pppp-qqqq',
        title: 'The npm package called node',
        severity: 'high',
        vulnerable_versions: '*',
      },
    ],
  });
  const env = {
    KIT_ADVISORIES_FILE: advisories,
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([record('only')]),
      'defects.json': defectsFile(),
    }),
  };
  const v = versionsOf(dir, ['--remote'], env);
  assertEq(
    v.records[0].record.defects.map((d) => [d.advisories[0], d.source]),
    [
      ['GHSA-aaaa-bbbb-cccc', 'kit'],
      ['GHSA-dddd-eeee-ffff', 'advisory database'],
    ],
    'merged defects',
  );
  assertEq(v.records[0].defectsChecked, true, 'checked');
  assert(!v.notes.some((n) => n.includes('advisory databases not checked')), 'no offline note');
  const offline = versionsOf(dir, [], env);
  assertEq(offline.records[0].record.defects.length, 1, 'without --remote only the kit list');
  assertEq(offline.records[0].defectsChecked, false, 'not checked');
  const broken = write(tempDir('advisories-broken'), 'bulk.json', 'not json');
  const failedLookup = versionsOf(dir, ['--remote'], { ...env, KIT_ADVISORIES_FILE: broken });
  assert(
    failedLookup.notes.some((n) => n.startsWith('advisory lookup failed')),
    'a failed lookup is a note',
  );
  assertEq(failedLookup.records[0].record.defects.length, 1, 'kit list still used');
});

check('invalid status, a missing successor, a loop and a bad defect list become notes', () => {
  const dir = flatRepo('invalid-status');
  const noReason = versionsOf(dir, [], {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([record('a', { status: 'superseded', supersededBy: 'b' })]),
    }),
  });
  assertEq(noReason.records, [], 'file skipped');
  assert(
    noReason.notes.some((n) => n.includes('gives a checkable "reason"')),
    'note names the missing reason',
  );
  const stray = versionsOf(dir, [], {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([record('a', { supersededBy: 'b' })]),
    }),
  });
  assert(
    stray.notes.some((n) => n.includes('"supersededBy" is set but "status" is not superseded')),
    'supersededBy without status',
  );
  const missing = versionsOf(dir, [], {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([
        record('a', { status: 'superseded', supersededBy: 'gone', reason: 'x' }),
      ]),
    }),
  });
  assertEq(missing.records[0].record.status, 'current', 'treated as current');
  assert(
    missing.notes.some((n) => n.includes('successor "gone" not found')),
    'missing successor noted',
  );
  const loop = versionsOf(dir, [], {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([
        record('a', { status: 'superseded', supersededBy: 'b', reason: 'x' }),
        record('b', {
          status: 'superseded',
          supersededBy: 'a',
          reason: 'y',
          packages: { react: '1.0.0', vite: '1.0.0' },
        }),
      ]),
    }),
  });
  assert(
    loop.notes.some((n) => n.includes('successors loop')),
    'loop noted',
  );
  const badDefects = versionsOf(dir, [], {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([record('a')]),
      'defects.json': defectsFile([{ ...DEFECT, severity: 'bad' }]),
    }),
  });
  assert(
    badDefects.notes.some((n) => n.startsWith('defects.json skipped')),
    'bad defect list noted',
  );
  assert(
    !badDefects.notes.some((n) => n.includes('record file defects.json')),
    'defects.json is not read as a stack',
  );
});

check('kit record --replaces: a proposal with a factual reason, for a known record', () => {
  const dir = flatRepo('replaces');
  const env = { KIT_RECORDS_DIR: recordsDir({ 'react-vite.json': stackFile([record('old')]) }) };
  const md = runKit(['record', dir, '--replaces', 'old', '--reason', 'GHSA-aaaa-bbbb-cccc'], {
    env,
  });
  assertEq(md.status, 0, 'status');
  assertIncludes(md.stdout, '### Replaces\n\nold: GHSA-aaaa-bbbb-cccc\n', 'section');
  const url = new URL(
    runKit(['record', dir, '--replaces=old', '--reason=GHSA-aaaa-bbbb-cccc', '--url'], {
      env,
    }).stdout.trim(),
  );
  assertEq(url.searchParams.get('replaces'), 'old: GHSA-aaaa-bbbb-cccc', 'form field');
  const json = JSON.parse(
    runKit(['record', dir, '--replaces', 'old', '--reason', 'x', '--json'], { env }).stdout,
  );
  assertEq(json.replaces, { id: 'old', reason: 'x' }, 'json');
  assertNotIncludes(runKit(['record', dir], { env }).stdout, '### Replaces', 'absent by default');
  const unknown = runKit(['record', dir, '--replaces', 'nope', '--reason', 'x'], { env });
  assert(unknown.status !== 0 && unknown.stderr.includes('"nope"'), 'unknown id');
  const noReason = runKit(['record', dir, '--replaces', 'old'], { env });
  assert(noReason.status !== 0 && noReason.stderr.includes('--reason'), 'reason required');
});

check('kit records: --stack, --for and usage errors', () => {
  const env = {
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([
        record('web', { usedFor: 'web app', date: '2026-12-01' }),
        record('ext', { usedFor: 'browser extension', date: '2026-12-01' }),
      ]),
      'node-ts.json': stackFile([record('cli')], { stack: 'node-ts', identifiedBy: ['tsx'] }),
    }),
  };
  assertEq(
    listOf(env, ['--stack', 'react-vite']).stacks.map((s) => s.stack),
    ['react-vite'],
    '--stack',
  );
  assertEq(
    listOf(env, ['--stack', 'react-vite', '--for', 'browser extension']).stacks[0].candidates.map(
      (r) => r.id,
    ),
    ['ext', 'web'],
    '--for prefers the matching kind',
  );
  assert(
    listOf(env, ['--stack', 'nope']).notes.includes('no stack named "nope"'),
    'unknown stack noted',
  );
  assert(runKit(['records', '--bogus'], { env }).status !== 0, 'unknown option');
  assert(runKit(['records', 'extra'], { env }).status !== 0, 'positional');
});

check('the kit records and defect list are valid; the vitest 3.2.7 records warn', () => {
  const env = { KIT_RECORDS_DIR: path.resolve(__dirname, '..', 'docs', 'records') };
  const report = listOf(env);
  assertEq(
    report.notes.filter((n) => !n.startsWith('advisory databases not checked')),
    [],
    'no file skipped and no broken link',
  );
  const all = Object.fromEntries(
    report.stacks.flatMap((s) => [...s.candidates, ...s.superseded]).map((r) => [r.id, r]),
  );
  for (const id of ['react-vite-2026-12-06', 'react-vite-extension-2026-12-06']) {
    assert(all[id], `${id} exists`);
    assert(
      all[id].defects.some((d) => d.severity === 'critical' && d.package === 'vitest'),
      `${id} has the vitest defect`,
    );
    if (all[id].status === 'current') assert(all[id].noSuccessor, `${id} warns`);
  }
  assertEq(all['react-vite-2026-12-05'].defects, [], 'vitest 5.1.2 is not flagged');
});

check('kit check with records, defects and --remote leaves the repository byte-identical', () => {
  const dir = flatRepo('defects-readonly');
  const before = tree(dir);
  const env = {
    KIT_ADVISORIES_FILE: write(tempDir('advisories-ro'), 'bulk.json', {}),
    KIT_RECORDS_DIR: recordsDir({
      'react-vite.json': stackFile([
        record('a', { status: 'superseded', supersededBy: 'b', reason: 'x' }),
        record('b', { packages: { react: '19.3.0', vite: '8.4.1' } }),
      ]),
      'defects.json': defectsFile(),
    }),
  };
  repoOf([dir, '--only', 'versions', '--remote'], env);
  assertEq(
    runKit(['record', dir, '--replaces', 'a', '--reason', 'x'], { env }).status,
    0,
    'record',
  );
  assertEq(tree(dir), before, 'unchanged');
});

// --- cleanup ----------------------------------------------------------------

for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });

console.log(`\nVersions tests: ${passed} passed, ${failed} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f.name}\n      ${f.message}`);
  process.exit(1);
}
