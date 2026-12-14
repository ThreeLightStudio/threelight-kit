#!/usr/bin/env node
/**
 * Tests for the rules and cleanup columns of `kit check`: builds throwaway repositories with real git in temp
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
      env: env ? { ...GIT_ENV, ...env } : GIT_ENV,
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

function touch(dir, file, isoLocal) {
  const t = new Date(isoLocal);
  fs.utimesSync(path.join(dir, file), t, t);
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

function commit(dir, message, file = `f-${Math.random().toString(36).slice(2)}.txt`) {
  write(dir, file);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
}

function report(dir, extra = []) {
  const r = runKit(['check', dir, ...extra]);
  assertEq(r.status, 0, `exit status\n      stderr: ${r.stderr}`);
  return r.stdout;
}

function reportJson(dir, extra = []) {
  return JSON.parse(report(dir, ['--json', ...extra]));
}

const PKG = {
  name: 'demo',
  version: '1.0.0',
  packageManager: 'pnpm@9.0.0',
  engines: { node: '>=22' },
  scripts: { verify: 'oxlint && oxfmt --check' },
  devDependencies: { oxlint: '1', oxfmt: '1' },
};
const WORKFLOW = 'steps:\n  - run: pnpm install --frozen-lockfile\n  - run: pnpm verify\n';

function conforming(extra = {}) {
  return {
    'package.json': JSON.stringify(PKG, null, 2),
    LICENSE: 'MIT License\n\nCopyright\n',
    'AGENTS.md': '# agents\n',
    '.node-version': '22\n',
    '.github/workflows/ci.yml': WORKFLOW,
    '.github/pull_request_template.md': '## Summary\n',
    'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n',
    ...extra,
  };
}

function conformingRepo(label, extra = {}) {
  const dir = makeRepo(path.join(tempDir(label), 'repo'), conforming(extra));
  git(dir, 'tag', 'v1.0.0');
  return dir;
}

function rulesOf(dir, extra = []) {
  const map = {};
  for (const r of reportJson(dir, ['--only', 'rules', ...extra]).repositories[0].rules)
    map[r.id] = r;
  return map;
}

function cleanupOf(dir) {
  return reportJson(dir, ['--only', 'cleanup']).repositories[0].cleanup;
}

function expectState(rules, id, state, detailPart) {
  assert(rules[id], `rule ${id} missing from report`);
  assertEq(rules[id].state, state, `${id} state (detail: ${rules[id].detail})`);
  if (detailPart) assertIncludes(rules[id].detail, detailPart, `${id} detail`);
}

console.log('\nD. Rules');

check('a fully conforming repository has every rule ok', () => {
  const dir = conformingRepo('conform');
  const rules = rulesOf(dir);
  for (const r of Object.values(rules)) assertEq(r.state, 'ok', `${r.id}: ${r.detail}`);
  assertEq(Object.keys(rules).length, 13, 'thirteen rules');
  assertEq(
    cleanupOf(dir).unusedDependencies.length,
    0,
    'conforming repository has no cleanup candidates',
  );
  write(dir, 'wip.txt'); // a repository with nothing to report is not given a section
  const md = report(dir, ['--only', 'work,rules']);
  assertIncludes(md, '### Rules (all OK)', 'heading');
  assertIncludes(md, 'OK: license, package-manager', 'ok line');
  assertNotIncludes(md, '| Rule | State | Detail |', 'no table when all ok');
  assertEq(reportJson(dir, ['--only', 'rules']).repositories[0].findings, false, 'no findings');
});

check('a repository without package.json is n/a for the package rules', () => {
  const dir = makeRepo(path.join(tempDir('nopkg'), 'repo'), { 'README.md': 'x\n' });
  const rules = rulesOf(dir);
  for (const id of [
    'package-manager',
    'formatter-linter',
    'verify-script',
    'ci',
    'runtime-pin',
    'version',
    'changelog',
  ]) {
    expectState(rules, id, 'n/a');
  }
  expectState(rules, 'license', 'missing');
  expectState(rules, 'pr-template', 'missing');
  expectState(rules, 'agents-file', 'missing');
  expectState(rules, 'tags', 'n/a', 'no tags');
  const md = report(dir, ['--only', 'rules']);
  assertIncludes(md, '### Rules (3 to look at)', 'heading counts missing rows');
  assertIncludes(md, 'Not applicable: package-manager', 'n/a line');
});

check('license: other text is different with its first line', () => {
  const dir = makeRepo(path.join(tempDir('lic'), 'repo'), {
    'LICENSE.md': '\n\nApache License\nVersion 2.0\n',
  });
  expectState(rulesOf(dir), 'license', 'different', 'Apache License');
});

check('package-manager: other manager, absent field, and a foreign lockfile', () => {
  const dir = makeRepo(path.join(tempDir('pm'), 'repo'), {
    'package.json': JSON.stringify({ ...PKG, packageManager: 'npm@10.0.0' }),
  });
  expectState(rulesOf(dir), 'package-manager', 'different', 'npm@10.0.0');
  const none = makeRepo(path.join(tempDir('pm2'), 'repo'), {
    'package.json': JSON.stringify({ name: 'x' }),
  });
  expectState(rulesOf(none), 'package-manager', 'missing');
  const lock = conformingRepo('pm3', { 'package-lock.json': '{}\n' });
  expectState(rulesOf(lock), 'package-manager', 'different', 'package-lock.json');
});

check('formatter-linter: both Ox ok with extras, only one Ox, none, only others', () => {
  const both = conformingRepo('fl1', {
    'biome.json': '{}\n',
    '.prettierrc.json': '{}\n',
    'eslint.config.js': '\n',
  });
  expectState(rulesOf(both), 'formatter-linter', 'ok', 'also found: Biome, Prettier, ESLint');
  const one = makeRepo(path.join(tempDir('fl2'), 'repo'), {
    'package.json': JSON.stringify({ ...PKG, devDependencies: { oxlint: '1' } }),
  });
  expectState(rulesOf(one), 'formatter-linter', 'different', 'missing: Oxfmt');
  const none = makeRepo(path.join(tempDir('fl3'), 'repo'), {
    'package.json': JSON.stringify({ name: 'x' }),
  });
  expectState(rulesOf(none), 'formatter-linter', 'missing');
  const others = makeRepo(path.join(tempDir('fl4'), 'repo'), {
    'package.json': JSON.stringify({ name: 'x', devDependencies: { prettier: '3' } }),
  });
  expectState(
    rulesOf(others),
    'formatter-linter',
    'different',
    'found: Prettier; missing: Oxlint, Oxfmt',
  );
  const files = makeRepo(path.join(tempDir('fl5'), 'repo'), {
    'package.json': '{}',
    '.oxlintrc.json': '{}',
    '.oxfmtrc.jsonc': '{}',
  });
  expectState(rulesOf(files), 'formatter-linter', 'ok');
});

check('verify-script, runtime-pin, agents-file, pr-template paths', () => {
  const dir = makeRepo(path.join(tempDir('misc'), 'repo'), {
    'package.json': JSON.stringify({ name: 'x', engines: { node: '>=22' } }),
  });
  const rules = rulesOf(dir);
  expectState(rules, 'verify-script', 'missing');
  expectState(rules, 'runtime-pin', 'missing', '.node-version');
  const half = makeRepo(path.join(tempDir('misc2'), 'repo'), {
    'package.json': '{}',
    '.node-version': '22\n',
  });
  expectState(rulesOf(half), 'runtime-pin', 'missing', 'engines.node');
  const templates = makeRepo(path.join(tempDir('misc3'), 'repo'), {
    'docs/Pull_Request_Template.md': 'x\n',
  });
  expectState(rulesOf(templates), 'pr-template', 'ok');
  const folder = makeRepo(path.join(tempDir('misc4'), 'repo'), {
    '.github/PULL_REQUEST_TEMPLATE/bug.md': 'x\n',
  });
  expectState(rulesOf(folder), 'pr-template', 'ok');
});

check('ci: none, workflows without frozen install and verify, and ok', () => {
  const none = makeRepo(path.join(tempDir('ci1'), 'repo'), { 'package.json': '{}' });
  expectState(rulesOf(none), 'ci', 'missing');
  const weak = makeRepo(path.join(tempDir('ci2'), 'repo'), {
    'package.json': '{}',
    '.github/workflows/ci.yaml': 'run: pnpm install\nrun: pnpm verify\n',
  });
  expectState(rulesOf(weak), 'ci', 'different', 'frozen install and verify');
  const run = makeRepo(path.join(tempDir('ci3'), 'repo'), {
    'package.json': '{}',
    '.github/workflows/a.yml': 'x: 1\n',
    '.github/workflows/b.yml': 'run: pnpm i --frozen-lockfile && pnpm run verify\n',
  });
  expectState(rulesOf(run), 'ci', 'ok');
});

check('version: absent, invalid, valid prerelease', () => {
  const absent = makeRepo(path.join(tempDir('v1'), 'repo'), { 'package.json': '{}' });
  expectState(rulesOf(absent), 'version', 'missing');
  const bad = makeRepo(path.join(tempDir('v2'), 'repo'), {
    'package.json': JSON.stringify({ version: '1.0' }),
  });
  expectState(rulesOf(bad), 'version', 'different', '1.0');
  const pre = makeRepo(path.join(tempDir('v3'), 'repo'), {
    'package.json': JSON.stringify({ version: '1.0.0-alpha.1' }),
  });
  expectState(rulesOf(pre), 'version', 'ok', '1.0.0-alpha.1');
});

check('tags: newest tag compared with package version, and a non vX.Y.Z tag', () => {
  const dir = conformingRepo('tag1');
  commit(dir, 'feat: more');
  git(dir, 'tag', 'v1.0.1');
  expectState(rulesOf(dir), 'tags', 'different', 'v1.0.1');
  const odd = makeRepo(path.join(tempDir('tag2'), 'repo'), { 'README.md': 'x\n' });
  git(odd, 'tag', 'v1.0');
  expectState(rulesOf(odd), 'tags', 'different', 'v1.0');
  const plain = makeRepo(path.join(tempDir('tag3'), 'repo'), { 'README.md': 'x\n' });
  git(plain, 'tag', 'v0.2.0');
  expectState(rulesOf(plain), 'tags', 'ok', 'v0.2.0');
});

check('changelog: missing, mismatched, no released entry, ok', () => {
  const missing = makeRepo(path.join(tempDir('cl1'), 'repo'), {
    'package.json': JSON.stringify({ version: '1.0.0' }),
  });
  expectState(rulesOf(missing), 'changelog', 'missing');
  const mismatch = makeRepo(path.join(tempDir('cl2'), 'repo'), {
    'package.json': JSON.stringify({ version: '1.1.0' }),
    'CHANGELOG.md': '## Unreleased\n\n## 1.0.0\n',
  });
  expectState(rulesOf(mismatch), 'changelog', 'different', '1.0.0');
  const unreleased = makeRepo(path.join(tempDir('cl3'), 'repo'), {
    'package.json': JSON.stringify({ version: '1.0.0' }),
    'CHANGELOG.md': '## [Unreleased]\n',
  });
  expectState(rulesOf(unreleased), 'changelog', 'n/a', 'no released entry');
});

check('branch-names counts nonconforming local branches and skips default branches', () => {
  const dir = makeRepo(path.join(tempDir('bn'), 'repo'));
  for (const b of [
    'feat/good-name',
    'fix/also-ok',
    'wip',
    'Feature/Bad',
    'feat/under_score',
    'feat/a',
    'feat/b',
    'feat/Bad2',
    'x1',
    'x2',
  ])
    git(dir, 'branch', b);
  const rule = rulesOf(dir)['branch-names'];
  assertEq(rule.state, 'different', 'state');
  assertIncludes(rule.detail, '6 of 10:', 'count');
  assertEq(rule.detail.split(': ')[1].split(', ').length, 5, 'at most five names');
  const ok = makeRepo(path.join(tempDir('bn2'), 'repo'));
  git(ok, 'branch', 'docs/readme-update');
  expectState(rulesOf(ok), 'branch-names', 'ok');
});

check('commit-messages counts nonconforming subjects, ignores merges, n/a without commits', () => {
  const dir = makeRepo(path.join(tempDir('cm'), 'repo'));
  commit(dir, 'fix(core)!: breaking');
  commit(dir, 'Update stuff');
  commit(dir, 'wip');
  commit(dir, 'feat:no space');
  commit(dir, 'chore: fine');
  const rule = rulesOf(dir)['commit-messages'];
  assertEq(rule.state, 'different', 'state');
  assertIncludes(rule.detail, '3 of 5:', 'count (the first commit is not judged)');
  assertIncludes(rule.detail, '"Update stuff"', 'example');
  const good = makeRepo(path.join(tempDir('cm2'), 'repo'));
  commit(good, 'docs: a');
  expectState(rulesOf(good), 'commit-messages', 'ok');
  const empty = path.join(tempDir('cm3'), 'repo');
  fs.mkdirSync(empty);
  git(empty, 'init', '-q');
  expectState(rulesOf(empty), 'commit-messages', 'n/a');
});

check('branch-names does not judge branches made by a tool', () => {
  const dir = makeRepo(path.join(tempDir('bn-tool'), 'repo'));
  for (const b of ['codex/Fix_Thing', 'claude/anything', 'dependabot/npm_and_yarn/x', 'feat/ok'])
    git(dir, 'branch', b);
  const rule = rulesOf(dir)['branch-names'];
  assertEq(rule.state, 'ok', 'state');
  assertEq(
    rule.detail,
    '1 checked; 3 made by a tool (claude/, codex/, dependabot/) not judged',
    'detail',
  );
  git(dir, 'branch', 'my-feature');
  const mixed = rulesOf(dir)['branch-names'];
  assertEq(mixed.state, 'different', 'a hand-made name is still judged');
  assertIncludes(mixed.detail, '1 of 2: my-feature', 'only the hand-made one');
  assertIncludes(mixed.detail, '3 made by a tool', 'tools noted');
  const only = makeRepo(path.join(tempDir('bn-tool2'), 'repo'));
  git(only, 'branch', 'renovate/lock');
  expectState(rulesOf(only), 'branch-names', 'ok', '1 made by a tool (renovate/) not judged');
});

check('commit-messages does not judge the first commit, but still the others', () => {
  const first = makeRepo(path.join(tempDir('cm-root'), 'repo'), undefined, 'Initial commit');
  expectState(rulesOf(first), 'commit-messages', 'ok');
  commit(first, 'feat: second');
  expectState(rulesOf(first), 'commit-messages', 'ok', '1 checked');
  commit(first, 'Add stuff');
  const rule = rulesOf(first)['commit-messages'];
  assertEq(rule.state, 'different', 'a later bad commit is reported');
  assertIncludes(rule.detail, '1 of 2:', 'count');
  assertNotIncludes(rule.detail, 'Initial commit', 'the first commit is not listed');
});

check('design canvas rules: checked only when design/canvas.json exists', () => {
  const viewerFile = path.resolve(
    __dirname,
    '..',
    'modules',
    'design',
    'files',
    'design',
    'index.html',
  );
  const shipped = fs.readFileSync(viewerFile, 'utf8');
  const plain = conformingRepo('dv-none');
  const plainRules = rulesOf(plain);
  assert(!('design-viewer' in plainRules), 'no design-viewer without a canvas');
  assert(!('design-tokens' in plainRules), 'no design-tokens without a canvas');
  assert(!('design-wording' in plainRules), 'no design-wording without a canvas');

  const ok = conformingRepo('dv-ok', {
    'design/canvas.json': JSON.stringify({
      format: 1,
      title: 'Ok',
      wording: { dated: true, basis: 'Basis:' },
      pages: [],
      boards: {},
      order: [],
      notes: {},
    }),
    'design/index.html': shipped,
    'design/shared/tokens.css': ':root { --ink: #111; }\n',
  });
  const okRules = rulesOf(ok);
  expectState(okRules, 'design-viewer', 'ok', 'viewer');
  expectState(okRules, 'design-tokens', 'ok', 'design/shared/tokens.css');
  expectState(okRules, 'design-wording', 'ok', 'dated, basis');

  const missing = conformingRepo('dv-missing', {
    'design/canvas.json': JSON.stringify({
      format: 1,
      title: 'Missing',
      pages: [],
      boards: {},
      order: [],
      notes: {},
    }),
  });
  const missingRules = rulesOf(missing);
  expectState(missingRules, 'design-viewer', 'missing', 'no design/index.html');
  expectState(missingRules, 'design-tokens', 'missing', 'no design/shared/tokens.css');
  expectState(missingRules, 'design-wording', 'missing', 'no wording field');

  const older = conformingRepo('dv-old', {
    'design/canvas.json': JSON.stringify({
      format: 1,
      title: 'Old',
      pages: [],
      boards: {},
      order: [],
      notes: {},
    }),
    'design/index.html': shipped.replace(/(name="canvas-viewer" content=")[^"]*/, '$10.0.1'),
  });
  expectState(rulesOf(older), 'design-viewer', 'different', 'is viewer 0.0.1');
});

