#!/usr/bin/env node
/**
 * Tests for `kit check`: builds throwaway repositories with real git in temp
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

function touch(dir, file, isoLocal) {
  const t = new Date(isoLocal);
  fs.utimesSync(path.join(dir, file), t, t);
}

/** Creates a repository with one commit containing the given files. */
function makeRepo(dir, files = { 'README.md': 'hello\n' }) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'initial');
  return dir;
}

function report(dir, extra = []) {
  // These tests cover the work column; tests/check-columns.js covers rules and cleanup.
  const r = runKit(['check', dir, '--only', 'work', ...extra]);
  assertEq(r.status, 0, `exit status\n      stderr: ${r.stderr}`);
  return r.stdout;
}

function reportJson(dir, extra = []) {
  return JSON.parse(report(dir, ['--json', ...extra]));
}

// --- tests ------------------------------------------------------------------

console.log('\nA. Single repository');

check('clean repository reports nothing unfinished', () => {
  const dir = makeRepo(path.join(tempDir('clean'), 'repo'));
  const out = report(dir);
  assertIncludes(out, '# Check report', 'header');
  assertIncludes(out, '1 repository, 0 with findings.', 'summary');
  assertIncludes(out, 'Nothing unfinished.', 'nothing line');
  const json = reportJson(dir);
  assertEq(json.repositories[0].unfinished, false, 'unfinished flag');
});

check('no upstream: says so and gives no ahead/behind numbers', () => {
  const dir = makeRepo(path.join(tempDir('noup'), 'repo'));
  write(dir, 'a.txt');
  const out = report(dir);
  assertIncludes(out, 'no upstream', 'no upstream text');
  assert(
    !/ahead \d/.test(out.split('\n').find((l) => l.startsWith('- Branch')) || ''),
    'no ahead numbers on branch line',
  );
  const branch = reportJson(dir).repositories[0].branch;
  assertEq(branch.upstream, null, 'upstream null');
  assertEq(branch.ahead, null, 'ahead null');
  assertEq(branch.behind, null, 'behind null');
});

check('uncommitted changes are grouped by date and location with kinds', () => {
  const dir = makeRepo(path.join(tempDir('dirty'), 'repo'), {
    'README.md': 'hello\n',
    'src/app/a.js': 'a\n',
    'src/app/b.js': 'b\n',
    'src/app/gone.js': 'gone\n',
    'old name.txt': 'rename me, with enough content to be detected\n',
  });
  write(dir, 'README.md', 'changed\n');
  write(dir, 'src/app/a.js', 'changed\n');
  fs.unlinkSync(path.join(dir, 'src/app/gone.js'));
  git(dir, 'mv', 'old name.txt', 'new name.txt');
  write(dir, 'src/app/deep/new.js', 'n\n');
  write(dir, 'notes/todo.md', 'todo\n');
  touch(dir, 'README.md', '2026-11-30T10:00:00');
  touch(dir, 'src/app/a.js', '2026-11-30T11:00:00');
  touch(dir, 'src/app/deep/new.js', '2026-11-30T12:00:00');
  touch(dir, 'new name.txt', '2026-12-02T09:00:00');
  touch(dir, 'notes/todo.md', '2026-12-02T09:00:00');

  const repo = reportJson(dir).repositories[0];
  assertEq(repo.unfinished, true, 'unfinished');
  const u = repo.uncommitted;
  assertEq(u.total, 6, 'total files');
  const find = (date, location) => u.groups.find((g) => g.date === date && g.location === location);
  const root = find('2026-11-30', '.');
  assert(root && root.files === 1 && root.kinds.modified === 1, 'root modified README');
  const app = find('2026-11-30', 'src/app');
  assert(
    app && app.files === 2,
    `src/app group should hold a.js and the deep file: ${JSON.stringify(app)}`,
  );
  assertEq(app.kinds.modified, 1, 'src/app modified');
  assertEq(app.kinds.untracked, 1, 'src/app untracked');
  const renamed = find('2026-12-02', '.');
  assert(renamed && renamed.kinds.renamed === 1, 'renamed file grouped under its new path');
  assert(renamed.examples.includes('new name.txt'), 'name with space preserved');
  assert(find('2026-12-02', 'notes'), 'untracked notes group');
  const deleted = find('deleted', 'src/app');
  assert(deleted && deleted.kinds.deleted === 1, 'deleted group');
  assertEq(u.groups[0].date, '2026-11-30', 'oldest first');
  assertEq(u.groups[u.groups.length - 1].date, 'deleted', 'deleted group sorted last');
  assert(u.oldest && u.newest && u.oldest < u.newest, 'oldest/newest mtime');

  const md = report(dir);
  assertIncludes(
    md,
    '### Uncommitted changes (6 files, 2026-11-30 to 2026-12-02)',
    'markdown heading',
  );
  assertIncludes(md, '`new name.txt`', 'space file in markdown');
});

