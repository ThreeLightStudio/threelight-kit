/**
 * Cleanup column of `kit check`: candidates only. Nothing is ever removed.
 *
 * Receives the shared context built in lib/check.js:
 * { repo, git, gitLines, guard, isAncestor, mergedInto, notes, branch, defaultBranch, sourceFiles,
 *   worktrees, files, readText, budgetHit, pkg }.
 */

const fs = require('node:fs');
const path = require('node:path');
const { collectRemovals, collectUnimported } = require('./check-remove');

const TEXT_EXTENSIONS = new Set([
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
  '.json',
  '.jsonc',
  '.yml',
  '.yaml',
  '.html',
  '.css',
  '.scss',
  '.vue',
  '.svelte',
  '.astro',
  '.toml',
]);
const DOC_EXTENSIONS = new Set(['.md', '.mdx']);
const LOCKFILES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
]);
const DEP_SECTIONS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];
// A test environment package is named in a comment or in the test config, not imported.
const TEST_ENVIRONMENTS = new Map([
  ['jsdom', 'jsdom'],
  ['happy-dom', 'happy-dom'],
  ['@edge-runtime/vm', 'edge-runtime'],
]);
const COLLAPSE_OVER = 10;
const MAX_DATES = 30;

// --- merged branches --------------------------------------------------------

function collectMergedBranches(ctx) {
  const { defaultBranch } = ctx;
  if (!defaultBranch) return [];
  return ctx.guard(
    ctx.notes,
    'merged branches',
    () => {
      const format = '%(refname:short)%00%(upstream:track)%00%(committerdate:short)';
      const lines = ctx.gitLines(ctx.repo, ['for-each-ref', `--format=${format}`, 'refs/heads']);
      const checkedOut = new Set(ctx.worktrees.map((w) => w.branch).filter(Boolean));
      if (ctx.branch.name && !ctx.branch.detached) checkedOut.add(ctx.branch.name);
      const result = [];
      for (const line of lines) {
        const [name, track, date] = line.split('\0');
        if (name === defaultBranch.name || name === defaultBranch.localName) continue;
        if (checkedOut.has(name)) continue;
        let merged = false;
        try {
          merged = ctx.mergedInto(ctx.repo, name, defaultBranch.name);
        } catch (error) {
          ctx.notes.push(`merged branches: ${name}: ${String(error.message).split('\n')[0]}`);
          continue;
        }
        if (!merged) continue;
        const entry = { name, lastCommit: date, upstreamGone: /gone/.test(track) };
        if (merged === 'squashed') entry.squashed = true;
        result.push(entry);
      }
      return result;
    },
    [],
  );
}

// --- worktrees --------------------------------------------------------------

function collectCleanupWorktrees(ctx) {
  const result = [];
  for (const w of ctx.worktrees) {
    if (w.state === 'prunable' || w.state === 'missing') {
      result.push({ path: w.path, branch: w.branch, reason: 'folder is gone' });
    } else if (w.branch && w.merged === 'yes' && w.uncommitted === 0) {
      result.push({
        path: w.path,
        branch: w.branch,
        reason: w.squashed ? 'squash-merged and clean' : 'merged and clean',
      });
    }
  }
  return result;
}