check('a malformed package.json becomes a note, not a crash', () => {
  const dir = makeRepo(path.join(tempDir('bad'), 'repo'), { 'package.json': '{ nope' });
  const repo = reportJson(dir).repositories[0];
  assert(
    repo.notes.some((n) => n.startsWith('package.json:')),
    `notes: ${JSON.stringify(repo.notes)}`,
  );
  expectState(Object.fromEntries(repo.rules.map((r) => [r.id, r])), 'version', 'n/a');
  assertEq(repo.cleanup.unusedDependencies.length, 0, 'no dependency findings');
  assertIncludes(report(dir), '### Notes', 'notes shown');
});

console.log('\nE. Cleanup');

check('merged branch is listed; current branch, worktree branch and default branch are not', () => {
  const root = tempDir('merged');
  const dir = makeRepo(path.join(root, 'repo'));
  git(dir, 'branch', 'feat/done');
  git(dir, 'branch', 'feat/in-worktree');
  git(dir, 'branch', 'feat/current');
  git(dir, 'checkout', '-q', '-b', 'feat/unmerged');
  commit(dir, 'feat: ahead');
  git(dir, 'checkout', '-q', 'main');
  git(dir, 'worktree', 'add', '-q', path.join(root, 'wt'), 'feat/in-worktree');
  git(dir, 'checkout', '-q', 'feat/current');
  const names = cleanupOf(dir).mergedBranches.map((b) => b.name);
  assertEq(names.join(','), 'feat/done', 'default branch and checked-out branches excluded');
  git(dir, 'checkout', '-q', 'main');
  const after = cleanupOf(dir).mergedBranches;
  assertEq(
    after.map((b) => b.name).join(','),
    'feat/current,feat/done',
    'default branch excluded, worktree branch excluded',
  );
  assert(/^\d{4}-\d{2}-\d{2}$/.test(after[0].lastCommit), 'last commit date');
  assertEq(after[0].upstreamGone, false, 'upstream not gone');
  const md = report(dir, ['--only', 'cleanup']);
  assertIncludes(md, '**Merged branches**', 'label');
  assertIncludes(md, '`feat/done`', 'branch in markdown');
});