check('markdown escapes pipes in table cells', () => {
  const dir = makeRepo(path.join(tempDir('pipe'), 'repo'));
  write(dir, 'README.md', 'changed\n');
  git(dir, 'stash', 'push', '-q', '-m', 'left | right');
  assertIncludes(report(dir), 'left \\| right', 'escaped pipe');
});

check('stashes: named branch with message, and plain stash', () => {
  const dir = makeRepo(path.join(tempDir('stash'), 'repo'));
  git(dir, 'checkout', '-q', '-b', 'feat/x');
  write(dir, 'README.md', 'one\n');
  write(dir, 'extra.txt', 'untracked in stash\n');
  git(dir, 'stash', 'push', '-q', '--include-untracked', '-m', 'half done');
  write(dir, 'README.md', 'two\n');
  git(dir, 'stash', 'push', '-q');
  const stashes = reportJson(dir).repositories[0].stashes;
  assertEq(stashes.length, 2, 'two stashes');
  assertEq(stashes[0].ref, 'stash@{0}', 'newest ref');
  assertEq(stashes[0].branch, 'feat/x', 'plain stash branch');
  assert(stashes[0].message.includes('initial'), `plain stash message: ${stashes[0].message}`);
  assertEq(stashes[1].ref, 'stash@{1}', 'older ref');
  assertEq(stashes[1].branch, 'feat/x', 'named stash branch');
  assertEq(stashes[1].message, 'half done', 'named stash message');
  assertEq(stashes[1].files, 2, 'named stash file count includes untracked');
  assert(/^\d{4}-\d{2}-\d{2}T/.test(stashes[1].created), 'ISO creation date');
  assertIncludes(report(dir), '### Stashes (2)', 'markdown heading');
});

check('linked worktree with a dirty file is reported with merge state', () => {
  const root = tempDir('wt');
  const dir = makeRepo(path.join(root, 'repo'));
  const wt = path.join(root, 'wt-feature');
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/wt', wt);
  write(wt, 'dirty.txt');
  const repo = reportJson(dir).repositories[0];
  assertEq(repo.worktrees.length, 1, 'one linked worktree');
  const w = repo.worktrees[0];
  assertEq(w.path, wt, 'path');
  assertEq(w.branch, 'feat/wt', 'branch');
  assertEq(w.uncommitted, 1, 'uncommitted count');
  assertEq(w.merged, 'yes', 'branch at same commit as main is merged');
  assert(w.lastCommit, 'last commit date');
  assertEq(repo.unfinished, true, 'unfinished');
  assertIncludes(report(dir), '### Worktrees (1)', 'markdown heading');
});

check('worktree whose directory vanished is reported as missing/prunable', () => {
  const root = tempDir('wtgone');
  const dir = makeRepo(path.join(root, 'repo'));
  const wt = path.join(root, 'wt-gone');
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/gone', wt);
  fs.rmSync(wt, { recursive: true, force: true });
  const w = reportJson(dir).repositories[0].worktrees[0];
  assert(w.state === 'missing' || w.state === 'prunable', `state: ${w.state}`);
  assertEq(w.uncommitted, null, 'no uncommitted count');
});