// --- unused dependencies ----------------------------------------------------

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function binNames(repo, packageDir, name) {
  const unscoped = name.replace(/^@[^/]+\//, '');
  // A workspace package may have its own node_modules; fall back to the root one.
  for (const dir of new Set([packageDir, ''])) {
    try {
      const file = path.join(repo, dir, 'node_modules', ...name.split('/'), 'package.json');
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (typeof data.bin === 'string') return [unscoped];
      if (data.bin && typeof data.bin === 'object') return Object.keys(data.bin);
      return [];
    } catch {
      // try the next location
    }
  }
  return [unscoped];
}

// Text of a package.json with its dependency lists removed, so that a
// declaration is never counted as a use.
function manifestText(ctx, file) {
  const raw = ctx.readText(file);
  if (raw === null) return null;
  try {
    const data = JSON.parse(raw);
    for (const key of DEP_SECTIONS) delete data[key];
    return JSON.stringify(data, null, 2);
  } catch {
    return null;
  }
}

function isManifest(file) {
  return path.posix.basename(file) === 'package.json';
}

/** Tracked package.json files of workspace packages: every one except the root's. */
function workspaceManifests(ctx) {
  return ctx.sourceFiles.filter(
    (file) =>
      isManifest(file) && file !== 'package.json' && !file.split('/').includes('node_modules'),
  );
}

function namesTestEnvironment(text, environment) {
  const name = escapeRegExp(environment);
  return new RegExp(
    `@(?:vitest|jest)-environment\\s+${name}(?![\\w-])|environment:\\s*(['"])${name}\\1`,
  ).test(text);
}

// Checks one package.json. `scopeDir` is '' for the root package, whose
// dependencies may be used anywhere in the repository; a workspace package is
// checked against the files under its own directory.
function unusedInPackage(ctx, manifest, pkg, scopeDir) {
  const sections = new Map();
  for (const section of ['dependencies', 'devDependencies']) {
    const block = pkg[section];
    if (!block || typeof block !== 'object') continue;
    for (const name of Object.keys(block)) if (!sections.has(name)) sections.set(name, section);
  }
  if (!sections.size) return [];
  const unreferenced = new Set(sections.keys());

  // @types packages are referenced by their runtime package, and @types/node always.
  const declared = new Set(sections.keys());
  for (const name of [...unreferenced]) {
    if (name === '@types/node') unreferenced.delete(name);
    else if (name.startsWith('@types/')) {
      const base = name.slice('@types/'.length);
      const target = base.includes('__') ? `@${base.replace('__', '/')}` : base;
      if (declared.has(target)) unreferenced.delete(name);
    }
  }

  // TypeScript is used by its config file, whatever the scripts call.
  const prefix = scopeDir ? `${scopeDir}/` : '';
  const inScope = ctx.sourceFiles.filter(
    (file) => (!prefix || file.startsWith(prefix)) && !file.split('/').includes('node_modules'),
  );
  if (
    unreferenced.has('typescript') &&
    inScope.some((file) => /^tsconfig.*\.json$/.test(path.posix.basename(file)))
  ) {
    unreferenced.delete('typescript');
  }

  // Bin names used as whole words in this package's scripts.
  const scripts =
    pkg.scripts && typeof pkg.scripts === 'object'
      ? Object.values(pkg.scripts).filter((v) => typeof v === 'string')
      : [];
  if (scripts.length) {
    for (const name of [...unreferenced]) {
      const used = binNames(ctx.repo, scopeDir, name).some((bin) => {
        const word = new RegExp(`(^|[^A-Za-z0-9_-])${escapeRegExp(bin)}($|[^A-Za-z0-9_-])`);
        return scripts.some((s) => word.test(s));
      });
      if (used) unreferenced.delete(name);
    }
  }

  // Name appearing in any tracked text file in scope.
  // A types-only package for a global (@types/chrome) is used through that
  // global's name, not through an import of the package.
  const needle = (name) =>
    name.startsWith('@types/') ? name.slice('@types/'.length).replace('__', '/') : name;
  for (const file of inScope) {
    if (!unreferenced.size) break;
    if (LOCKFILES.has(path.posix.basename(file))) continue;
    if (!TEXT_EXTENSIONS.has(path.posix.extname(file).toLowerCase())) continue;
    const text = isManifest(file) ? manifestText(ctx, file) : ctx.readText(file);
    if (text === null) continue;
    for (const name of [...unreferenced])
      if (text.includes(needle(name))) unreferenced.delete(name);
  }

  // A test environment is chosen by a comment in a test file or by the test config.
  for (const [name, environment] of TEST_ENVIRONMENTS) {
    if (!unreferenced.has(name)) continue;
    for (const file of inScope) {
      if (LOCKFILES.has(path.posix.basename(file))) continue;
      if (DOC_EXTENSIONS.has(path.posix.extname(file).toLowerCase())) continue;
      const text = ctx.readText(file);
      if (text !== null && namesTestEnvironment(text, environment)) {
        unreferenced.delete(name);
        break;
      }
    }
  }
  return [...unreferenced].map((name) => ({ name, section: sections.get(name), manifest }));
}

function collectUnusedDependencies(ctx, cleanupNotes) {
  const result = [];
  const info = ctx.pkg;
  if (info.exists && info.data) result.push(...unusedInPackage(ctx, 'package.json', info.data, ''));

  // Workspace packages: every other tracked package.json.
  for (const file of workspaceManifests(ctx)) {
    const raw = ctx.readText(file);
    if (raw === null) continue;
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      cleanupNotes.push(`${file}: could not be parsed, dependencies not checked`);
      continue;
    }
    if (!data || typeof data !== 'object') continue;
    result.push(...unusedInPackage(ctx, file, data, path.posix.dirname(file)));
  }
  return result;
}