check('merged branch whose upstream is gone is flagged', () => {
  const root = tempDir('gone');
  const bare = path.join(root, 'origin.git');
  fs.mkdirSync(bare);
  git(bare, 'init', '-q', '--bare');
  const dir = makeRepo(path.join(root, 'repo'));
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  git(dir, 'checkout', '-q', '-b', 'feat/x');
  git(dir, 'push', '-q', '-u', 'origin', 'feat/x');
  git(dir, 'checkout', '-q', 'main');
  git(dir, 'push', '-q', 'origin', '--delete', 'feat/x');
  git(dir, 'fetch', '-q', '--prune');
  const found = cleanupOf(dir).mergedBranches.find((b) => b.name === 'feat/x');
  assert(found && found.upstreamGone === true, `upstreamGone: ${JSON.stringify(found)}`);
});

check('worktrees: merged and clean, dirty is not listed, vanished folder is', () => {
  const root = tempDir('cwt');
  const dir = makeRepo(path.join(root, 'repo'));
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/clean', path.join(root, 'wt-clean'));
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/dirty', path.join(root, 'wt-dirty'));
  write(path.join(root, 'wt-dirty'), 'dirty.txt');
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/gone', path.join(root, 'wt-gone'));
  fs.rmSync(path.join(root, 'wt-gone'), { recursive: true, force: true });
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/ahead', path.join(root, 'wt-ahead'));
  commit(path.join(root, 'wt-ahead'), 'feat: ahead');
  const list = cleanupOf(dir).worktrees;
  const by = Object.fromEntries(list.map((w) => [w.branch, w.reason]));
  assertEq(by['feat/clean'], 'merged and clean', 'clean');
  assertEq(by['feat/gone'], 'folder is gone', 'gone');
  assertEq(by['feat/dirty'], undefined, 'dirty not listed');
  assertEq(by['feat/ahead'], undefined, 'unmerged not listed');
  assertIncludes(report(dir, ['--only', 'cleanup']), '**Worktrees**', 'label');
});

