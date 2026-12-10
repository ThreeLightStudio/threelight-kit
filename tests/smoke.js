#!/usr/bin/env node
/**
 * ThreeLight Kit CLI smoke tests.
 *
 * Usage:
 *   node tests/smoke.js          Fast tier: command surface, error paths, and the full
 *                                init flow against a stubbed pnpm (no network, no installs).
 *   node tests/smoke.js --full   Also run the full tier: a real `kit init git`
 *                                with a real pnpm install + verify (network required).
 *   SMOKE_FULL=1 is accepted as an alias for --full.
 *
 * Every test runs in its own temp directory, cleaned up afterwards. The fast tier
 * puts a fake `pnpm` on PATH that records invocations to a log file and emulates
 * pnpm's behavior of failing on `run <missing-script>`, so the suite asserts file
 * copying, package.json merging, dependency resolution and command sequencing
 * without installing anything.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const KIT = path.resolve(__dirname, '..', 'kit');
const FULL = process.env.SMOKE_FULL === '1' || process.argv.includes('--full');

const MODULES = ['agents', 'design', 'git', 'quality', 'typescript'];

// --- tiny harness -----------------------------------------------------------

let passed = 0;
let failed = 0;
const failures = [];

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
      `${label}\n      expected to include: ${JSON.stringify(needle)}\n      actual: ${JSON.stringify(haystack.slice(0, 400))}`,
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

function assertFileExists(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`${label}: file does not exist: ${filePath}`);
  }
}

// --- helpers ----------------------------------------------------------------

function runKit(args, { cwd, env = process.env, timeout = 60000 } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [KIT, ...args], {
      cwd,
      env,
      encoding: 'utf8',
      timeout,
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

function makeTempProject(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `kit-smoke-${label}-`));
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

/**
 * Creates a directory holding a fake `pnpm` that logs its arguments to
 * $PNPM_LOG and emulates pnpm's real behavior of failing on
 * `run <missing-script>`. Returns env vars with the stub's bin dir on PATH.
 */
function stubbedEnv(logPath) {
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-smoke-pnpmstub-'));
  const stub = path.join(stubDir, 'pnpm');
  fs.writeFileSync(
    stub,
    `#!/usr/bin/env node
const fs = require('fs');
if (process.argv[2] === '--version') {
  let pm = '';
  try { pm = JSON.parse(fs.readFileSync('package.json', 'utf8')).packageManager || ''; } catch {}
  console.log(pm.replace(/^pnpm@/, '').split('+')[0]);
  process.exit(0);
}
const invocation = 'pnpm ' + process.argv.slice(2).join(' ');
if (process.env.PNPM_LOG) fs.appendFileSync(process.env.PNPM_LOG, invocation + '\\n');
console.log(invocation);
const [cmd, script] = process.argv.slice(2);
if (cmd === 'run' && script) {
  let pkg = {};
  try { pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')); } catch {}
  if (!((pkg.scripts || {})[script])) {
    console.error('[ERR_PNPM_NO_SCRIPT] Missing script: ' + script);
    process.exit(1);
  }
}
`,
  );
  fs.chmodSync(stub, 0o755);
  return {
    ...process.env,
    PNPM_LOG: logPath,
    PATH: `${stubDir}:${process.env.PATH}`,
    KIT_SMOKE_STUB_DIR: stubDir,
  };
}

function readPnpmLog(logPath) {
  if (!fs.existsSync(logPath)) return [];
  return fs.readFileSync(logPath, 'utf8').split('\n').filter(Boolean);
}

function cleanupDir(dir) {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}

// --- section A: command surface (no stub, no project state) -----------------

console.log('\nA. Command surface');

check('no args prints usage and exits 0', () => {
  const r = runKit([]);
  assertEq(r.status, 0, 'exit status');
  assertIncludes(r.stdout, 'Usage: kit', 'stdout');
  assertIncludes(r.stdout, 'init <module>', 'stdout');
  assertIncludes(r.stdout, 'list', 'stdout');
});

check('usage does not mention create or presets', () => {
  const r = runKit([]);
  assert(!/create|preset/i.test(r.stdout), 'usage mentions a removed concept');
});

check('unknown command prints usage and exits non-zero', () => {
  const r = runKit(['not-a-command']);
  assert(r.status !== 0, 'exit status must be non-zero');
  assertIncludes(r.stderr, 'Usage: kit', 'stderr');
});

check('create is gone: fails like an unknown command', () => {
  const r = runKit(['create', 'anything']);
  assert(r.status !== 0, 'exit status must be non-zero');
  assertIncludes(r.stderr, 'Usage: kit', 'stderr');
});

