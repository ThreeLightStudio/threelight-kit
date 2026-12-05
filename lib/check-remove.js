/**
 * `kit check --remove <target>` and the list of source files nothing imports.
 * Both are part of the cleanup column. Everything here is evidence for a
 * person or agent to judge: nothing is ever removed.
 *
 * Works on the shared context built in lib/check.js
 * ({ repo, files, tracked, sourceFiles, readText, guard, git, pkg, options }).
 */

const fs = require('node:fs');
const path = require('node:path');
const { buildGraph, isCodeFile } = require('./imports');

const posix = path.posix;

const DEP_SECTIONS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];
const LOCKFILES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
]);
const DOC_EXTENSIONS = new Set(['.md', '.mdx']);
const REFERENCE_EXTENSIONS = new Set([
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
  '.htm',
  '.css',
  '.scss',
  '.vue',
  '.svelte',
  '.astro',
  '.toml',
  '.md',
  '.mdx',
  '.txt',
  '.sh',
  '.xml',
  '.ini',
  '.cfg',
  '.conf',
  '.env',
  '',
]);
const CONFIG_EXTENSIONS = new Set([
  '.js',
  '.cjs',
  '.mjs',
  '.ts',
  '.mts',
  '.cts',
  '.json',
  '.jsonc',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.cfg',
  '',
]);
const ROUTING_FOLDERS = [
  'pages',
  'routes',
  'app',
  'api',
  'migrations',
  'seeds',
  'content',
  'public',
  'static',
  '.github',
  'functions',
  'middleware',
  'plugins',
  'layouts',
  'stories',
];
const TEST_FOLDERS = ['test', 'tests', '__tests__', 'e2e'];
const ENTRY_FOLDERS = [
  'scripts',
  'bin',
  'tools',
  'examples',
  'fixtures',
  'templates',
  'generated',
  '__mocks__',
  'mocks',
  'vendor',
  'dist',
  'build',
];
const BARE_NAME_EXCLUDED =
  /^(?:index|main|app|types|utils)\.[^/]+$|^(?:README\.md|package\.json|tsconfig\.json)$/;