/** Squash-merges `branch` into main the way a hosting service does: one new commit on main. */
function squashMerge(dir, branch, message = `feat: ${branch} (#1)`) {
  git(dir, 'checkout', '-q', 'main');
  git(dir, 'merge', '-q', '--squash', branch);
  git(dir, 'commit', '-q', '-m', message);
}

check('squash-merged branch is a merged branch, not unmerged work', () => {
  const root = tempDir('squash');
  const dir = makeRepo(path.join(root, 'repo'));
  git(dir, 'checkout', '-q', '-b', 'feat/sq');
  commit(dir, 'feat: one');
  commit(dir, 'chore(wip): two');
  squashMerge(dir, 'feat/sq');
  commit(dir, 'fix: later work on main');
  const found = cleanupOf(dir).mergedBranches.find((b) => b.name === 'feat/sq');
  assert(found && found.squashed === true, `squashed: ${JSON.stringify(found)}`);
  const work = reportJson(dir, ['--only', 'work']).repositories[0];
  assertEq(work.unmergedBranches.length, 0, 'not reported as unmerged work');
  assertIncludes(report(dir, ['--only', 'cleanup']), 'squash-merged', 'markdown says how');
});

check('a branch with commits after its squash merge, or never merged, stays unmerged', () => {
  const root = tempDir('squash-more');
  const dir = makeRepo(path.join(root, 'repo'));
  git(dir, 'checkout', '-q', '-b', 'feat/more');
  commit(dir, 'feat: one');
  squashMerge(dir, 'feat/more');
  git(dir, 'checkout', '-q', 'feat/more');
  commit(dir, 'feat: after the merge');
  git(dir, 'checkout', '-q', '-b', 'feat/never', 'main');
  commit(dir, 'feat: never merged');
  git(dir, 'checkout', '-q', 'main');
  assertEq(cleanupOf(dir).mergedBranches.length, 0, 'none merged');
  const names = reportJson(dir, ['--only', 'work'])
    .repositories[0].unmergedBranches.map((b) => b.name)
    .sort();
  assertEq(names.join(','), 'feat/more,feat/never', 'both unmerged');
});