check('unmerged branch has the right ahead count; merged branch is not listed', () => {
  const dir = makeRepo(path.join(tempDir('branches'), 'repo'));
  git(dir, 'branch', 'merged-one');
  git(dir, 'checkout', '-q', '-b', 'feat/ahead');
  write(dir, 'a.txt');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'first | pipe');
  write(dir, 'b.txt');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'second');
  git(dir, 'checkout', '-q', 'main');
  const repo = reportJson(dir).repositories[0];
  assertEq(repo.defaultBranch, 'main', 'default branch');
  const names = repo.unmergedBranches.map((b) => b.name);
  assertEq(names.join(','), 'feat/ahead', 'only the unmerged branch');
  assertEq(repo.unmergedBranches[0].ahead, 2, 'ahead count');
  assertEq(repo.unmergedBranches[0].upstream, 'none', 'no upstream');
  assertEq(repo.unfinished, true, 'unfinished');
  const md = report(dir);
  assertNotIncludes(md, 'merged-one', 'merged branch hidden');
  assertIncludes(md, '### Unmerged branches (1)', 'markdown heading');
});

check('upstream: ahead/behind, and gone upstream', () => {
  const root = tempDir('upstream');
  const bare = path.join(root, 'origin.git');
  fs.mkdirSync(bare);
  git(bare, 'init', '-q', '--bare');
  const dir = makeRepo(path.join(root, 'repo'));
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  write(dir, 'local.txt');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'local only');
  git(dir, 'checkout', '-q', '-b', 'topic');
  write(dir, 'topic.txt');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'topic');
  git(dir, 'push', '-q', '-u', 'origin', 'topic');
  git(dir, 'push', '-q', 'origin', '--delete', 'topic');
  git(dir, 'fetch', '-q', '--prune');
  git(dir, 'checkout', '-q', 'main');
  const repo = reportJson(dir).repositories[0];
  assertEq(repo.branch.upstream, 'origin/main', 'upstream name');
  assertEq(repo.branch.ahead, 1, 'ahead');
  assertEq(repo.branch.behind, 0, 'behind');
  assertEq(repo.unfinished, true, 'ahead counts as unfinished');
  assertEq(repo.unmergedBranches.find((b) => b.name === 'topic').upstream, 'gone', 'gone upstream');
  assertIncludes(report(dir), 'ahead 1, behind 0', 'markdown ahead/behind');
});

check('decision records near the uncommitted days are listed', () => {
  const dir = makeRepo(path.join(tempDir('decisions'), 'repo'), {
    'decisions/0001-old.md': 'old\n',
    'a.txt': 'a\n',
  });
  write(dir, 'a.txt', 'changed\n');
  write(dir, 'decisions/0003-foo.md', 'new\n');
  write(dir, 'node_modules/pkg/decisions/skip.md', 'skip\n');
  touch(dir, 'a.txt', '2026-12-02T10:00:00');
  touch(dir, 'decisions/0003-foo.md', '2026-12-02T12:00:00');
  touch(dir, 'decisions/0001-old.md', '2026-06-01T12:00:00');
  const records = reportJson(dir).repositories[0].decisionRecords.map((d) => d.path);
  assertEq(records.join(','), 'decisions/0003-foo.md', 'only the nearby record');
  assertIncludes(report(dir), '`decisions/0003-foo.md` (2026-12-02)', 'markdown line');
});

console.log('\nB. Workspace mode');

