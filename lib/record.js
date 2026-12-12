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
const ISSUES_URL = 'https://github.com/ThreeLightStudio/threelight-kit/issues/new';
// GitHub rejects a request line much longer than this.
const MAX_URL_LENGTH = 7000;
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

/**
 * `--replaces <id> --reason <text>`: the reporter proposes that this
 * combination replaces a record. Only the maintainer marks a record
 * superseded; the draft carries the proposal and its factual reason.
 */
function replacesOf(options, stacks) {
  if (!options.replaces && !options.reason) return null;
  if (!options.replaces) throw new Error('--reason goes with --replaces <record id>.');
  if (!options.reason)
    throw new Error(
      '--replaces needs --reason: a fact someone can check, such as an advisory id, a failed step and its error, or an end-of-support date.',
    );
  const known = stacks.some((s) => (s.records || []).some((r) => r.id === options.replaces));
  if (!known) throw new Error(`No verified record has the id "${options.replaces}".`);
  return { id: options.replaces, reason: options.reason };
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

  const allStacks = loadStacks(options, []);
  const applicable = applicableStacks(allStacks, state.manifests);
  const replaces = replacesOf(options, allStacks);
  const stacks = applicable.map((s) => s.stack);

  // A record names the packages that define its stack. When the project matches
  // a stack, the draft lists those and only names the rest, so that a report is
  // a combination and not a dependency list. With no match nothing is known
  // about what matters, and everything is listed.
  const defining = new Set();
  for (const stack of applicable)
    for (const record of stack.records || [])
      for (const name of Object.keys(record.packages || {})) defining.add(name);
  const narrow = defining.size > 0 && !options.all;
  const listed = narrow ? packages.filter((p) => defining.has(p.name)) : packages;
  const leftOut = narrow
    ? [...new Set(packages.filter((p) => !defining.has(p.name)).map((p) => p.name))]
    : [];

  const runtime = {};
  const { node, packageManager, packageManagerVersion } = state.combination.runtime;
  // A record holds the version that ran, not the one the project asks for: a pin
  // can be a range, and a pinned version is not always the one in use. The Node
  // running this command is reported, and the draft says what the project asks.
  const nodeFromRunning = !node;
  const nodeDeclared = node || null;
  runtime.node = process.versions.node;
  if (packageManager && packageManagerVersion) runtime[packageManager] = packageManagerVersion;

  const verification = {};
  for (const step of STEPS) verification[step] = passedSet.has(step) ? 'passed' : 'not run';
  return {
    stack: stacks,
    usedFor: options.usedFor || '',
    setup: options.setup || '',
    runtime,
    nodeFromRunning,
    nodeDeclared,
    packages: listed,
    leftOut,
    environment: { os: osName(), arch: process.arch },
    replaces,
    omitted,
    verification,
  };
}

/** The text of each field of the "Verified combination" form, by field id. */
function fields(draft) {
  const runtime = Object.entries(draft.runtime).map(([name, version]) => `- ${name}: ${version}`);
  const packages = draft.packages.length
    ? draft.packages.map((p) => `- ${p.name}: ${p.version}`)
    : ['- (none found)'];
  const notes = [];
  if (draft.nodeFromRunning)
    notes.push(
      'Node is not pinned in the project. The version above is the one that ran `kit record`.',
    );
  else if (draft.nodeDeclared !== draft.runtime.node)
    notes.push(
      `The project asks for Node ${draft.nodeDeclared}. The version above is the one that ran \`kit record\`.`,
    );
  return {
    stack: draft.stack.length ? draft.stack.join(', ') : 'not in the records yet',
    'used-for': draft.usedFor,
    setup: draft.setup,
    runtime: runtime.join('\n'),
    packages: packages.join('\n'),
    environment: `- os: ${draft.environment.os}\n- arch: ${draft.environment.arch}`,
    verification: Object.entries(draft.verification)
      .map(([step, state]) => `- ${step}: ${state}`)
      .join('\n'),
    replaces: draft.replaces ? `${draft.replaces.id}: ${draft.replaces.reason}` : '',
    notes: notes.join('\n'),
  };
}

function renderRecordMarkdown(draft) {
  const f = fields(draft);
  const out = ['### Stack', '', f.stack, ''];
  out.push(
    '### Used for',
    '',
    f['used-for'] ||
      '(optional: the kind of thing built, such as web app, CLI, library, browser extension)',
    '',
  );
  out.push(
    '### Set up with',
    '',
    f.setup ||
      '(what created the project: a generator and its version, a kit command, or "by hand")',
    '',
  );
  out.push('### Runtime', '', f.runtime, '', '### Packages', '', f.packages);
  if (draft.leftOut.length)
    out.push(
      '',
      `(${draft.leftOut.length} ${draft.leftOut.length === 1 ? 'package' : 'packages'} no record of this stack names left out: ${draft.leftOut.join(', ')}. \`--all\` lists them.)`,
    );
  if (draft.omitted)
    out.push(
      '',
      `(${draft.omitted} declared ${draft.omitted === 1 ? 'package is' : 'packages are'} not installed and left out. Install dependencies first for a complete draft.)`,
    );
  out.push('', '### Environment', '', f.environment, '');
  out.push('### Verification', '', f.verification);
  out.push('', '### Measurements', '', '(optional)', '');
  if (f.replaces) out.push('### Replaces', '', f.replaces, '');
  out.push('### Notes', '', f.notes);
  if (f.notes) out.push('');
  return out.join('\n');
}

/**
 * The address of a new Issue with the form already filled in. Nothing is sent:
 * the person opens it, reads it, and submits it themselves.
 */
function renderRecordUrl(draft) {
  const f = fields(draft);
  const params = new URLSearchParams({
    template: 'verified-combination.yml',
    title: `Verified combination: ${f.stack}`,
  });
  for (const [id, text] of Object.entries(f)) if (text) params.set(id, text);
  // GitHub reads `%20` as a space everywhere; `+` is not as safe in a form field.
  const url = `${ISSUES_URL}?${String(params).replace(/\+/g, '%20')}`;
  if (url.length > MAX_URL_LENGTH)
    throw new Error(
      'The draft is too long for a link. Print it without --url and paste it into the form.',
    );
  return url + '\n';
}

function renderRecordJson(draft) {
  const packages = {};
  for (const p of draft.packages) packages[p.name] = p.version;
  const { omitted, leftOut, ...rest } = draft;
  return (
    JSON.stringify(
      { ...rest, packages, packagesLeftOut: leftOut, omittedNotInstalled: omitted },
      null,
      2,
    ) + '\n'
  );
}

module.exports = {
  STEPS,
  parsePassed,
  collectDraft,
  renderRecordMarkdown,
  renderRecordJson,
  renderRecordUrl,
};