check('worktree whose branch was squash-merged and is clean is a candidate', () => {
  const root = tempDir('squash-wt');
  const dir = makeRepo(path.join(root, 'repo'));
  const wt = path.join(root, 'wt');
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/wt-sq', wt);
  commit(wt, 'feat: in the worktree');
  squashMerge(dir, 'feat/wt-sq');
  const by = Object.fromEntries(cleanupOf(dir).worktrees.map((w) => [w.branch, w.reason]));
  assertEq(by['feat/wt-sq'], 'squash-merged and clean', 'reason');
  const w = reportJson(dir, ['--only', 'work']).repositories[0].worktrees[0];
  assertEq(`${w.merged} ${w.squashed}`, 'yes true', 'work column says merged by squash');
  assertIncludes(report(dir, ['--only', 'work']), 'yes (squash)', 'markdown');
});

check('unused dependencies: import, bin in a script, config key, @types rules', () => {
  const pkg = {
    name: 'x',
    scripts: { lint: 'tsc --noEmit && fancy-cli run', build: 'x' },
    dependencies: { 'used-lib': '1', 'unused-lib': '1', '@scope/pkg': '1' },
    devDependencies: {
      typescript: '5',
      'fancy-pkg': '1',
      '@types/node': '1',
      '@types/used-lib': '1',
      '@types/orphan': '1',
      '@types/scope__pkg': '1',
      'in-config': '1',
      'peer-only-name': '1',
    },
    someTool: { plugins: ['in-config'] },
  };
  const dir = makeRepo(path.join(tempDir('deps'), 'repo'), {
    'package.json': JSON.stringify(pkg, null, 2),
    'src/index.ts': "import a from 'used-lib';\nimport b from '@scope/pkg/sub';\n",
    'pnpm-lock.yaml': 'unused-lib: 1\npeer-only-name: 1\n',
  });
  write(
    dir,
    'node_modules/fancy-pkg/package.json',
    JSON.stringify({ name: 'fancy-pkg', bin: { 'fancy-cli': 'bin.js' } }),
  );
  write(
    dir,
    'node_modules/typescript/package.json',
    JSON.stringify({ name: 'typescript', bin: { tsc: 'bin/tsc' } }),
  );
  const found = cleanupOf(dir).unusedDependencies;
  const names = found.map((d) => d.name).sort();
  assertEq(names.join(','), '@types/orphan,peer-only-name,unused-lib', 'unreferenced only');
  assertEq(found.find((d) => d.name === 'unused-lib').section, 'dependencies', 'section');
  assertEq(found.find((d) => d.name === '@types/orphan').section, 'devDependencies', 'dev section');
  assertIncludes(
    report(dir, ['--only', 'cleanup']),
    '**Dependencies with no reference found**',
    'label',
  );
});

check('unused dependencies: bin name falls back to the package name without node_modules', () => {
  const dir = makeRepo(path.join(tempDir('deps2'), 'repo'), {
    'package.json': JSON.stringify({
      name: 'x',
      scripts: { fmt: 'oxfmt --check' },
      devDependencies: { oxfmt: '1', '@scope/tool': '1' },
    }),
  });
  const names = cleanupOf(dir).unusedDependencies.map((d) => d.name);
  assertEq(names.join(','), '@scope/tool', 'oxfmt referenced via script');
});

check('unused dependencies: a test environment named in a comment or config is referenced', () => {
  const dir = makeRepo(path.join(tempDir('envs'), 'repo'), {
    'package.json': JSON.stringify({
      name: 'x',
      devDependencies: {
        jsdom: '1',
        'happy-dom': '1',
        '@edge-runtime/vm': '1',
        'unmentioned-env': '1',
      },
    }),
    'tests/a.setup': '// @vitest-environment jsdom\n',
    'config/env.cfg': "test: { environment: 'happy-dom' }\n",
    'tests/edge.test.sh': '// @jest-environment edge-runtime\n',
  });
  assertEq(
    cleanupOf(dir)
      .unusedDependencies.map((d) => d.name)
      .join(','),
    'unmentioned-env',
    'only the unmentioned one',
  );
});

check('unused dependencies: a test environment nobody names is still unused', () => {
  const dir = makeRepo(path.join(tempDir('envs2'), 'repo'), {
    'package.json': JSON.stringify({
      name: 'x',
      devDependencies: { jsdom: '1', 'happy-dom': '1', '@edge-runtime/vm': '1' },
    }),
    'tests/a.ts': "// @vitest-environment node\nenvironment: 'node'\n",
  });
  assertEq(
    cleanupOf(dir)
      .unusedDependencies.map((d) => d.name)
      .sort()
      .join(','),
    '@edge-runtime/vm,happy-dom,jsdom',
    'all unused',
  );
});