// --- unlinked documents -----------------------------------------------------

function isExcludedDocument(file) {
  const base = path.posix.basename(file);
  const upper = base.toUpperCase();
  const segments = file.split('/');
  if (
    upper.startsWith('README') ||
    upper.startsWith('LICENSE') ||
    upper.startsWith('CONTRIBUTING') ||
    upper.startsWith('SECURITY') ||
    upper.startsWith('CODE_OF_CONDUCT')
  )
    return true;
  if (upper === 'AGENTS.MD' || upper === 'CLAUDE.MD') return true;
  if (segments.length === 1 && upper.startsWith('CHANGELOG')) return true;
  // Dot-folders hold tool state and platform files, not project documents.
  if (segments.slice(0, -1).some((segment) => segment.startsWith('.'))) return true;
  if (segments.slice(0, -1).includes('decisions')) return true;
  return false;
}

function collectUnlinkedDocuments(ctx) {
  const documents = ctx.files.filter(
    (f) =>
      DOC_EXTENSIONS.has(path.posix.extname(f).toLowerCase()) &&
      !isExcludedDocument(f) &&
      !f.split('/').includes('node_modules'),
  );
  if (!documents.length) return [];
  const needles = new Map(
    documents.map((doc) => {
      const base = path.posix.basename(doc);
      const stem = base.slice(0, base.length - path.posix.extname(base).length);
      return [doc, [base, `/${stem}`]];
    }),
  );
  const unlinked = new Set(documents);
  for (const file of ctx.files) {
    if (!unlinked.size) break;
    const ext = path.posix.extname(file).toLowerCase();
    if (!TEXT_EXTENSIONS.has(ext) && !DOC_EXTENSIONS.has(ext)) continue;
    const text = ctx.readText(file);
    if (text === null) continue;
    for (const doc of [...unlinked]) {
      if (doc === file) continue;
      if (needles.get(doc).some((needle) => text.includes(needle))) unlinked.delete(doc);
    }
  }

  const byDirectory = new Map();
  for (const doc of unlinked) {
    const dir = path.posix.dirname(doc);
    if (!byDirectory.has(dir)) byDirectory.set(dir, []);
    byDirectory.get(dir).push(doc);
  }
  const entries = [];
  const single = [];
  for (const [dir, docs] of [...byDirectory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (docs.length > COLLAPSE_OVER) entries.push({ directory: dir, count: docs.length });
    else for (const doc of docs.sort()) single.push({ path: doc, date: null });
  }
  let looked = 0;
  for (const entry of single) {
    if (looked >= MAX_DATES) break;
    looked++;
    try {
      entry.date =
        ctx.git(ctx.repo, ['log', '-1', '--format=%cs', '--', entry.path]).trim() || null;
    } catch {
      entry.date = null;
    }
  }
  return [...entries, ...single];
}

// --- entry point ------------------------------------------------------------

function collectCleanup(ctx) {
  const notes = [];
  const mergedBranches = collectMergedBranches(ctx);
  const worktrees = collectCleanupWorktrees(ctx);
  const unusedDependencies = ctx.guard(
    notes,
    'unused dependencies',
    () => collectUnusedDependencies(ctx, notes),
    [],
  );
  const unlinkedDocuments = ctx.guard(
    notes,
    'unlinked documents',
    () => collectUnlinkedDocuments(ctx),
    [],
  );
  const unimportedFiles = ctx.guard(
    notes,
    'source files nothing imports',
    () => collectUnimported(ctx, notes),
    [],
  );
  const removals = ctx.guard(notes, 'removals', () => collectRemovals(ctx), []);
  if (ctx.budgetHit())
    notes.push(
      'stopped reading text files early (size limit reached); dependency and document results may list false candidates',
    );
  return {
    mergedBranches,
    worktrees,
    unusedDependencies,
    unlinkedDocuments,
    unimportedFiles,
    removals,
    notes,
  };
}

function cleanupCount(cleanup) {
  if (!cleanup) return 0;
  return (
    cleanup.mergedBranches.length +
    cleanup.worktrees.length +
    cleanup.unusedDependencies.length +
    cleanup.unlinkedDocuments.length +
    (cleanup.unimportedFiles || []).length
  );
}

module.exports = { collectCleanup, cleanupCount, binNames, workspaceManifests };