check('finds nested repos, skips node_modules and linked worktrees, lists clean repos', () => {
  const ws = tempDir('workspace');
  makeRepo(path.join(ws, 'group', 'deep-dirty'));
  write(path.join(ws, 'group', 'deep-dirty'), 'wip.txt');
  makeRepo(path.join(ws, 'clean-one'));
  makeRepo(path.join(ws, 'a', 'clean-two'));
  makeRepo(path.join(ws, 'node_modules', 'pkg-repo'));
  makeRepo(path.join(ws, '.hidden', 'hidden-repo'));
  const main = makeRepo(path.join(ws, 'wt-main'));
  git(main, 'worktree', 'add', '-q', '-b', 'feat/linked', path.join(ws, 'wt-linked'));

  const json = reportJson(ws);
  const names = json.repositories.map((r) => r.name).sort();
  assertEq(
    names.join(','),
    ['a/clean-two', 'clean-one', 'group/deep-dirty', 'wt-main'].join(','),
    'discovered repositories',
  );
  assert(
    json.repositories.every((r) => typeof r.unfinished === 'boolean'),
    'unfinished booleans',
  );

  const md = report(ws);
  assertIncludes(md, '4 repositories, 2 with findings.', 'summary counts');
  assertIncludes(md, '## group/deep-dirty', 'dirty repo section');
  assertIncludes(md, '## wt-main', 'worktree main section');
  assertNotIncludes(md, '## clean-one', 'clean repo has no section');
  assertIncludes(md, 'Clean: a/clean-two, clean-one', 'clean line');
  assertNotIncludes(md, '## wt-linked', 'linked worktree not scanned as repository');
});

check('workspace with nothing unfinished prints the header and Nothing unfinished.', () => {
  const ws = tempDir('wsclean');
  makeRepo(path.join(ws, 'one'));
  const md = report(ws);
  assertIncludes(md, '1 repository, 0 with findings.', 'summary');
  assertIncludes(md, 'Nothing unfinished.', 'nothing line');
});

console.log('\nC. CLI behavior');

check('--json prints only JSON and matches the report', () => {
  const dir = makeRepo(path.join(tempDir('json'), 'repo'));
  write(dir, 'a.txt');
  const r = runKit(['check', dir, '--json']);
  assertEq(r.status, 0, 'exit status');
  const json = JSON.parse(r.stdout);
  assertEq(json.scanned, dir, 'scanned path');
  assert(!Number.isNaN(Date.parse(json.generatedAt)), 'generatedAt');
  assertEq(json.repositories.length, 1, 'one repository');
  assertEq(json.repositories[0].unfinished, true, 'unfinished');
  assertEq(json.repositories[0].uncommitted.total, 1, 'total');
  assertEq(r.stderr, '', 'nothing on stderr');
});

check('defaults to the current directory', () => {
  const dir = makeRepo(path.join(tempDir('cwd'), 'repo'));
  write(dir, 'wip.txt');
  const r = runKit(['check'], { cwd: dir });
  assertEq(r.status, 0, 'exit status');
  assertIncludes(r.stdout, '## repo', 'single-repo heading uses the folder name');
});

check('a subdirectory of a repository reports that repository', () => {
  const dir = makeRepo(path.join(tempDir('sub'), 'repo'), { 'src/a.txt': 'a\n' });
  write(dir, 'wip.txt');
  const json = reportJson(path.join(dir, 'src'));
  assertEq(json.repositories.length, 1, 'one repository');
  assertEq(json.repositories[0].path, dir, 'top level');
});

check('a non-existent directory exits non-zero', () => {
  const r = runKit(['check', path.join(os.tmpdir(), 'kit-check-does-not-exist-xyz')]);
  assert(r.status !== 0, 'expected non-zero exit');
  assertIncludes(r.stderr, 'does not exist', 'error message');
});

check('unknown option exits non-zero', () => {
  const r = runKit(['check', '--bogus']);
  assert(r.status !== 0, 'expected non-zero exit');
});