check('unused dependencies: a test environment is looked for per manifest scope', () => {
  const dir = makeRepo(path.join(tempDir('envs3'), 'repo'), {
    'package.json': JSON.stringify({ name: 'root' }),
    'packages/a/package.json': JSON.stringify({ name: 'a', devDependencies: { jsdom: '1' } }),
    'packages/a/x.cfg': "environment: 'jsdom'\n",
    'packages/b/package.json': JSON.stringify({ name: 'b', devDependencies: { jsdom: '1' } }),
    'packages/b/x.cfg': 'nothing\n',
  });
  assertEq(
    cleanupOf(dir)
      .unusedDependencies.map((d) => `${d.manifest}:${d.name}`)
      .join(','),
    'packages/b/package.json:jsdom',
    'only package b',
  );
});

check('workspace packages are checked against the files under their own directory', () => {
  const dir = makeRepo(path.join(tempDir('ws1'), 'repo'), {
    'package.json': JSON.stringify({
      name: 'root',
      devDependencies: { 'root-tool': '1', 'unused-root': '1' },
    }),
    'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
    'tool.config.json': '{ "plugin": "root-tool" }\n',
    // A declaration in another package is not a use.
    'packages/a/package.json': JSON.stringify({
      name: 'a',
      dependencies: { 'used-in-a': '1', 'only-in-b': '1', 'unused-root': '1' },
    }),
    'packages/a/src/index.ts': "import x from 'used-in-a';\n",
    'packages/b/package.json': JSON.stringify({ name: 'b', dependencies: { 'only-in-b': '1' } }),
    'packages/b/src/index.ts': "import y from 'only-in-b';\n",
    'packages/c/package.json': '{ not json',
  });
  const cleanup = cleanupOf(dir);
  const found = cleanup.unusedDependencies
    .map((d) => `${d.manifest}:${d.name}`)
    .sort()
    .join(',');
  assertEq(
    found,
    'package.json:unused-root,packages/a/package.json:only-in-b,packages/a/package.json:unused-root',
    'per-package results',
  );
  assert(
    cleanup.notes.some((n) => n.startsWith('packages/c/package.json')),
    `notes: ${cleanup.notes}`,
  );
  assertIncludes(
    report(dir, ['--only', 'cleanup']),
    '`only-in-b` (dependencies in `packages/a/package.json`)',
    'markdown names the manifest',
  );
});

check('unused dependencies: uncommitted files, tsconfig and global types count as uses', () => {
  const dir = makeRepo(path.join(tempDir('deps3'), 'repo'), {
    'package.json': JSON.stringify({
      name: 'x',
      devDependencies: {
        typescript: '1',
        '@types/chrome': '1',
        later: '1',
        '@types/nothing-here': '1',
      },
    }),
    'tsconfig.json': '{}\n',
    'src/a.ts': 'chrome.runtime.id;\n',
  });
  write(dir, 'src/new.ts', "import l from 'later';\n");
  const names = cleanupOf(dir)
    .unusedDependencies.map((d) => d.name)
    .join(',');
  assertEq(names, '@types/nothing-here', 'only the unused types package');
});

check('documents in dot-folders are not candidates', () => {
  const dir = makeRepo(path.join(tempDir('dotdocs'), 'repo'), {
    'README.md': 'hello\n',
    '.tool/memories/note.md': 'x\n',
    'docs/orphan.md': 'x\n',
  });
  const docs = cleanupOf(dir)
    .unlinkedDocuments.map((d) => d.path)
    .join(',');
  assertEq(docs, 'docs/orphan.md', 'only the project document');
});

check('unlinked documents: exclusions, links from other files, and own-file mentions', () => {
  const dir = makeRepo(path.join(tempDir('docs'), 'repo'), {
    'README.md': 'See [guide](docs/guide.md) and /handbook\n',
    'docs/guide.md': 'links to nothing, mentions guide.md itself\n',
    'docs/handbook.md': 'x\n',
    'docs/orphan.md': 'x\n',
    'docs/page.mdx': 'x\n',
    'notes/todo.md': 'x\n',
    'AGENTS.md': 'x\n',
    'CLAUDE.md': 'x\n',
    'CHANGELOG.md': 'x\n',
    'LICENSE.md': 'MIT License\n',
    'CONTRIBUTING.md': 'x\n',
    'SECURITY.md': 'x\n',
    'CODE_OF_CONDUCT.md': 'x\n',
    'docs/README.md': 'x\n',
    '.github/note.md': 'x\n',
    'decisions/0001-x.md': 'x\n',
    'docs/decisions/0002-y.md': 'x\n',
    'src/app.js': "import page from '../docs/page'; // and notes/todo.md",
  });
  const docs = cleanupOf(dir).unlinkedDocuments;
  assertEq(docs.map((d) => d.path).join(','), 'docs/orphan.md', 'only the orphan');
  assert(/^\d{4}-\d{2}-\d{2}$/.test(docs[0].date), 'date present');
  assertIncludes(report(dir, ['--only', 'cleanup']), '**Documents nothing links to**', 'label');
});

check('unlinked documents: a directory with more than ten collapses to one entry', () => {
  const files = { 'docs/keep.md': 'x\n' };
  for (let i = 0; i < 11; i++) files[`content/post-${i}.md`] = 'x\n';
  for (let i = 0; i < 10; i++) files[`ten/post-${i}.md`] = 'x\n';
  const dir = makeRepo(path.join(tempDir('collapse'), 'repo'), files);
  const docs = cleanupOf(dir).unlinkedDocuments;
  const collapsed = docs.filter((d) => d.directory);
  assertEq(collapsed.length, 1, 'one collapsed entry');
  assertEq(collapsed[0].directory, 'content', 'directory');
  assertEq(collapsed[0].count, 11, 'count');
  assertEq(
    docs.filter((d) => d.path && d.path.startsWith('ten/')).length,
    10,
    'ten stay individual',
  );
  assertIncludes(report(dir, ['--only', 'cleanup']), '`content/`: 11 documents', 'markdown line');
});

