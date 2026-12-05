/**
 * `kit record`: a DRAFT report of a repository's current version combination,
 * for a person to review and submit as a record. It never sends anything and
 * never writes a file.
 *
 * Privacy is the point: the output carries no repository name, no directory or
 * file path, no remote URL, no user or host name, and no private package.
 */

const os = require('node:os');
const path = require('node:path');
const { buildContext, findGitTopLevel } = require('./check');
const { prepare, loadStacks, applicableStacks } = require('./check-versions');

const STEPS = ['install', 'lint', 'typecheck', 'test', 'build', 'run'];
const PLATFORMS = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };

// os.release() is the kernel version. On macOS the product version is what a
// reader recognises, so ask the system for it and fall back to the kernel.
function osName() {
  if (process.platform === 'darwin') {
    try {
      const { execFileSync } = require('node:child_process');
      const version = execFileSync('/usr/bin/sw_vers', ['-productVersion'], {
        encoding: 'utf8',
        timeout: 5000,
      }).trim();
      if (/^\d+(\.\d+)*$/.test(version)) return `macOS ${version}`;
    } catch {
      // fall through
    }
    return `Darwin ${os.release()}`;
  }
  return `${PLATFORMS[process.platform] || process.platform} ${os.release()}`;
}
// Declared versions that point at a path, a git remote, a URL or another name.
const NON_REGISTRY =
  /^(?:workspace|file|link|portal|patch|git|git\+[a-z]+|github|gitlab|bitbucket|gist|http|https|ssh|npm|catalog):|:\/\/|^git@|^[\w.-]+\/[\w.-]+$/;

/** Parses `--passed install,lint`; throws a usage error for unknown names. */
function parsePassed(value) {
  const names = String(value === undefined ? '' : value)
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean);
  const bad = names.filter((n) => !STEPS.includes(n));
  if (!names.length || bad.length) {
    throw new Error(
      `Unknown step for --passed: ${bad.length ? bad.map((n) => JSON.stringify(n)).join(', ') : '(empty)'}. Use a comma-separated subset of ${STEPS.join(',')}.`,
    );
  }
  return new Set(names);
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function collectDraft(directory, passedSet, options = {}) {
  const scanned = path.resolve(directory || '.');
  const top = findGitTopLevel(scanned);
  if (!top) throw new Error(`Not inside a git repository: ${scanned}`);
  const notes = [];
  const ctx = buildContext(top, notes, options);
  ctx.options = options;
  const state = prepare(ctx, notes);

  // Names that identify this repository's own packages must never be listed.
  const own = new Set(state.manifests.map((m) => m.data.name).filter((n) => typeof n === 'string'));
  const seen = new Set();
  const packages = [];
  let omitted = 0;
  for (const entry of state.entries) {
    if (own.has(entry.name) || NON_REGISTRY.test(entry.declared)) continue;
    if (entry.found && entry.found.pkg.private === true) continue;
    // A package that is not installed cannot be shown to be public, and its
    // exact version is unknown, so it is left out.
    if (entry.installed === null) {
      omitted++;
      continue;
    }
    const version = entry.installed;
    const key = `${entry.name}\0${version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    packages.push({ name: entry.name, version });
  }
  packages.sort((a, b) => compareText(a.name, b.name) || compareText(a.version, b.version));

  const runtime = {};
  const { node, packageManager, packageManagerVersion } = state.combination.runtime;
  if (node) runtime.node = node;
  if (packageManager && packageManagerVersion) runtime[packageManager] = packageManagerVersion;

  const stacks = applicableStacks(loadStacks(options, []), state.manifests).map((s) => s.stack);
  const verification = {};
  for (const step of STEPS) verification[step] = passedSet.has(step) ? 'passed' : 'not run';
  return {
    stack: stacks,
    runtime,
    packages,
    environment: { os: osName(), arch: process.arch },
    omitted,
    verification,
  };
}

function renderRecordMarkdown(draft) {
  const out = [
    '### Stack',
    '',
    draft.stack.length ? draft.stack.join(', ') : 'not in the records yet',
    '',
  ];
  out.push(
    '### Set up with',
    '',
    '(what created the project: a generator and its version, a kit command, or "by hand")',
    '',
  );
  out.push('### Runtime', '');
  const runtime = Object.entries(draft.runtime);
  if (runtime.length) for (const [name, version] of runtime) out.push(`- ${name}: ${version}`);
  else out.push('- (none found)');
  out.push('', '### Packages', '');
  if (draft.packages.length) for (const p of draft.packages) out.push(`- ${p.name}: ${p.version}`);
  else out.push('- (none found)');
  if (draft.omitted)
    out.push(
      '',
      `(${draft.omitted} declared ${draft.omitted === 1 ? 'package is' : 'packages are'} not installed and left out. Install dependencies first for a complete draft.)`,
    );
  out.push(
    '',
    '### Environment',
    '',
    `- os: ${draft.environment.os}`,
    `- arch: ${draft.environment.arch}`,
    '',
  );
  out.push('### Verification', '');
  for (const [step, state] of Object.entries(draft.verification)) out.push(`- ${step}: ${state}`);
  out.push('', '### Measurements', '', '(optional)', '', '### Notes', '', '');
  return out.join('\n');
}

function renderRecordJson(draft) {
  const packages = {};
  for (const p of draft.packages) packages[p.name] = p.version;
  const { omitted, ...rest } = draft;
  return JSON.stringify({ ...rest, packages, omittedNotInstalled: omitted }, null, 2) + '\n';
}

module.exports = { STEPS, parsePassed, collectDraft, renderRecordMarkdown, renderRecordJson };
