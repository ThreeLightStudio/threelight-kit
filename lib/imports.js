/**
 * A small import graph for `kit check`: which source file imports which, and
 * which packages are imported. Files are read as text only; nothing from the
 * scanned repository is ever executed or required.
 *
 * Works on the shared context built in lib/check.js ({ sourceFiles, readText }).
 */

const path = require('node:path');

const posix = path.posix;

const CODE_EXTENSIONS = [
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
  '.vue',
  '.svelte',
  '.astro',
];
const CODE_SET = new Set(CODE_EXTENSIONS);
const ASSET_EXTENSIONS = ['.json', '.css', '.scss'];
// TypeScript NodeNext style: `./a.js` is written, `./a.ts` is on disk.
const TS_VARIANTS = {
  '.js': ['.ts', '.tsx'],
  '.jsx': ['.tsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
};
const TSCONFIG_NAMES = ['tsconfig.json', 'jsconfig.json', 'tsconfig.app.json'];
const EXPORT_KEYS = ['import', 'default', 'types', 'require', 'node', 'module'];
const PACKAGE_NAME = /^(?:@[\w.-]+\/)?\w[\w.-]*$/;

function inNodeModules(file) {
  return file.split('/').includes('node_modules');
}

function isCodeFile(file) {
  return CODE_SET.has(posix.extname(file).toLowerCase()) && !inNodeModules(file);
}

// --- reading specifiers -----------------------------------------------------

/** Removes `//` and block comments. A comment must start after whitespace or punctuation, so URLs and globs in strings survive. */
function stripComments(text) {
  return text.replace(/(^|[\s;{}(),])(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)/g, '$1');
}

const FROM_PATTERN = /\b(?:import|export)\b[^'"`;]*?\bfrom\s*(['"`])([^'"`\n]+?)\1/g;
const SIDE_EFFECT_PATTERN = /\bimport\s*(['"`])([^'"`\n]+?)\1/g;
const CALL_PATTERN = /\b(?:require|import)\s*\(\s*(['"`])([^'"`\n]+?)\1\s*[,)]/g;

function extractSpecifiers(stripped) {
  const found = new Set();
  for (const pattern of [FROM_PATTERN, SIDE_EFFECT_PATTERN, CALL_PATTERN]) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(stripped)) !== null) {
      if (match[1] === '`' && match[2].includes('${')) continue;
      found.add(match[2]);
    }
  }
  return [...found];
}

/** Every module specifier written with a string literal: import/export ... from, import 'x', require('x'), import('x'). */
function specifiers(text) {
  return extractSpecifiers(stripComments(text));
}

/** `@scope/name` or `name` for a bare specifier; null for relative, aliased and built-in specifiers. */
function packageOf(specifier) {
  if (!specifier || specifier[0] === '.' || specifier[0] === '/') return null;
  const parts = specifier.split('/');
  const name = specifier[0] === '@' ? parts.slice(0, 2).join('/') : parts[0];
  return PACKAGE_NAME.test(name) ? name : null;
}

// Patterns whose first argument names the files they load.
const GLOB_PATTERN =
  /\b(?:import\.meta\.glob|require\.context|glob(?:Sync)?)\s*(?:<[^>()]*>)?\s*\(\s*(\[[^\]]*\]|(['"`])[^'"`\n]*\2)/g;

function globPrefixes(file, stripped) {
  const prefixes = [];
  GLOB_PATTERN.lastIndex = 0;
  let match;
  while ((match = GLOB_PATTERN.exec(stripped)) !== null) {
    const quoted = /(['"`])([^'"`\n]+?)\1/g;
    let item;
    while ((item = quoted.exec(match[1])) !== null) {
      let pattern = item[2];
      if (pattern.startsWith('!')) continue;
      if (pattern.startsWith('/')) pattern = pattern.slice(1);
      else if (pattern.startsWith('.')) pattern = posix.join(posix.dirname(file), pattern);
      const star = pattern.search(/[*?{[(]/);
      const literal =
        star === -1 ? pattern : pattern.slice(0, Math.max(pattern.lastIndexOf('/', star), 0));
      const prefix = posix.normalize(literal).replace(/\/+$/, '');
      // A pattern with no literal directory would cover everything: it says nothing.
      if (!prefix || prefix === '.' || prefix.startsWith('..')) continue;
      prefixes.push(prefix);
    }
  }
  return prefixes;
}

// --- JSON with comments (tsconfig) ------------------------------------------

/** Parses JSON that may hold comments and trailing commas; null when it does not parse. */
function parseJsonc(text) {
  const source = String(text).replace(/^﻿/, '');
  let out = '';
  let inString = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (inString) {
      out += c;
      if (c === '\\') out += source[++i] || '';
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 1;
    } else out += c;
  }
  let clean = '';
  inString = false;
  for (let i = 0; i < out.length; i++) {
    const c = out[i];
    if (inString) {
      clean += c;
      if (c === '\\') clean += out[++i] || '';
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      clean += c;
    } else if (c === ',') {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j])) j++;
      if (out[j] !== '}' && out[j] !== ']') clean += c;
    } else clean += c;
  }
  try {
    return JSON.parse(clean);
  } catch {
    return null;
  }
}

// --- resolution -------------------------------------------------------------

function exportTarget(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = exportTarget(item);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const key of EXPORT_KEYS) {
      if (key in value) {
        const found = exportTarget(value[key]);
        if (found) return found;
      }
    }
    for (const key of Object.keys(value)) {
      if (key.startsWith('.')) continue;
      const found = exportTarget(value[key]);
      if (found) return found;
    }
  }
  return null;
}

function rootExport(exportsField) {
  if (typeof exportsField === 'string' || Array.isArray(exportsField))
    return exportTarget(exportsField);
  if (!exportsField || typeof exportsField !== 'object') return null;
  if ('.' in exportsField) return exportTarget(exportsField['.']);
  if (!Object.keys(exportsField).some((key) => key.startsWith('.')))
    return exportTarget(exportsField);
  return null;
}

function mappingFrom(options, dir) {
  const paths = options.paths && typeof options.paths === 'object' ? options.paths : null;
  const baseUrl = typeof options.baseUrl === 'string' ? options.baseUrl : null;
  if (!paths && baseUrl === null) return null;
  const entries = [];
  for (const [key, value] of Object.entries(paths || {})) {
    const targets = (Array.isArray(value) ? value : [value]).filter((v) => typeof v === 'string');
    const star = key.indexOf('*');
    entries.push(
      star === -1
        ? { key, star: false, prefix: key, suffix: '', targets }
        : { key, star: true, prefix: key.slice(0, star), suffix: key.slice(star + 1), targets },
    );
  }
  entries.sort((a, b) => b.prefix.length - a.prefix.length);
  return { dir, baseUrl, entries };
}

/**
 * Builds the resolver for one repository. `classify(from, specifier)` says what a
 * specifier is: { kind: 'relative' | 'alias' | 'workspace' | 'package' | 'other', file, name }.
 */
function createResolver(ctx) {
  const files = new Set(ctx.sourceFiles.filter((file) => !inNodeModules(file)));

  function probe(base) {
    if (base === '.' || base === './') base = '';
    base = base.replace(/\/+$/, '');
    if (base && files.has(base)) return base;
    const ext = posix.extname(base);
    if (base && TS_VARIANTS[ext]) {
      for (const variant of TS_VARIANTS[ext]) {
        const candidate = base.slice(0, -ext.length) + variant;
        if (files.has(candidate)) return candidate;
      }
    }
    if (base) {
      for (const extension of CODE_EXTENSIONS)
        if (files.has(base + extension)) return base + extension;
      for (const extension of ASSET_EXTENSIONS)
        if (files.has(base + extension)) return base + extension;
    }
    for (const extension of CODE_EXTENSIONS) {
      const candidate = base ? `${base}/index${extension}` : `index${extension}`;
      if (files.has(candidate)) return candidate;
    }
    return null;
  }

  function within(dir, spec) {
    const joined = posix.normalize(posix.join(dir || '.', spec));
    return joined.startsWith('../') || joined === '..' ? null : joined;
  }

  // Workspace packages.
  const packages = [];
  for (const file of files) {
    if (posix.basename(file) !== 'package.json' || file === 'package.json') continue;
    const text = ctx.readText(file);
    if (text === null) continue;
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    if (data && typeof data === 'object' && typeof data.name === 'string' && data.name) {
      const dir = posix.dirname(file);
      packages.push({ name: data.name, dir: dir === '.' ? '' : dir, data });
    }
  }
  packages.sort((a, b) => b.name.length - a.name.length);

  function packageEntry(pkg) {
    const declared = [rootExport(pkg.data.exports), pkg.data.main, pkg.data.module].filter(
      (v) => typeof v === 'string' && v,
    );
    for (const entry of declared) {
      const base = within(pkg.dir, entry);
      const found = base === null ? null : probe(base);
      if (found) return found;
    }
    // A declared entry in an untracked build folder falls back to the sources.
    return probe(within(pkg.dir, 'src/index')) || probe(within(pkg.dir, 'index'));
  }

  function packageSubpath(pkg, sub) {
    const exportsField = pkg.data.exports;
    if (exportsField && typeof exportsField === 'object' && `./${sub}` in exportsField) {
      const entry = exportTarget(exportsField[`./${sub}`]);
      const base = entry && within(pkg.dir, entry);
      const found = base ? probe(base) : null;
      if (found) return found;
    }
    for (const base of [within(pkg.dir, sub), within(pkg.dir, `src/${sub}`)]) {
      const found = base ? probe(base) : null;
      if (found) return found;
    }
    return null;
  }

  // tsconfig paths and baseUrl, from the root and from each workspace package directory.
  const mappings = new Map();
  function mappingAt(dir) {
    if (mappings.has(dir)) return mappings.get(dir);
    let result = null;
    for (const name of TSCONFIG_NAMES) {
      const file = dir ? `${dir}/${name}` : name;
      if (!files.has(file)) continue;
      const text = ctx.readText(file);
      const data = text === null ? null : parseJsonc(text);
      const options =
        data &&
        typeof data === 'object' &&
        data.compilerOptions &&
        typeof data.compilerOptions === 'object'
          ? data.compilerOptions
          : null;
      if (!options) continue;
      const mapping = mappingFrom(options, dir);
      if (mapping && (!result || (mapping.entries.length && !result.entries.length)))
        result = mapping;
    }
    mappings.set(dir, result);
    return result;
  }
  const mappingDirs = ['', ...packages.map((p) => p.dir).filter(Boolean)];
  function mappingFor(file) {
    let dir = posix.dirname(file);
    for (;;) {
      const key = dir === '.' ? '' : dir;
      if (mappingDirs.includes(key)) {
        const mapping = mappingAt(key);
        if (mapping) return mapping;
      }
      if (!key) return null;
      dir = posix.dirname(dir);
    }
  }

  function viaPaths(mapping, spec) {
    for (const entry of mapping.entries) {
      let captured = '';
      if (entry.star) {
        if (
          spec.length < entry.prefix.length + entry.suffix.length ||
          !spec.startsWith(entry.prefix) ||
          !spec.endsWith(entry.suffix)
        )
          continue;
        captured = spec.slice(entry.prefix.length, spec.length - entry.suffix.length);
      } else if (spec !== entry.key) continue;
      for (const target of entry.targets) {
        const mapped = entry.star ? target.replace('*', captured) : target;
        const base = within(posix.join(mapping.dir || '.', mapping.baseUrl || '.'), mapped);
        const found = base === null ? null : probe(base);
        if (found) return { matched: true, file: found };
      }
      return { matched: true, file: null };
    }
    return { matched: false, file: null };
  }

  function classify(fromFile, rawSpec) {
    const spec = rawSpec[0] === '#' ? rawSpec : rawSpec.replace(/[?#].*$/, '');
    if (!spec) return { kind: 'other', file: null, name: null };
    if (spec[0] === '.') {
      const base = within(posix.dirname(fromFile), spec);
      return { kind: 'relative', file: base === null ? null : probe(base), name: null };
    }
    if (spec[0] === '/')
      return { kind: 'other', file: probe(spec.replace(/^\/+/, '')), name: null };
    const mapping = mappingFor(fromFile);
    if (mapping) {
      const result = viaPaths(mapping, spec);
      if (result.matched) return { kind: 'alias', file: result.file, name: null };
    }
    for (const pkg of packages) {
      if (spec === pkg.name || spec.startsWith(`${pkg.name}/`)) {
        const file =
          spec === pkg.name
            ? packageEntry(pkg)
            : packageSubpath(pkg, spec.slice(pkg.name.length + 1));
        return { kind: 'workspace', file, name: pkg.name };
      }
    }
    if (mapping && mapping.baseUrl !== null) {
      const base = within(posix.join(mapping.dir || '.', mapping.baseUrl), spec);
      const found = base === null ? null : probe(base);
      if (found) return { kind: 'alias', file: found, name: null };
    }
    const name = packageOf(spec);
    if (name) return { kind: 'package', file: null, name };
    // Unmatched `@/x`, `~/x`, `#x`, `$lib/x`: an alias this reader does not understand.
    if (/^(?:[@~]\/|#|\$[\w-]+\/)/.test(spec)) return { kind: 'alias', file: null, name: null };
    return { kind: 'other', file: null, name: null };
  }

  return { classify, resolve: (from, spec) => classify(from, spec).file };
}

// --- the graph --------------------------------------------------------------

/**
 * `{ importers: Map<file, Set<importer>>, packageUsers: Map<package, Set<file>>,
 *    unresolved, resolvable, globs: [{ file, prefix }] }`, built once per repository.
 */
function buildGraph(ctx) {
  if (ctx.importGraph) return ctx.importGraph;
  const resolver = createResolver(ctx);
  const importers = new Map();
  const packageUsers = new Map();
  const globs = [];
  let unresolved = 0;
  let resolvable = 0;
  const addTo = (map, key, value) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(value);
  };
  for (const file of ctx.sourceFiles) {
    if (!isCodeFile(file)) continue;
    const text = ctx.readText(file);
    if (text === null) continue;
    const stripped = stripComments(text);
    for (const spec of extractSpecifiers(stripped)) {
      const result = resolver.classify(file, spec);
      if (result.kind === 'package') addTo(packageUsers, result.name, file);
      else if (result.kind === 'other') continue;
      else {
        resolvable++;
        if (result.name) addTo(packageUsers, result.name, file);
        if (result.file) {
          if (result.file !== file) addTo(importers, result.file, file);
        } else unresolved++;
      }
    }
    if (/\bglob|require\.context/.test(stripped)) {
      for (const prefix of globPrefixes(file, stripped)) globs.push({ file, prefix });
    }
  }
  ctx.importGraph = {
    importers,
    packageUsers,
    unresolved,
    resolvable,
    globs,
    resolve: resolver.resolve,
  };
  return ctx.importGraph;
}

module.exports = {
  CODE_EXTENSIONS,
  isCodeFile,
  stripComments,
  specifiers,
  packageOf,
  parseJsonc,
  createResolver,
  buildGraph,
};