check('markdown lists are capped at 30 and JSON keeps everything', () => {
  const files = {};
  for (let i = 0; i < 12; i++)
    for (const d of ['a', 'b', 'c']) files[`${d}${i % 4}/doc-${d}-${i}.md`] = 'x\n';
  const dir = makeRepo(path.join(tempDir('cap'), 'repo'), files);
  const docs = cleanupOf(dir).unlinkedDocuments;
  assertEq(docs.length, 36, 'all in JSON');
  const md = report(dir, ['--only', 'cleanup']);
  assertIncludes(md, '… and 6 more', 'cap line');
  assertIncludes(md, '### Cleanup (36 candidates)', 'heading');
});

console.log('\nF. Columns, rendering and options');

check('--only selects columns and rejects unknown names', () => {
  const dir = conformingRepo('only');
  write(dir, 'wip.txt');
  const work = reportJson(dir, ['--only', 'work']).repositories[0];
  assert(!('rules' in work) && !('cleanup' in work), 'only work keys');
  assertEq(work.unfinished, true, 'unfinished');
  assertEq(work.findings, true, 'findings');
  const rules = reportJson(dir, ['--only', 'rules']).repositories[0];
  assert(rules.rules && !rules.cleanup, 'only rules');
  assertEq(rules.unfinished, false, 'work not selected');
  assertEq(rules.findings, false, 'conforming rules, no findings');
  const two = reportJson(dir, ['--only=rules,cleanup']).repositories[0];
  assert(two.rules && two.cleanup, 'two columns');
  const all = reportJson(dir).repositories[0];
  assert(all.rules && all.cleanup && all.docs && all.uncommitted, 'default is all');
  const docsOnly = reportJson(dir, ['--only', 'docs']).repositories[0];
  assert(docsOnly.docs && !docsOnly.rules && !docsOnly.cleanup, 'only docs');
  for (const bad of ['nope', 'work,nope', '', 'work,']) {
    const r = runKit(['check', dir, '--only', bad]);
    assert(r.status !== 0, `expected non-zero for ${JSON.stringify(bad)}`);
    assertIncludes(r.stderr, 'Unknown column', 'usage error');
  }
  assert(runKit(['check', dir, '--only']).status !== 0, 'missing value');
});

check('--only work keeps the per-repository content of the work column', () => {
  const dir = makeRepo(path.join(tempDir('workonly'), 'repo'));
  write(dir, 'wip.txt');
  const md = report(dir, ['--only', 'work']);
  assertIncludes(md, '### Uncommitted changes (1 files', 'work section');
  assertNotIncludes(md, '### Rules', 'no rules section');
  assertNotIncludes(md, '### Cleanup', 'no cleanup section');
  const all = report(dir);
  assertIncludes(all, '### Uncommitted changes', 'work present with all');
  assertIncludes(all, '### Rules (', 'rules present with all');
});

check('workspace summary has columns for the selected columns and lists clean repositories', () => {
  const ws = tempDir('summary-cols');
  const dirty = conformingRepo('unused');
  fs.renameSync(dirty, path.join(ws, 'conforming'));
  makeRepo(path.join(ws, 'gappy'));
  const all = report(ws, ['--summary']);
  assertIncludes(
    all,
    '| Repository | Uncommitted | Oldest change | Stashes | Worktrees | Unmerged branches | Ahead of upstream | Rules to look at | Cleanup candidates | Docs to look at | Versions to look at |',
    'all headers',
  );
  assertIncludes(all, '| gappy |', 'gappy row');
  assertIncludes(all, 'Clean: conforming', 'clean list');
  const rulesOnly = report(ws, ['--summary', '--only', 'rules']);
  assertIncludes(rulesOnly, '| Repository | Rules to look at |', 'rules-only header');
  assertNotIncludes(rulesOnly, 'Cleanup candidates', 'no cleanup column');
  const cleanupOnly = report(ws, ['--summary', '--only', 'cleanup']);
  assertIncludes(cleanupOnly, 'Clean: conforming, gappy', 'both clean for cleanup');
  assertIncludes(cleanupOnly, 'No findings.', 'no findings line');
});

check('a failing repository still gets rules and cleanup keys', () => {
  const ws = tempDir('brokencols');
  fs.mkdirSync(path.join(ws, 'broken', '.git'), { recursive: true });
  makeRepo(path.join(ws, 'good'));
  const json = JSON.parse(runKit(['check', ws, '--json']).stdout);
  const broken = json.repositories.find((r) => r.name === 'broken');
  assert(
    Array.isArray(broken.rules) &&
      broken.cleanup &&
      broken.docs &&
      Array.isArray(broken.docs.brokenLinks),
    'keys present',
  );
  assert(
    json.repositories.find((r) => r.name === 'good').rules.length > 0,
    'good repository still has rules',
  );
});

check('all columns leave the repository byte-identical', () => {
  const root = tempDir('ro-all');
  const dir = conformingRepo('ro-all-inner');
  fs.renameSync(path.dirname(dir), path.join(root, 'ws'));
  const repo = path.join(root, 'ws', 'repo');
  git(repo, 'branch', 'feat/merged');
  git(repo, 'checkout', '-q', '-b', 'feat/squashed');
  commit(repo, 'feat: squashed later');
  squashMerge(repo, 'feat/squashed');
  write(
    repo,
    'docs/x.md',
    'See [gone](missing.md), `src/none.ts` and `pnpm nothing`. Set `SOME_UNKNOWN_VAR`.\n',
  );
  write(repo, 'src/env.js', 'module.exports = process.env.UNDOCUMENTED_THING;\n');
  git(repo, 'add', 'docs/x.md', 'src/env.js');
  git(repo, 'worktree', 'add', '-q', '-b', 'feat/wt', path.join(root, 'wt'));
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
  const before = tree(repo);
  assertIncludes(
    report(repo, ['--only', 'docs']),
    '### Documents against code',
    'docs section is produced',
  );
  report(repo);
  report(path.join(root, 'ws'), ['--json']);
  assertEq(tree(repo), before, 'every file including .git has the same size and mtime');
});