check('list shows exactly the five modules, no presets', () => {
  const r = runKit(['list']);
  assertEq(r.status, 0, 'exit status');
  assert(!r.stdout.includes('Presets'), 'no preset section');
  assertIncludes(r.stdout, 'Modules:', 'stdout');
  const names = r.stdout
    .split('\n')
    .filter((line) => line.startsWith('  '))
    .map((line) => line.trim().split(' ')[0])
    .sort();
  assertEq(names.join(','), MODULES.join(','), 'module names');
});

check('list declares requires for modules that have them', () => {
  const r = runKit(['list']);
  assertIncludes(r.stdout, 'git (requires: quality)', 'modules list');
});

check('init without target exits 1 with usage', () => {
  const r = runKit(['init']);
  assertEq(r.status, 1, 'exit status');
  assertIncludes(r.stderr, 'Usage: kit init', 'stderr');
});

check('init rejects a removed preset name', () => {
  const r = runKit(['init', 'react-vite']);
  assertEq(r.status, 1, 'exit status');
  assertIncludes(r.stderr, 'Unknown module: react-vite', 'stderr');
});

check('init with unknown target exits 1 and lists alternatives', () => {
  const r = runKit(['init', 'nope']);
  assertEq(r.status, 1, 'exit status');
  assertIncludes(r.stderr, 'Unknown module: nope', 'stderr');
  assertIncludes(r.stderr, 'Available modules:', 'stderr');
});

// --- section B: init flow with stubbed pnpm ---------------------------------

console.log('\nB. init flow (pnpm stubbed)');

check('init quality: copies files, merges snippet, preserves existing fields', () => {
  const dir = makeTempProject('quality');
  let stubDir = null;
  try {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify(
        {
          name: 'smoke-proj',
          private: true,
          scripts: { 'my:task': 'echo hi' },
          dependencies: { left: '1.0.0' },
        },
        null,
        2,
      ) + '\n',
    );
    const logPath = path.join(dir, 'pnpm-log.txt');
    const env = stubbedEnv(logPath);
    stubDir = env.KIT_SMOKE_STUB_DIR;

    const r = runKit(['init', 'quality'], { cwd: dir, env });
    assertEq(r.status, 0, `exit status (stderr: ${r.stderr.slice(0, 200)})`);
    assertIncludes(r.stdout, '✅', 'stdout');

    assertFileExists(path.join(dir, '.oxfmtrc.json'), 'quality files copied');
    assertFileExists(path.join(dir, '.oxlintrc.json'), 'quality files copied');

    const pkg = readJson(path.join(dir, 'package.json'));
    assertEq(pkg.name, 'smoke-proj', 'existing name preserved');
    assertEq(pkg.scripts['my:task'], 'echo hi', 'existing script preserved');
    assertEq(pkg.dependencies.left, '1.0.0', 'existing dependency preserved');
    assertEq(pkg.scripts.format, 'oxfmt --write .', 'quality script merged');
    assertIncludes(pkg.scripts.verify, 'format:check', 'verify chain merged');
    assertEq(pkg.devDependencies.oxfmt, '0.71.0', 'quality devDependency merged');
    assertEq(pkg.packageManager, 'pnpm@12.9.1', 'packageManager merged');

    assertEq(
      readPnpmLog(logPath).join('\n'),
      ['pnpm install --no-frozen-lockfile', 'pnpm run format', 'pnpm run verify'].join('\n'),
      'pnpm command sequence',
    );
  } finally {
    cleanupDir(dir);
    cleanupDir(stubDir);
  }
});

check('init typescript: bootstraps package.json and copies configs', () => {
  const dir = makeTempProject('ts');
  let stubDir = null;
  try {
    const logPath = path.join(dir, 'pnpm-log.txt');
    const env = stubbedEnv(logPath);
    stubDir = env.KIT_SMOKE_STUB_DIR;

    const r = runKit(['init', 'typescript'], { cwd: dir, env });
    assertEq(r.status, 0, `exit status (stderr: ${r.stderr.slice(0, 200)})`);

    const pkg = readJson(path.join(dir, 'package.json'));
    assertEq(pkg.name, path.basename(dir), 'bootstrapped name from directory');
    assertEq(pkg.private, true, 'bootstrapped as private');
    assertEq(pkg.devDependencies.typescript, '^5.9.2', 'typescript devDependency merged');

    assertFileExists(path.join(dir, 'tsconfig.json'), 'typescript files copied');
    assertFileExists(path.join(dir, 'vitest.config.ts'), 'typescript files copied');
    assertEq(
      readPnpmLog(logPath).join('\n'),
      'pnpm install --no-frozen-lockfile',
      'format/verify skipped, install still ran',
    );
    assertIncludes(r.stdout, '✅', 'stdout');
  } finally {
    cleanupDir(dir);
    cleanupDir(stubDir);
  }
});