const MIN_NAME_LENGTH = 6;
const LIST_CAP = 10;
const MAX_DATES = 30;
const UNIMPORTED_SHARE = 0.3;
const UNRESOLVED_SHARE = 0.1;
const MIN_CODE_FILES = 5;
const TOKEN_SPLIT = /[^\p{L}\p{N}_$@-]+/u;
const IMPORT_LINE = /\bimport\b|\bexport\b[^\n]*\bfrom\b|\brequire\s*\(|\bfrom\s*['"`]/;

// --- small helpers ----------------------------------------------------------

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function inNodeModules(file) {
  return file.split('/').includes('node_modules');
}

function isTestFile(file) {
  if (/\.(?:test|spec)\.[^/]+$/.test(file)) return true;
  return file
    .split('/')
    .slice(0, -1)
    .some((segment) => TEST_FOLDERS.includes(segment));
}

function lineOf(text, index) {
  let line = 1;
  for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) line++;
  return line;
}

function lineText(text, index) {
  const start = text.lastIndexOf('\n', index - 1) + 1;
  const end = text.indexOf('\n', index);
  return text.slice(start, end === -1 ? text.length : end);
}

function lastCommit(ctx, target) {
  try {
    return ctx.git(ctx.repo, ['log', '-1', '--format=%cs', '--', target]).trim() || null;
  } catch {
    return null;
  }
}

function readManifests(ctx) {
  if (ctx.manifests) return ctx.manifests;
  const manifests = [];
  if (ctx.pkg && ctx.pkg.exists && ctx.pkg.data)
    manifests.push({ file: 'package.json', dir: '', data: ctx.pkg.data });
  for (const file of ctx.sourceFiles) {
    if (posix.basename(file) !== 'package.json' || file === 'package.json' || inNodeModules(file))
      continue;
    const text = ctx.readText(file);
    if (text === null) continue;
    try {
      const data = JSON.parse(text);
      if (data && typeof data === 'object' && !Array.isArray(data))
        manifests.push({ file, dir: posix.dirname(file), data });
    } catch {
      // reported by the dependency check
    }
  }
  ctx.manifests = manifests;
  return manifests;
}

function readInstalled(ctx, name, dirs) {
  for (const dir of new Set([...dirs, ''])) {
    try {
      const file = path.join(ctx.repo, dir, 'node_modules', ...name.split('/'), 'package.json');
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (data && typeof data === 'object') return data;
    } catch {
      // try the next location
    }
  }
  return null;
}

/** Files that are searched for mentions: text-like files, never lockfiles or installed packages. */
function referenceFiles(ctx) {
  if (ctx.referenceFiles) return ctx.referenceFiles;
  ctx.referenceFiles = ctx.sourceFiles.filter(
    (file) =>
      !inNodeModules(file) &&
      !LOCKFILES.has(posix.basename(file)) &&
      REFERENCE_EXTENSIONS.has(posix.extname(file).toLowerCase()),
  );
  return ctx.referenceFiles;
}

function capList(items, render) {
  const shown = items.slice(0, LIST_CAP).map(render);
  if (items.length > LIST_CAP) shown.push(`… and ${items.length - LIST_CAP} more`);
  return shown.join(', ');
}

// --- conventions: files that are loaded without being referenced -------------

function conventionsFor(target, isDirectory, graph) {
  const result = [];
  const segments = target.split('/');
  const base = segments[segments.length - 1];
  const folders = isDirectory ? segments : segments.slice(0, -1);
  if (isTestFile(target) || (isDirectory && TEST_FOLDERS.includes(base)))
    result.push('it is a test file');
  if (
    /\.config\.[^/]+$/.test(base) ||
    (segments.length === 1 && base.startsWith('.') && !isDirectory) ||
    base.startsWith('.env')
  ) {
    result.push('it is a tool configuration file');
  }
  const routed = folders.find((segment) => ROUTING_FOLDERS.includes(segment));
  if (routed)
    result.push(
      `it sits under \`${routed}\`, which is loaded by file-system routing or by convention`,
    );
  if (/\.stories\.[^/]+$/.test(base)) result.push('it is a story file');
  if (!isDirectory && /\.d\.[cm]?ts$/.test(base)) result.push('it is a type declaration');
  for (const glob of graph.globs) {
    const prefix = glob.prefix;
    const matches =
      target === prefix ||
      target.startsWith(`${prefix}/`) ||
      (isDirectory && prefix.startsWith(`${target}/`));
    if (matches && glob.file !== target && !glob.file.startsWith(`${target}/`)) {
      result.push(`it matches a glob in \`${glob.file}\``);
      break;
    }
  }
  return result;
}

// --- finding mentions by path ------------------------------------------------

function leftBoundary(text, index) {
  if (index === 0) return true;
  const before = text[index - 1];
  if (before === '/') return index === 1 || !/[\w.@$~-]/.test(text[index - 2]);
  return !/[\w.@$~-]/.test(before);
}

function rightBoundary(text, index, tail) {
  if (index >= text.length) return true;
  const next = text[index];
  if (tail === 'quote') return /['"`)\s]/.test(next);
  if (tail === 'extension') return !/[\w$]/.test(next);
  return !/[\w$-]/.test(next);
}

function firstIndex(text, needle, tail, skipImports) {
  let from = 0;
  for (;;) {
    const index = text.indexOf(needle, from);
    if (index === -1) return -1;
    if (
      leftBoundary(text, index) &&
      rightBoundary(text, index + needle.length, tail) &&
      !(skipImports && IMPORT_LINE.test(lineText(text, index)))
    )
      return index;
    from = index + 1;
  }
}

function pathNeedles(target, isDirectory, fromFile) {
  const dir = posix.dirname(fromFile);
  const relative = posix.relative(dir === '.' ? '' : dir, target);
  const variants = [
    ...new Set(
      [target, relative, relative.startsWith('..') ? null : `./${relative}`].filter(Boolean),
    ),
  ];
  const needles = variants.map((needle) => ({
    needle,
    tail: isDirectory ? 'directory' : 'extension',
  }));
  const extension = isDirectory ? '' : posix.extname(target);
  if (extension) {
    for (const variant of variants)
      needles.push({ needle: variant.slice(0, -extension.length), tail: 'quote' });
  }
  return needles;
}

function findPathMention(text, target, isDirectory, fromFile, skipImports) {
  let best = -1;
  for (const { needle, tail } of pathNeedles(target, isDirectory, fromFile)) {
    if (!needle || needle === '.') continue;
    const index = firstIndex(text, needle, tail, skipImports);
    if (index !== -1 && (best === -1 || index < best)) best = index;
  }
  return best === -1 ? null : lineOf(text, best);
}

function findNameMention(text, name, skipImports) {
  let from = 0;
  for (;;) {
    const index = text.indexOf(name, from);
    if (index === -1) return null;
    const before = index === 0 ? '' : text[index - 1];
    const after = text[index + name.length] || '';
    if (
      !/[\w.$@-]/.test(before) &&
      !/[\w$]/.test(after) &&
      !(skipImports && IMPORT_LINE.test(lineText(text, index)))
    )
      return lineOf(text, index);
    from = index + 1;
  }
}

function tokenKey(target, isDirectory) {
  const extension = isDirectory ? '' : posix.extname(target);
  const stem = extension ? target.slice(0, -extension.length) : target;
  const tokens = stem.split(TOKEN_SPLIT).filter(Boolean);
  return tokens.length ? tokens[tokens.length - 1] : null;
}

/**
 * One pass over the readable files. `targets`: [{ path, isDirectory, covered: Set,
 * importers: Set, withName }]. Fills `paths` and `names` ([{ file, line }]) on each.
 */
function scanReferences(ctx, targets) {
  const byKey = new Map();
  for (const target of targets) {
    target.paths = [];
    target.names = [];
    const key = tokenKey(target.path, target.isDirectory);
    if (key === null) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(target);
  }
  const named = targets.filter((t) => t.withName);
  for (const file of referenceFiles(ctx)) {
    const text = ctx.readText(file);
    if (text === null) continue;
    const hit = new Set();
    for (const token of new Set(text.split(TOKEN_SPLIT))) {
      for (const target of byKey.get(token) || []) {
        if (target.covered.has(file)) continue;
        const line = findPathMention(
          text,
          target.path,
          target.isDirectory,
          file,
          target.importers.has(file),
        );
        if (line !== null) {
          target.paths.push({ file, line, kind: 'path' });
          hit.add(target);
        }
      }
    }
    for (const target of named) {
      if (hit.has(target) || target.covered.has(file)) continue;
      const name = posix.basename(target.path);
      if (!text.includes(name)) continue;
      const line = findNameMention(text, name, target.importers.has(file));
      if (line !== null) target.names.push({ file, line, kind: 'name' });
    }
  }
}

// --- targets that are files or directories ----------------------------------

function importersOf(graph, covered) {
  const found = new Map();
  for (const file of [...covered].sort()) {
    for (const importer of graph.importers.get(file) || []) {
      if (!covered.has(importer) && !found.has(importer)) found.set(importer, file);
    }
  }
  return found;
}

function removalOfPath(ctx, target, isDirectory) {
  const graph = buildGraph(ctx);
  const covered = new Set(
    isDirectory ? ctx.sourceFiles.filter((f) => f.startsWith(`${target}/`)) : [target],
  );
  const importerMap = importersOf(graph, covered);
  const info = {
    path: target,
    isDirectory,
    covered,
    importers: new Set(importerMap.keys()),
    withName: false,
  };
  const base = posix.basename(target);
  if (!isDirectory && base.length >= MIN_NAME_LENGTH && !BARE_NAME_EXCLUDED.test(base))
    info.withName = true;
  scanReferences(ctx, [info]);

  const importedBy = [...importerMap.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([file, imports]) => ({ file, imports, test: isTestFile(file) }));
  const referencedBy = [...info.paths, ...info.names].sort((a, b) =>
    a.kind === b.kind ? (a.file < b.file ? -1 : 1) : a.kind === 'path' ? -1 : 1,
  );
  const conventions = conventionsFor(target, isDirectory, graph);
  let verdict = 'no reference found';
  if (importedBy.length || info.paths.length) verdict = 'referenced';
  else if (conventions.length || info.names.length) verdict = 'cannot tell';
  return {
    target,
    kind: isDirectory ? 'directory' : 'file',
    files: covered.size,
    lastCommit: lastCommit(ctx, target),
    importedBy,
    referencedBy,
    conventions,
    verdict,
  };
}

// --- targets that are packages ----------------------------------------------

function declarations(manifests, name) {
  const found = [];
  for (const manifest of manifests) {
    for (const section of DEP_SECTIONS) {
      const block = manifest.data[section];
      if (block && typeof block === 'object' && typeof block[name] === 'string')
        found.push({ manifest: manifest.file, section, range: block[name], dir: manifest.dir });
    }
  }
  return found;
}

// Lines of a package.json inside its dependency lists (a declaration is not a use).
function dependencyLines(text) {
  const lines = text.split('\n');
  const skipped = new Set();
  for (let i = 0; i < lines.length; i++) {
    const open =
      /^(\s*)"(?:dependencies|devDependencies|peerDependencies|optionalDependencies|peerDependenciesMeta|scripts)"\s*:\s*\{/.exec(
        lines[i],
      );
    if (!open) continue;
    skipped.add(i + 1);
    if (/\{.*\}/.test(lines[i])) continue;
    let j = i + 1;
    for (; j < lines.length; j++) {
      skipped.add(j + 1);
      if (new RegExp(`^${open[1]}\\}`).test(lines[j])) break;
    }
    i = j;
  }
  return skipped;
}

// A mention in a manifest that is not a dependency declaration or a script (scripts are reported separately).
function manifestMention(text, name) {
  let clean = text;
  try {
    const data = JSON.parse(text);
    for (const key of [...DEP_SECTIONS, 'peerDependenciesMeta', 'scripts']) delete data[key];
    clean = JSON.stringify(data, null, 2);
  } catch {
    // read it as plain text
  }
  if (findPackageMention(clean, name, { skipImports: false }) === null) return null;
  const line = findPackageMention(text, name, { skipImports: false, skip: dependencyLines(text) });
  return line === null ? 1 : line;
}

function findPackageMention(text, name, { skipImports = true, skip = null } = {}) {
  let from = 0;
  for (;;) {
    const index = text.indexOf(name, from);
    if (index === -1) return null;
    from = index + 1;
    const before = index === 0 ? '' : text[index - 1];
    const after = text[index + name.length] || '';
    const next = text[index + name.length + 1] || '';
    if (/[\w@/.$-]/.test(before) || /[\w$-]/.test(after) || (after === '.' && /\w/.test(next)))
      continue;
    if (skipImports && IMPORT_LINE.test(lineText(text, index))) continue;
    const line = lineOf(text, index);
    if (skip && skip.has(line)) continue;
    return line;
  }
}

function configNames(name) {
  const unscoped = name.replace(/^@[^/]+\//, '');
  const names = new Set([unscoped]);
  const short = unscoped.replace(/(?:css|js)$/, '');
  if (short.length >= 4) names.add(short);
  return [...names];
}

function isConfigFile(base, names) {
  const ext = posix.extname(base).toLowerCase();
  if (!CONFIG_EXTENSIONS.has(ext)) return false;
  return names.some((n) =>
    [n, `.${n}`].some(
      (stem) =>
        base === stem ||
        base.startsWith(`${stem}.`) ||
        base === `${stem}rc` ||
        base.startsWith(`${stem}rc.`),
    ),
  );
}

function removalOfPackage(ctx, name, manifests) {
  const { binNames } = require('./check-cleanup');
  const graph = buildGraph(ctx);
  const unscoped = name.replace(/^@[^/]+\//, '');
  const declaredIn = declarations(manifests, name);
  const installedData = readInstalled(
    ctx,
    name,
    declaredIn.map((d) => d.dir),
  );
  const installed =
    installedData && typeof installedData.version === 'string' ? installedData.version : null;

  const users = [...(graph.packageUsers.get(name) || [])].sort();
  const importedBy = {
    files: users.length,
    examples: users.slice(0, LIST_CAP),
    tests: users.filter(isTestFile).length,
  };

  const usedInScripts = [];
  for (const manifest of manifests) {
    const scripts =
      manifest.data.scripts && typeof manifest.data.scripts === 'object'
        ? Object.entries(manifest.data.scripts)
        : [];
    if (!scripts.length) continue;
    const bins = binNames(ctx.repo, manifest.dir, name);
    for (const [script, command] of scripts) {
      if (typeof command !== 'string') continue;
      const bin = bins.find((b) =>
        new RegExp(`(^|[^A-Za-z0-9_-])${escapeRegExp(b)}($|[^A-Za-z0-9_-])`).test(command),
      );
      if (bin) usedInScripts.push({ manifest: manifest.file, script, command: bin });
    }
  }

  const names = configNames(name);
  const configFiles = ctx.files
    .filter((file) => !inNodeModules(file) && isConfigFile(posix.basename(file), names))
    .sort();

  const referencedBy = [];
  const documents = [];
  const importerSet = new Set(users);
  for (const file of referenceFiles(ctx)) {
    const text = ctx.readText(file);
    if (text === null || !text.includes(name)) continue;
    const isDocument = DOC_EXTENSIONS.has(posix.extname(file).toLowerCase());
    if (isDocument) {
      const line = findPackageMention(text, name, { skipImports: false });
      if (line !== null) documents.push({ file, line });
      continue;
    }
    // An importing source file is already listed as an importer; configuration files that also import are still read.
    if (importerSet.has(file) && !/\.config\.|rc(?:\.|$)/.test(posix.basename(file))) continue;
    const line =
      posix.basename(file) === 'package.json'
        ? manifestMention(text, name)
        : findPackageMention(text, name);
    if (line !== null) referencedBy.push({ file, line });
  }

  // Direct dependencies that need the target.
  const direct = new Map();
  for (const manifest of manifests) {
    for (const section of DEP_SECTIONS) {
      const block = manifest.data[section];
      if (!block || typeof block !== 'object') continue;
      for (const depName of Object.keys(block)) {
        if (depName === name) continue;
        if (!direct.has(depName)) direct.set(depName, new Set());
        direct.get(depName).add(manifest.dir);
      }
    }
  }
  const neededBy = [];
  const peerOf = [];
  for (const [depName, dirs] of [...direct.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const data = readInstalled(ctx, depName, [...dirs]);
    if (!data) continue;
    const peers =
      data.peerDependencies && typeof data.peerDependencies === 'object'
        ? data.peerDependencies
        : {};
    const meta =
      data.peerDependenciesMeta && typeof data.peerDependenciesMeta === 'object'
        ? data.peerDependenciesMeta
        : {};
    const version = typeof data.version === 'string' ? data.version : '?';
    if (name in peers) {
      peerOf.push(depName);
      if (!(meta[name] && meta[name].optional))
        neededBy.push({ name: depName, version, as: 'peer' });
    } else if (
      data.dependencies &&
      typeof data.dependencies === 'object' &&
      name in data.dependencies
    ) {
      neededBy.push({ name: depName, version, as: 'dependency' });
    }
  }

  const related = [];
  const seen = new Set([name]);
  const add = (relatedName, reason) => {
    if (seen.has(relatedName)) return;
    seen.add(relatedName);
    related.push({ name: relatedName, reason });
  };
  const typesName = `@types/${name.startsWith('@') ? name.slice(1).replace('/', '__') : name}`;
  if (direct.has(typesName)) add(typesName, 'types for it');
  for (const peer of peerOf) add(peer, 'needs it as a peer, so it would stop working');
  const token = new RegExp(`(?:^|[-/@])${escapeRegExp(unscoped)}(?:$|[-/])`);
  for (const declared of [...direct.keys()].sort()) {
    if (declared.startsWith(`@${unscoped}/`) || token.test(declared))
      add(declared, 'named after it');
  }

  let verdict = 'no reference found';
  let note;
  if (
    importedBy.files ||
    usedInScripts.length ||
    configFiles.length ||
    referencedBy.length ||
    neededBy.some((n) => n.as === 'peer')
  ) {
    verdict = 'referenced';
  } else if (installed === null) {
    verdict = 'cannot tell';
    note =
      'the package is not installed, so its bin names and the packages that need it are unknown';
  }
  const result = {
    target: name,
    kind: 'package',
    declaredIn: declaredIn.map(({ manifest, section, range }) => ({ manifest, section, range })),
    installed,
    importedBy,
    usedInScripts,
    configFiles,
    referencedBy,
    documents,
    neededBy,
    related,
    verdict,
  };
  if (note) result.note = note;
  return result;
}

// --- entry point for --remove -----------------------------------------------

function normaliseTarget(raw) {
  let target = String(raw)
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/\/+$/, '');
  target = posix.normalize(target || '.');
  return target === '.' || target.startsWith('../') || target === '..' || posix.isAbsolute(target)
    ? null
    : target;
}

function collectRemovals(ctx) {
  const requested = ctx.removals || [];
  if (!requested.length) return [];
  const manifests = readManifests(ctx);
  const known = new Set(ctx.sourceFiles);
  const result = [];
  for (const raw of requested) {
    const target = normaliseTarget(raw);
    let entry = null;
    if (target !== null) {
      if (known.has(target) && !inNodeModules(target))
        entry = ctx.guard(
          ctx.notes,
          `remove ${raw}`,
          () => removalOfPath(ctx, target, false),
          null,
        );
      else if (
        !inNodeModules(`${target}/`) &&
        ctx.sourceFiles.some((f) => f.startsWith(`${target}/`))
      )
        entry = ctx.guard(ctx.notes, `remove ${raw}`, () => removalOfPath(ctx, target, true), null);
    }
    if (!entry && declarations(manifests, String(raw)).length) {
      entry = ctx.guard(
        ctx.notes,
        `remove ${raw}`,
        () => removalOfPackage(ctx, String(raw), manifests),
        null,
      );
    }
    if (!entry) {
      if (!ctx.single) continue;
      entry = {
        target: String(raw),
        kind: 'unknown',
        note: 'not a file in this repository and not a declared package',
      };
    }
    result.push(entry);
  }
  return result;
}

// --- source files nothing imports -------------------------------------------

function namedInManifest(ctx, file) {
  const base = posix.basename(file);
  const stem = base.slice(0, base.indexOf('.') === -1 ? base.length : base.indexOf('.'));
  if (stem.length < 4) return false;
  let dir = posix.dirname(file);
  for (;;) {
    const manifest = dir === '.' ? 'package.json' : `${dir}/package.json`;
    if (ctx.tracked.has(manifest) || ctx.sourceFiles.includes(manifest)) {
      const text = ctx.readText(manifest);
      return text !== null && text.includes(`"${stem}"`);
    }
    if (dir === '.') return false;
    dir = posix.dirname(dir);
  }
}

function collectUnimported(ctx, notes) {
  const code = ctx.files.filter(isCodeFile);
  if (code.length < MIN_CODE_FILES) return [];
  const graph = buildGraph(ctx);
  const packageDirs = new Set(readManifests(ctx).map((m) => (m.dir === '' ? '.' : m.dir)));
  packageDirs.add('.');

  const candidates = [];
  for (const file of code) {
    if (graph.importers.has(file)) continue;
    const dir = posix.dirname(file);
    if (packageDirs.has(dir)) continue;
    const base = posix.basename(file);
    if (dir.split('/').some((segment) => ENTRY_FOLDERS.includes(segment))) continue;
    if (
      /^(?:index|main|cli|server|worker|sw|background|content|preload|env)\./.test(base) ||
      /^(?:entry|setup|global)[^/]*\./.test(base)
    )
      continue;
    if (conventionsFor(file, false, graph).length) continue;
    // Dot-folders hold tool configuration that the tool loads itself.
    if (dir.split('/').some((segment) => segment.startsWith('.'))) continue;
    // A manifest can register a file by its bare name, with no path or extension.
    if (namedInManifest(ctx, file)) continue;
    candidates.push({
      path: file,
      isDirectory: false,
      covered: new Set([file]),
      importers: new Set(),
      withName: false,
    });
  }
  if (!candidates.length) return [];
  scanReferences(ctx, candidates);
  const orphans = candidates
    .filter((c) => !c.paths.length)
    .map((c) => c.path)
    .sort();

  const tooMany = orphans.length > code.length * UNIMPORTED_SHARE;
  const tooUnresolved =
    graph.resolvable > 0 && graph.unresolved / graph.resolvable > UNRESOLVED_SHARE;
  if (!orphans.length) return [];
  if (tooMany || tooUnresolved) {
    notes.push(
      `source files nothing imports: withheld, import resolution looks incomplete (${orphans.length} of ${code.length} files, ${graph.unresolved} unresolved imports)`,
    );
    return [];
  }
  return orphans.map((file, index) => ({
    file,
    lastCommit: index < MAX_DATES ? lastCommit(ctx, file) : null,
  }));
}

// --- rendering --------------------------------------------------------------

function code(value) {
  return `\`${value}\``;
}

function renderRemovals(removals) {
  const out = [];
  for (const removal of removals) {
    if (removal.kind === 'unknown') {
      out.push(`**Remove ${code(removal.target)}?** unknown`, `- ${removal.note}`, '');
      continue;
    }
    out.push(`**Remove ${code(removal.target)}?** ${removal.verdict}`);
    if (removal.kind === 'package') out.push(...renderPackage(removal));
    else out.push(...renderPath(removal));
    if (removal.verdict === 'no reference found') {
      out.push(
        '- No reference found in tracked files. That is not proof: check dynamic loading, then remove on a branch and run the verify command.',
      );
    } else if (removal.verdict === 'cannot tell') {
      const reasons = [];
      if (removal.conventions && removal.conventions.length) reasons.push(...removal.conventions);
      if (removal.kind !== 'package' && removal.referencedBy.some((r) => r.kind === 'name'))
        reasons.push('it is mentioned by name only');
      if (removal.note) reasons.push(removal.note);
      out.push(
        `- Cannot tell from references alone${reasons.length ? `: ${reasons.join('; ')}` : ''}.`,
      );
    }
    out.push('');
  }
  return out;
}

function renderPath(removal) {
  const out = [];
  if (removal.kind === 'directory')
    out.push(`- Covers ${removal.files} ${removal.files === 1 ? 'file' : 'files'}`);
  if (removal.importedBy.length) {
    const tests = removal.importedBy.filter((i) => i.test).length;
    const count = removal.importedBy.length;
    out.push(
      `- Imported by ${count} ${count === 1 ? 'file' : 'files'}${tests ? ` (${tests} ${tests === 1 ? 'test' : 'tests'})` : ''}: ${capList(removal.importedBy, (i) => code(i.file))}`,
    );
  }
  const paths = removal.referencedBy.filter((r) => r.kind === 'path');
  const names = removal.referencedBy.filter((r) => r.kind === 'name');
  if (paths.length) out.push(`- Named in: ${capList(paths, (r) => code(`${r.file}:${r.line}`))}`);
  if (names.length)
    out.push(`- Mentioned by name only: ${capList(names, (r) => code(`${r.file}:${r.line}`))}`);
  if (removal.conventions.length)
    out.push(`- May be loaded without a reference: ${removal.conventions.join('; ')}`);
  if (removal.lastCommit) out.push(`- Last commit: ${removal.lastCommit}`);
  return out;
}

function renderPackage(removal) {
  const out = [];
  if (removal.declaredIn.length) {
    const declared = removal.declaredIn
      .map((d) => `${code(d.manifest)} (${d.section}, ${d.range})`)
      .join(', ');
    out.push(
      `- Declared in: ${declared}, ${removal.installed ? `installed ${removal.installed}` : 'not installed'}`,
    );
  }
  const imported = removal.importedBy;
  if (imported.files) {
    out.push(
      `- Imported by ${imported.files} ${imported.files === 1 ? 'file' : 'files'}${imported.tests ? ` (${imported.tests} ${imported.tests === 1 ? 'test' : 'tests'})` : ''}: ${capList(imported.examples, code)}${imported.files > imported.examples.length ? `, … and ${imported.files - imported.examples.length} more` : ''}`,
    );
  }
  if (removal.usedInScripts.length)
    out.push(
      `- Used in scripts: ${capList(removal.usedInScripts, (s) => `${code(s.manifest)} ${code(s.script)} (${code(s.command)})`)}`,
    );
  if (removal.configFiles.length) out.push(`- Config files: ${capList(removal.configFiles, code)}`);
  if (removal.referencedBy.length)
    out.push(`- Named in: ${capList(removal.referencedBy, (r) => code(`${r.file}:${r.line}`))}`);
  if (removal.documents.length)
    out.push(
      `- Documents that mention it: ${capList(removal.documents, (r) => code(`${r.file}:${r.line}`))}`,
    );
  if (removal.neededBy.length)
    out.push(
      `- Needed by: ${capList(removal.neededBy, (n) => `${code(`${n.name}@${n.version}`)} (${n.as})`)}`,
    );
  if (removal.related.length)
    out.push(
      `- Would probably go with it: ${capList(removal.related, (r) => `${code(r.name)} (${r.reason})`)}`,
    );
  return out;
}

module.exports = { collectRemovals, collectUnimported, renderRemovals, conventionsFor, isTestFile };