// --- remote rules -----------------------------------------------------------

const REPO_SETTINGS = {
  nameWithOwner: 'acme/demo',
  visibility: 'PUBLIC',
  deleteBranchOnMerge: true,
  defaultBranchRef: { name: 'trunk' },
  autoMergeAllowed: true,
  squashMergeAllowed: true,
  mergeCommitAllowed: false,
  rebaseMergeAllowed: false,
};

/**
 * A fake `gh` on PATH: `repo view` prints `settings`; `api .../protection` prints `protection`,
 * or fails with `HTTP <protectionStatus>` when that is given, and records that path; `api repos/<name>`
 * prints `allow_auto_merge`.
 */
function fakeGh(settings, { protection = {}, protectionStatus = null } = {}) {
  const bin = tempDir('ghbin');
  const { autoMergeAllowed, ...view } = settings;
  write(bin, 'repo.json', JSON.stringify(view));
  write(bin, 'rest.json', JSON.stringify({ allow_auto_merge: autoMergeAllowed }));
  write(bin, 'protection.json', JSON.stringify(protection));
  const api = protectionStatus
    ? `echo "gh: Not Found (HTTP ${protectionStatus})" >&2; exit 1`
    : `cat "${bin}/protection.json"; exit 0`;
  const file = write(
    bin,
    'gh',
    [
      '#!/bin/sh',
      'if [ "$1" = "--version" ]; then echo "gh version 2.0.0"; exit 0; fi',
      `if [ "$1" = "repo" ]; then cat "${bin}/repo.json"; exit 0; fi`,
      `if [ "$1" = "api" ] && [ "\${2%/protection}" = "$2" ]; then cat "${bin}/rest.json"; exit 0; fi`,
      `if [ "$1" = "api" ]; then echo "$2" > "${bin}/api-path"; ${api}; fi`,
      'exit 1',
      '',
    ].join('\n'),
  );
  fs.chmodSync(file, 0o755);
  return { bin, env: { PATH: `${bin}${path.delimiter}${process.env.PATH}` } };
}

function remoteRulesOf(dir, gh) {
  const r = runKit(['check', dir, '--json', '--only', 'rules', '--remote'], { env: gh.env });
  assertEq(r.status, 0, `exit status\n      stderr: ${r.stderr}`);
  const map = {};
  for (const x of JSON.parse(r.stdout).repositories[0].rules) map[x.id] = x;
  return map;
}

check(
  '--remote: squash only, verify required and auto-merge on are ok, on any default branch',
  () => {
    const dir = conformingRepo('remote-ok');
    const gh = fakeGh(REPO_SETTINGS, {
      protection: {
        required_status_checks: { contexts: ['verify'], checks: [{ context: 'verify' }] },
      },
    });
    const rules = remoteRulesOf(dir, gh);
    for (const id of [
      'delete-branch-on-merge',
      'merge-method',
      'main-protection',
      'required-checks',
      'auto-merge',
    ])
      expectState(rules, id, 'ok');
    expectState(rules, 'main-protection', 'ok', 'trunk is protected');
    assertEq(
      fs.readFileSync(path.join(gh.bin, 'api-path'), 'utf8').trim(),
      'repos/acme/demo/branches/trunk/protection',
      'protection is read for the default branch the remote reports',
    );
  },
);

check('--remote: other merge methods and a check other than verify are different', () => {
  const dir = conformingRepo('remote-diff');
  const gh = fakeGh(
    { ...REPO_SETTINGS, mergeCommitAllowed: true },
    { protection: { required_status_checks: { contexts: ['build'] } } },
  );
  const rules = remoteRulesOf(dir, gh);
  expectState(rules, 'merge-method', 'different', 'squash, merge commit allowed');
  expectState(rules, 'required-checks', 'different', 'requires build, not verify');
  expectState(rules, 'auto-merge', 'ok');
});

check('--remote: auto-merge on with no required check is different, off is different', () => {
  const dir = conformingRepo('remote-auto');
  expectState(
    remoteRulesOf(dir, fakeGh(REPO_SETTINGS, { protection: {} })),
    'auto-merge',
    'different',
    'merges at once',
  );
  const off = remoteRulesOf(
    dir,
    fakeGh(
      { ...REPO_SETTINGS, autoMergeAllowed: false },
      { protection: { required_status_checks: { contexts: ['verify'] } } },
    ),
  );
  expectState(off, 'auto-merge', 'different', 'off');
  expectState(off, 'required-checks', 'ok');
});

check('--remote: no protection is missing; protection not on the plan makes the rest n/a', () => {
  const dir = conformingRepo('remote-none');
  const none = remoteRulesOf(dir, fakeGh(REPO_SETTINGS, { protectionStatus: 404 }));
  expectState(none, 'main-protection', 'missing');
  expectState(none, 'required-checks', 'missing', 'no protection');
  expectState(none, 'auto-merge', 'different', 'merges at once');
  const plan = remoteRulesOf(
    dir,
    fakeGh({ ...REPO_SETTINGS, visibility: 'PRIVATE' }, { protectionStatus: 403 }),
  );
  expectState(plan, 'main-protection', 'n/a');
  expectState(plan, 'required-checks', 'n/a');
  expectState(plan, 'auto-merge', 'n/a');
});

// --- cleanup ----------------------------------------------------------------

for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });

console.log(`\nColumn tests: ${passed} passed, ${failed} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f.name}\n      ${f.message}`);
  process.exit(1);
}