check('init agents: docs-only module, no snippet fields merged', () => {
  const dir = makeTempProject('agents');
  let stubDir = null;
  try {
    const logPath = path.join(dir, 'pnpm-log.txt');
    const env = stubbedEnv(logPath);
    stubDir = env.KIT_SMOKE_STUB_DIR;

    const r = runKit(['init', 'agents'], { cwd: dir, env });
    assertEq(r.status, 0, `exit status (stderr: ${r.stderr.slice(0, 200)})`);

    assertFileExists(path.join(dir, 'AGENTS.md'), 'agents files copied');
    assertFileExists(path.join(dir, 'decisions', '0000-template.md'), 'nested files copied');

    const pkg = readJson(path.join(dir, 'package.json'));
    assertEq(pkg.private, true, 'package.json bootstrapped');
    assert(!pkg.scripts, 'no snippet, so no scripts merged');

    assertEq(
      readPnpmLog(logPath).join('\n'),
      'pnpm install --no-frozen-lockfile',
      'format/verify skipped, install still ran',
    );
    assertIncludes(r.stdout, '✅', 'stdout');
  } finally {
    cleanupDir(dir);
    cleanupDir(stubDir);
  }
});

check('init design twice: replaces the viewer, keeps the canvas the project owns', () => {
  const dir = makeTempProject('design');
  let stubDir = null;
  try {
    const env = stubbedEnv(path.join(dir, 'pnpm-log.txt'));
    stubDir = env.KIT_SMOKE_STUB_DIR;

    const first = runKit(['init', 'design'], { cwd: dir, env });
    assertEq(first.status, 0, `exit status (stderr: ${first.stderr.slice(0, 200)})`);
    assertIncludes(
      first.stdout,
      'install, format and verify skipped',
      'a files-only module installs nothing',
    );
    assert(!fs.existsSync(path.join(dir, 'pnpm-log.txt')), 'pnpm was not run');
    assertIncludes(first.stdout, 'copied: design/canvas.json', 'first run seeds the canvas');
    const canvasPath = path.join(dir, 'design', 'canvas.json');
    const viewerPath = path.join(dir, 'design', 'index.html');
    assertFileExists(canvasPath, 'empty canvas copied');
    assertFileExists(viewerPath, 'viewer copied');

    const owned = '{"format":1,"title":"Owned by the project"}\n';
    fs.writeFileSync(canvasPath, owned);
    fs.writeFileSync(viewerPath, 'stale viewer');

    const plan = runKit(['init', 'design', '--dry-run'], { cwd: dir });
    assertEq(plan.status, 0, 'dry run exit status');
    assert(!plan.stdout.includes('design/canvas.json'), 'dry run leaves the kept canvas out');
    assertIncludes(plan.stdout, 'design/index.html', 'dry run lists the viewer');

    const second = runKit(['init', 'design'], { cwd: dir, env });
    assertEq(second.status, 0, `exit status (stderr: ${second.stderr.slice(0, 200)})`);
    assertIncludes(second.stdout, 'kept: design/canvas.json', 'second run reports the kept canvas');
    assertEq(fs.readFileSync(canvasPath, 'utf8'), owned, 'canvas untouched');
    assert(fs.readFileSync(viewerPath, 'utf8') !== 'stale viewer', 'viewer replaced');
  } finally {
    cleanupDir(dir);
    cleanupDir(stubDir);
  }
});

check('init typescript --dry-run changes nothing and prints the plan', () => {
  const dir = makeTempProject('dry');
  try {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'dry', private: true }) + '\n',
    );
    const before = fs.readdirSync(dir).sort().join(',');
    const r = runKit(['init', 'typescript', '--dry-run'], { cwd: dir });
    assertEq(r.status, 0, `exit status (stderr: ${r.stderr.slice(0, 200)})`);
    assertIncludes(r.stdout, 'Dry run: init typescript', 'stdout');
    assertIncludes(r.stdout, 'Modules: typescript', 'stdout');
    assertIncludes(r.stdout, 'tsconfig.json', 'planned files');
    assertIncludes(r.stdout, 'No files, downloads, or project scripts were changed.', 'stdout');
    assertEq(fs.readdirSync(dir).sort().join(','), before, 'directory untouched');
  } finally {
    cleanupDir(dir);
  }
});