check('a broken repository does not abort the report', () => {
  const ws = tempDir('broken');
  makeRepo(path.join(ws, 'good'));
  write(path.join(ws, 'good'), 'wip.txt');
  fs.mkdirSync(path.join(ws, 'broken', '.git'), { recursive: true });
  const r = runKit(['check', ws, '--json']);
  assertEq(r.status, 0, 'exit status');
  const json = JSON.parse(r.stdout);
  assertEq(json.repositories.length, 2, 'both repositories');
  assert(
    json.repositories.find((x) => x.name === 'broken').notes.length > 0,
    'broken repo has notes',
  );
  assertEq(
    json.repositories.find((x) => x.name === 'good').unfinished,
    true,
    'good repo still reported',
  );
});

check('--remote without gh on PATH adds a note and continues', () => {
  const dir = makeRepo(path.join(tempDir('remote'), 'repo'));
  write(dir, 'wip.txt');
  const gitDir = path.dirname(execFileSync('which', ['git'], { encoding: 'utf8' }).trim());
  const out = execFileSync(process.execPath, [KIT, 'check', dir, '--json', '--remote'], {
    env: { ...GIT_ENV, PATH: [path.dirname(process.execPath), gitDir].join(path.delimiter) },
    encoding: 'utf8',
  });
  const repo = JSON.parse(out).repositories[0];
  assertEq(repo.unfinished, true, 'still reported');
  if (fs.existsSync(path.join(gitDir, 'gh'))) return; // gh shares a directory with git here; cannot hide it
  assert(
    repo.notes.some((n) => n.startsWith('pull requests:')),
    `pull request note: ${JSON.stringify(repo.notes)}`,
  );
});

check('running the command leaves status and stash list byte-identical', () => {
  const ws = tempDir('readonly');
  const dir = makeRepo(path.join(ws, 'repo'), { 'a.txt': 'a\n' });
  write(dir, 'a.txt', 'changed\n');
  write(dir, 'new file.txt');
  git(dir, 'stash', 'push', '-q', '--include-untracked', '-m', 'saved');
  write(dir, 'b.txt');
  git(dir, 'worktree', 'add', '-q', '-b', 'feat/ro', path.join(ws, 'repo-wt'));
  write(path.join(ws, 'repo-wt'), 'dirty.txt');
  const snapshot = () =>
    [dir, path.join(ws, 'repo-wt')]
      .map((d) => git(d, 'status', '--porcelain') + '\0' + git(d, 'stash', 'list'))
      .join('\n');
  const before = snapshot();
  const gitFiles = () => fs.readdirSync(path.join(dir, '.git')).sort().join(',');
  const filesBefore = gitFiles();
  report(ws);
  report(dir, ['--json']);
  runKit(['check', ws]);
  runKit(['check', dir, '--json']);
  assertEq(snapshot(), before, 'status and stash list unchanged');
  assertEq(gitFiles(), filesBefore, '.git top-level entries unchanged');
});

check('--summary prints one row per unfinished repository and no detail sections', () => {
  const ws = tempDir('summary');
  const dirty = path.join(ws, 'dirty');
  makeRepo(dirty);
  write(dirty, 'new.txt');
  makeRepo(path.join(ws, 'clean'));
  const out = report(ws, ['--summary']);
  assertIncludes(out, '| Repository | Uncommitted |', 'summary header');
  assertIncludes(out, '| dirty | 1 |', 'summary row');
  assertIncludes(out, 'Clean: clean', 'clean line');
  assertNotIncludes(out, '## dirty', 'no detail section');
  assertIncludes(report(ws), '## dirty', 'full report keeps the detail section');
});

check('a repository with no commits is reported without a failure note', () => {
  const ws = tempDir('empty');
  const dir = path.join(ws, 'empty');
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  write(dir, 'a.txt');
  const out = report(ws);
  assertIncludes(out, '## empty', 'section shown');
  assertNotIncludes(out, 'fatal', 'no git failure text');
});

// --- cleanup and summary ----------------------------------------------------

for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });

console.log(`\nCheck tests: ${passed} passed, ${failed} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f.name}\n      ${f.message}`);
  process.exit(1);
}