check('init git --dry-run lists dependency-first modules', () => {
  const dir = makeTempProject('drygit');
  try {
    const r = runKit(['init', 'git', '--dry-run'], { cwd: dir });
    assertEq(r.status, 0, `exit status (stderr: ${r.stderr.slice(0, 200)})`);
    assertIncludes(r.stdout, 'Modules: typescript, quality, git', 'stdout');
    assertIncludes(r.stdout, '.github/workflows/verify.yml', 'planned files');
    assertEq(fs.readdirSync(dir).length, 0, 'directory untouched');
  } finally {
    cleanupDir(dir);
  }
});

check('init without a pinned pnpm falls back to pnpm on PATH', () => {
  const dir = makeTempProject('nopin');
  let stubDir = null;
  try {
    const logPath = path.join(dir, 'pnpm-log.txt');
    const env = stubbedEnv(logPath);
    stubDir = env.KIT_SMOKE_STUB_DIR;
    const r = runKit(['init', 'agents'], { cwd: dir, env });
    assertEq(r.status, 0, `exit status (stderr: ${r.stderr.slice(0, 200)})`);
    assertIncludes(r.stdout, '$ pnpm install --no-frozen-lockfile', 'stdout');
  } finally {
    cleanupDir(dir);
    cleanupDir(stubDir);
  }
});

check('init git: resolves quality, places workflow where GitHub Actions expects it', () => {
  const dir = makeTempProject('gitdep');
  let stubDir = null;
  try {
    const env = stubbedEnv(path.join(dir, 'pnpm-log.txt'));
    stubDir = env.KIT_SMOKE_STUB_DIR;

    const r = runKit(['init', 'git'], { cwd: dir, env });
    assertEq(r.status, 0, `exit status (stderr: ${r.stderr.slice(0, 200)})`);
    assertIncludes(
      r.stdout,
      'Initializing git with modules: typescript, quality, git',
      'dependency-first resolution',
    );
    assertIncludes(r.stdout, '✅', 'stdout');
    assertFileExists(
      path.join(dir, '.github', 'workflows', 'verify.yml'),
      'git workflow at GitHub Actions path',
    );
    assertFileExists(path.join(dir, '.gitignore'), 'git .gitignore copied');
    assertFileExists(path.join(dir, '.oxlintrc.json'), 'quality files copied via dependency');
    assertEq(
      readPnpmLog(path.join(dir, 'pnpm-log.txt')).join('\n'),
      ['pnpm install --no-frozen-lockfile', 'pnpm run format', 'pnpm run verify'].join('\n'),
      'pnpm command sequence (quality scripts available)',
    );
  } finally {
    cleanupDir(dir);
    cleanupDir(stubDir);
  }
});

// --- section C: full tier (real install, opt-in) ----------------------------

if (FULL) {
  console.log('\nC. Full tier (real pnpm install + verify)');

  check('init git end to end: install, format, verify all pass', () => {
    const dir = makeTempProject('full');
    try {
      const r = runKit(['init', 'git'], { cwd: dir, timeout: 600000 });
      assertEq(
        r.status,
        0,
        `exit status\n      stdout tail: ${r.stdout.slice(-400)}\n      stderr tail: ${r.stderr.slice(-400)}`,
      );
      assertIncludes(r.stdout, '✅', 'stdout');
      assertFileExists(path.join(dir, 'node_modules', '.bin', 'oxlint'), 'oxlint installed');
      assertFileExists(path.join(dir, 'pnpm-lock.yaml'), 'lockfile created');
    } finally {
      cleanupDir(dir);
    }
  });

  check('init typescript end to end: skips format/verify when not provided', () => {
    const dir = makeTempProject('full-ts');
    try {
      const r = runKit(['init', 'typescript'], { cwd: dir, timeout: 300000 });
      assertEq(
        r.status,
        0,
        `exit status\n      stdout tail: ${r.stdout.slice(-400)}\n      stderr tail: ${r.stderr.slice(-400)}`,
      );
      assertIncludes(r.stdout, '✅', 'stdout');
      assertIncludes(r.stdout, 'skipping format', 'stdout');
      assertIncludes(r.stdout, 'skipping verify', 'stdout');
      assert(!r.stdout.includes('Running verify'), 'verify must not run');
      assertFileExists(path.join(dir, 'tsconfig.json'), 'typescript files copied');
    } finally {
      cleanupDir(dir);
    }
  });
} else {
  console.log('\nC. Full tier skipped (run with --full or SMOKE_FULL=1)');
}

// --- summary ----------------------------------------------------------------

console.log(`\nSmoke tests: ${passed} passed, ${failed} failed${FULL ? '' : ' (fast tier)'}`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) {
    console.log(`  ✗ ${f.name}\n      ${f.message}`);
  }
  process.exit(1);
}
