/**
 * Docs column of `kit check`: places where a document says something the
 * repository contradicts. Nothing is ever changed, and nothing from the
 * scanned repository is executed or required.
 *
 * Receives the shared context built in lib/check.js:
 * { repo, git, gitLines, guard, notes, sourceFiles, files, tracked, readText, budgetHit, pkg }.
 */

const fs = require('node:fs');
const path = require('node:path');
const { workspaceManifests } = require('./check-cleanup');

const DOC_EXTENSIONS = new Set(['.md', '.mdx']);
const EXCLUDED_DIRECTORIES = new Set(['decisions', 'node_modules']);
// Point-in-time records describe the state on the day they were written. They
// are not expected to follow the code, so they are counted and left unread.
const RECORD_DIRECTORIES = new Set([
  'issues',
  'snapshots',
  'drafts',
  'logs',
  'handoff',
  'handoffs',
  'research',
  'plans',
  'reports',
]);
// A document named like this is a plan, not a description of the code.
const PLAN_NAMES = new Set(['todo', 'roadmap', 'backlog', 'plan']);
const PLAN_SUFFIX = /[-_](plan|todo|roadmap)$/;
// A line with one of these tells the reader to create the path it names.
const CREATION_CUE = new RegExp(
  `(?<![A-Za-z0-9_])(?:${[
    'add',
    'adds',
    'create',
    'creates',
    'created',
    'generate',
    'generates',
    'generated',
    'new',
    'write',
    'writes',
    'will\\s+be',
    'to\\s+be',
    'not\\s+yet',
    'planned',
  ].join('|')})(?![A-Za-z0-9_])|만들|추가|생성|예정|작성`,
  'i',
);
const DATED_NAME = /(^|[^0-9])\d{4}-\d{2}-\d{2}([^0-9]|$)/;
// Documents here describe a generated or example project, not this repository.
const TEMPLATE_DIRECTORIES = new Set(['templates', 'template', 'fixtures', 'examples']);
const LOCKFILES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
]);
const CODE_EXTENSIONS = new Set([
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
]);
const SHELL_LANGUAGES = new Set(['', 'sh', 'bash', 'shell', 'zsh', 'console']);
const LOG_LIMIT = 3000;

const IGNORED_ENV = new Set([
  'NODE_ENV',
  'NODE_OPTIONS',
  'NODE_PATH',
  'GITHUB_TOKEN',
  'GITHUB_ACTIONS',
  'GITHUB_OUTPUT',
  'GITHUB_ENV',
  'GITHUB_SHA',
  'GITHUB_REF',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'PATH',
  'HOME',
]);
// Set by the shell, the platform or the build tool, not by this project.
const IGNORED_CODE_ENV = new Set([
  'CI',
  'DEV',
  'PROD',
  'MODE',
  'BASE_URL',
  'SSR',
  'PORT',
  'HOST',
  'HOSTNAME',
  'TERM',
  'COLORTERM',
  'NO_COLOR',
  'FORCE_COLOR',
  'DEBUG',
  'LANG',
  'LANGUAGE',
  'TZ',
  'USER',
  'USERNAME',
  'SHELL',
  'PWD',
  'TMPDIR',
  'TEMP',
  'TMP',
  'EDITOR',
  'APPDATA',
  'LOCALAPPDATA',
  'USERPROFILE',
  'PROGRAMFILES',
  'NEXT_RUNTIME',
  'VERCEL',
  'VERCEL_ENV',
  'VERCEL_URL',
  'NETLIFY',
]);

const PM_BUILTINS = new Set([
  'install',
  'i',
  'add',
  'remove',
  'rm',
  'uninstall',
  'update',
  'up',
  'upgrade',
  'exec',
  'dlx',
  'create',
  'init',
  'run',
  'test',
  't',
  'start',
  'publish',
  'pack',
  'link',
  'unlink',
  'rebuild',
  'prune',
  'dedupe',
  'store',
  'why',
  'list',
  'ls',
  'outdated',
  'audit',
  'config',
  'env',
  'setup',
  'import',
  'fetch',
  'patch',
  'patch-commit',
  'deploy',
  'licenses',
  'root',
  'bin',
  'approve-builds',
  'self-update',
  'help',
  'version',
  'cache',
  'global',
  'workspaces',
  'workspace',
  'info',
  'view',
  'login',
  'logout',
  'x',
]);
const PLAIN_FLAGS = new Set(['-r', '--recursive', '-w', '--workspace-root']);
const VALUE_FLAGS = new Set(['--filter', '-F', '-C', '--dir']);

// --- documents --------------------------------------------------------------

/** 'scan', 'record' (a point-in-time document, counted but not read) or 'skip'. */
function classifyDocument(file) {
  if (!DOC_EXTENSIONS.has(path.posix.extname(file).toLowerCase())) return 'skip';
  const segments = file.split('/');
  const base = segments[segments.length - 1];
  const upper = base.toUpperCase();
  if (upper.startsWith('CHANGELOG') || upper.startsWith('LICENSE')) return 'skip';
  for (const dir of segments.slice(0, -1)) {
    if (EXCLUDED_DIRECTORIES.has(dir) || TEMPLATE_DIRECTORIES.has(dir)) return 'skip';
    if (dir.startsWith('.') && dir !== '.github') return 'skip';
  }
  for (const dir of segments.slice(0, -1)) {
    const lower = dir.toLowerCase();
    if (lower.includes('archive') || RECORD_DIRECTORIES.has(lower) || DATED_NAME.test(dir))
      return 'record';
  }
  if (DATED_NAME.test(base)) return 'record';
  const stem = base.slice(0, base.length - path.posix.extname(base).length).toLowerCase();
  if (PLAN_NAMES.has(stem) || PLAN_SUFFIX.test(stem)) return 'record';
  return 'scan';
}

/** Splits a document into lines with the fence state: { line, text, fence: null | { lang } }. */
function parseLines(text) {
  const lines = text.split(/\r?\n/);
  const result = [];
  let open = null;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const match = /^\s*(`{3,}|~{3,})(.*)$/.exec(raw);
    if (open) {
      if (
        match &&
        match[1][0] === open.char &&
        match[1].length >= open.length &&
        !match[2].trim()
      ) {
        open = null;
        continue;
      }
      result.push({ line: i + 1, text: raw, fence: { lang: open.lang } });
      continue;
    }
    if (match && !(match[1][0] === '`' && match[2].includes('`'))) {
      open = {
        char: match[1][0],
        length: match[1].length,
        lang: (match[2].trim().split(/\s+/)[0] || '').toLowerCase(),
      };
      continue;
    }
    result.push({ line: i + 1, text: raw, fence: null });
  }
  return result;
}

function inlineSpans(text) {
  const spans = [];
  const regex = /`([^`\n]+)`/g;
  let match;
  while ((match = regex.exec(text))) spans.push(match[1].trim());
  return spans;
}

function maskSpans(text) {
  return text.replace(/`[^`\n]+`/g, (m) => ' '.repeat(m.length));
}

function exists(ctx, relative) {
  try {
    return fs.existsSync(path.join(ctx.repo, relative));
  } catch {
    return false;
  }
}

function isFile(ctx, relative) {
  try {
    return fs.statSync(path.join(ctx.repo, relative)).isFile();
  } catch {
    return false;
  }
}

/** Directories of workspace packages, from the tracked manifests other than the root's. */
function workspaceDirectories(ctx) {
  return workspaceManifests(ctx).map((file) => path.posix.dirname(file));
}

/** Workspace package directories that an earlier path on the same line starts with, with that path's own directory. */
function directoriesNamedOnLine(spans, packageDirs) {
  const found = new Set();
  for (const span of spans) {
    const cleaned = span.replace(/^\.\//, '').replace(/\/+$/, '');
    for (const dir of packageDirs) {
      if (cleaned === dir || cleaned.startsWith(`${dir}/`)) {
        found.add(dir);
        found.add(path.posix.dirname(cleaned));
      }
    }
  }
  found.delete('.');
  return [...found];
}

/** Collapses entries with the same key into one, keeping the first location and every mention. */
function groupMentions(entries, keyOf, fileOf = (e) => e.doc) {
  const groups = new Map();
  for (const entry of entries) {
    const key = keyOf(entry);
    if (!groups.has(key)) groups.set(key, { first: entry, mentions: [] });
    groups.get(key).mentions.push({ file: fileOf(entry), line: entry.line });
  }
  const result = [];
  for (const { first, mentions } of groups.values()) {
    mentions.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
    result.push({ ...first, doc: mentions[0].file, line: mentions[0].line, mentions });
  }
  result.sort((a, b) => (a.doc < b.doc ? -1 : a.doc > b.doc ? 1 : a.line - b.line));
  return result;
}

// --- links and paths --------------------------------------------------------

const LINK_REGEX = /!?\[[^\]]*\]\(\s*([^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;

/** Repository-relative path a link target points at, or null when it is not a local path. */
function resolveLink(doc, rawTarget, repoRoot, isTrackedTop) {
  let target = rawTarget;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target) || target.startsWith('//') || target.startsWith('#'))
    return null;
  if (target.includes('{') || target.includes('<')) return null;
  target = target.replace(/#.*$/, '').replace(/\?.*$/, '');
  if (!target) return null;
  try {
    target = decodeURIComponent(target);
  } catch {
    // keep the raw text
  }
  target = target.replace(/:\d+(:\d+)?$/, '');
  // An absolute path on this machine that lies inside the repository is a local link.
  if (repoRoot && target.startsWith(`${repoRoot}/`))
    target = `/${target.slice(repoRoot.length + 1)}`;
  const joined = target.startsWith('/')
    ? path.posix.normalize(target.slice(1))
    : path.posix.join(path.posix.dirname(doc), target);
  // A root-absolute target is usually a site route. Treat it as a file only
  // when its first segment is a tracked top-level entry.
  if (target.startsWith('/') && !isTrackedTop(joined.split('/')[0])) return null;
  const relative = joined.replace(/\/+$/, '');
  if (!relative || relative === '.' || relative.startsWith('..')) return null;
  return { target, relative };
}

function looksLikePath(span) {
  if (/\s/.test(span) || !span.includes('/')) return false;
  if (/^(http|~|\$|-|@|<|\.\.\.\/|\/)/.test(span)) return false;
  if (/[*{}<>|:=()]/.test(span)) return false;
  // Placeholders and elided paths.
  if (/\.\.\.|…|NNN|XXX|YYYY|\[|\]/.test(span)) return false;
  return true;
}

// --- commands ---------------------------------------------------------------

function collectScripts(ctx) {
  const scripts = new Set();
  let manifests = 0;
  for (const file of ctx.sourceFiles) {
    if (path.posix.basename(file) !== 'package.json' || file.split('/').includes('node_modules'))
      continue;
    manifests++;
    const raw = ctx.readText(file);
    if (raw === null) continue;
    try {
      const data = JSON.parse(raw);
      if (data && data.scripts && typeof data.scripts === 'object')
        for (const key of Object.keys(data.scripts)) scripts.add(key);
    } catch {
      // an unparsable manifest has no known scripts
    }
  }
  return { scripts, manifests };
}

/** Skips the allowed flags; returns the index of the next non-flag token, or -1 if a flag we do not know comes first. */
function skipFlags(tokens, index) {
  let i = index;
  while (i < tokens.length && tokens[i].startsWith('-')) {
    const token = tokens[i];
    if (PLAIN_FLAGS.has(token)) i++;
    else if (VALUE_FLAGS.has(token)) i += 2;
    else if (/^--(filter|dir)=/.test(token)) i++;
    else return -1;
  }
  return i;
}

/** Finds `pnpm|npm|yarn|bun` script invocations in one piece of text. */
function findInvocations(text) {
  const found = [];
  const regex = /(^|[\s;&|(`$])(pnpm|npm|yarn|bun)\s+([^;&|`#\n]*)/g;
  let match;
  while ((match = regex.exec(text))) {
    const manager = match[2];
    const tokens = match[3].trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    let i;
    let explicitRun = false;
    if (manager === 'npm' || manager === 'bun') {
      if (tokens[0] !== 'run' && !(manager === 'npm' && tokens[0] === 'run-script')) continue;
      explicitRun = true;
      i = skipFlags(tokens, 1);
    } else {
      i = skipFlags(tokens, 0);
      if (i !== -1 && tokens[i] === 'run') {
        explicitRun = true;
        i = skipFlags(tokens, i + 1);
      }
    }
    if (i === -1 || i >= tokens.length) continue;
    const script = tokens[i];
    if (script.startsWith('-')) continue;
    if (!explicitRun && PM_BUILTINS.has(script)) continue;
    if (!/^[A-Za-z0-9_:.@-]+$/.test(script)) continue;
    if (/^\.+$/.test(script)) continue; // an elided command
    if (/\.(ts|js|mjs|cjs|tsx|jsx|mts|cts|sh|py)$/.test(script)) continue;
    found.push({ command: `${match[2]} ${tokens.slice(0, i + 1).join(' ')}`, script });
  }
  return found;
}

// --- environment variables --------------------------------------------------

const DOC_ENV_REGEX = /\b[A-Z][A-Z0-9]*_[A-Z0-9_]*[A-Z0-9]\b/g;

function isIgnoredEnv(name) {
  return IGNORED_ENV.has(name) || name.startsWith('LC_') || name.startsWith('NPM_CONFIG_');
}

const CODE_ENV_REGEX = new RegExp(
  [
    'process\\.env\\.([A-Z][A-Z0-9_]*)(?![A-Za-z0-9_])',
    'process\\.env\\[\\s*[\'"]([A-Z][A-Z0-9_]*)[\'"]\\s*\\]',
    'import\\.meta\\.env\\.([A-Z][A-Z0-9_]*)(?![A-Za-z0-9_])',
    'Deno\\.env\\.get\\(\\s*[\'"]([A-Z][A-Z0-9_]*)[\'"]',
    'Bun\\.env\\.([A-Z][A-Z0-9_]*)(?![A-Za-z0-9_])',
  ].join('|'),
  'g',
);

function isTestFile(file) {
  const segments = file.split('/');
  if (segments.slice(0, -1).some((s) => s === 'test' || s === 'tests' || s === '__tests__'))
    return true;
  return /\.(test|spec)\./.test(segments[segments.length - 1]);
}

// --- versions ---------------------------------------------------------------

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function singleVersion(range) {
  if (typeof range !== 'string') return null;
  const stripped = range
    .trim()
    .replace(/^(\^|~|>=|=)/, '')
    .trim();
  return /^\d+\.\d+\.\d+$/.test(stripped) ? stripped : null;
}

function collectActualVersions(ctx) {
  const actual = [];
  const nodeFile = ctx.sourceFiles.includes('.node-version') ? ctx.readText('.node-version') : null;
  if (nodeFile) {
    const version = nodeFile.trim().replace(/^v/, '');
    if (/^\d+(\.\d+){0,2}$/.test(version))
      actual.push({ kind: 'node', name: 'Node', match: 'node', version, source: '.node-version' });
  }
  const data = ctx.pkg && ctx.pkg.data;
  let manager = null;
  if (data && typeof data.packageManager === 'string') {
    const m = /^(pnpm|npm|yarn|bun)@(\d+\.\d+\.\d+)/.exec(data.packageManager);
    if (m) {
      manager = m[1];
      actual.push({
        kind: 'manager',
        name: m[1],
        match: m[1],
        version: m[2],
        source: 'packageManager',
      });
    }
  }
  if (data) {
    const seen = new Set();
    for (const section of ['dependencies', 'devDependencies']) {
      const block = data[section];
      if (!block || typeof block !== 'object') continue;
      for (const [name, range] of Object.entries(block)) {
        if (seen.has(name) || name.length < 3 || name === manager || name === 'node') continue;
        const version = singleVersion(range);
        if (!version) continue;
        seen.add(name);
        actual.push({ kind: 'dependency', name, match: name, version, source: 'package.json' });
      }
    }
  }
  return actual;
}

// A documented version only has to agree as far as the actual one is specific.
function sameVersion(documented, actual) {
  const a = actual.split('.');
  return documented.split('.').slice(0, a.length).join('.') === actual;
}

const CHANGE_WORDS =
  /→|->|\bfrom\b|\bwas\b|previously|upgrade|bump|\bv?\d+\.\d+(?:\.\d+)?\s+to\s+v?\d/i;

function versionPattern(actual) {
  const name = escapeRegExp(actual.match);
  const lead = actual.kind === 'dependency' ? '(?<![\\w/.-])' : '(?<![\\w/@.-])';
  const label = actual.kind === 'node' ? 'node(?:\\.js)?' : name;
  return new RegExp(`${lead}${label}(?:@|\\s+)v?(\\d+\\.\\d+\\.\\d+)(?![\\w-]|\\.\\d)`, 'gi');
}

// --- collectors -------------------------------------------------------------

function collectDocs(ctx) {
  const notes = [];
  const result = {
    brokenLinks: [],
    missingPaths: [],
    missingCommands: [],
    unknownEnvVars: [],
    undocumentedEnvVars: [],
    versionMismatches: [],
    staleDocuments: [],
    notes,
  };
  const documents = ctx.files.filter((file) => classifyDocument(file) === 'scan');
  result.skippedRecords = ctx.files.filter((file) => classifyDocument(file) === 'record').length;
  result.skippedCreationPaths = 0;
  const packageDirs = ctx.guard(notes, 'workspace packages', () => workspaceDirectories(ctx), []);
  const existsUnder = (dirs, relative) =>
    dirs.some((dir) => exists(ctx, path.posix.join(dir, relative)));
  const repoRoot = ctx.repo.split(path.sep).join('/');
  const trackedTop = new Set(ctx.files.map((file) => file.split('/')[0]));
  const isTrackedTop = (segment) => trackedTop.has(segment);
  const parsed = [];
  for (const doc of documents) {
    const text = ctx.readText(doc);
    if (text !== null) parsed.push({ doc, text, lines: parseLines(text) });
  }

  const { scripts, manifests } = ctx.guard(notes, 'scripts', () => collectScripts(ctx), {
    scripts: new Set(),
    manifests: 0,
  });
  const actualVersions = ctx.guard(notes, 'versions', () => collectActualVersions(ctx), []);
  const versionPatterns = actualVersions.map((actual) => ({
    actual,
    regex: versionPattern(actual),
  }));
  const referenced = new Map(); // doc -> Set of referenced tracked non-document files
  const docEnvNames = []; // { doc, name, line }
  const documentedTokens = new Set();

  for (const { doc, text, lines } of parsed) {
    // A name a document both assigns and expands is the document's own variable.
    const assigned = new Set();
    const expanded = new Set();
    const computed = new Set();
    for (const entry of lines) {
      for (const piece of entry.fence ? [entry.text] : inlineSpans(entry.text)) {
        for (const m of piece.matchAll(/(?:^|[\s;&|(`'"])(?:export\s+)?([A-Z][A-Z0-9_]*)=/g))
          assigned.add(m[1]);
        for (const m of piece.matchAll(/\$\{?([A-Z][A-Z0-9_]*)/g)) expanded.add(m[1]);
        // A name set from a command's output, without export, is a shell variable.
        for (const m of piece.matchAll(/(?:^|[\s;&|(])([A-Z][A-Z0-9_]*)=(?:"?\$\(|`)/g)) {
          const before = piece.slice(0, m.index + m[0].indexOf(m[1]));
          if (!/\bexport\s+$/.test(before)) computed.add(m[1]);
        }
      }
    }
    const refs = new Set();
    referenced.set(doc, refs);
    const dir = path.posix.dirname(doc);
    const seenEnv = new Set();
    for (const token of text.match(/[A-Z][A-Z0-9_]*/g) || []) documentedTokens.add(token);

    for (const entry of lines) {
      const spans = entry.fence ? [] : inlineSpans(entry.text);
      const lineDirs = packageDirs.length ? directoriesNamedOnLine(spans, packageDirs) : [];

      // Links.
      if (!entry.fence) {
        const masked = maskSpans(entry.text);
        LINK_REGEX.lastIndex = 0;
        let match;
        while ((match = LINK_REGEX.exec(masked))) {
          const link = resolveLink(doc, match[1], repoRoot, isTrackedTop);
          if (!link) continue;
          if (!exists(ctx, link.relative)) {
            const inside = link.target.replace(/^\/+/, '');
            const found =
              existsUnder([...packageDirs, ...lineDirs], link.relative) ||
              existsUnder([...packageDirs, ...lineDirs], inside);
            if (!found)
              result.brokenLinks.push({
                doc,
                line: entry.line,
                target: link.target,
                key: link.relative,
              });
          } else if (
            ctx.tracked.has(link.relative) &&
            !DOC_EXTENSIONS.has(path.posix.extname(link.relative).toLowerCase())
          )
            refs.add(link.relative);
        }
      }

      // Paths in inline code.
      for (const span of spans) {
        if (!looksLikePath(span)) continue;
        const cleaned = span.replace(/^\.\//, '').replace(/#.*$/, '').replace(/\/+$/, '');
        if (!cleaned || !cleaned.includes('/')) continue;
        const segments = cleaned.split('/');
        if (segments.some((s) => s === '' || s === '.' || s === '..')) continue;
        // Only a path whose first folder is tracked here can be judged; build output and other projects cannot.
        if (!isTrackedTop(segments[0])) continue;
        const fromDoc = path.posix.join(dir, cleaned);
        const hit = exists(ctx, cleaned)
          ? cleaned
          : !fromDoc.startsWith('..') && exists(ctx, fromDoc)
            ? fromDoc
            : null;
        if (!hit) {
          if (existsUnder([...packageDirs, ...lineDirs], cleaned)) continue;
          if (CREATION_CUE.test(entry.text)) result.skippedCreationPaths++;
          else result.missingPaths.push({ doc, line: entry.line, path: span.replace(/^\.\//, '') });
        } else if (
          ctx.tracked.has(hit) &&
          isFile(ctx, hit) &&
          !DOC_EXTENSIONS.has(path.posix.extname(hit).toLowerCase())
        ) {
          refs.add(hit);
        }
      }

      // Commands.
      if (manifests > 0) {
        const pieces = entry.fence
          ? SHELL_LANGUAGES.has(entry.fence.lang) && !/^\s*#/.test(entry.text)
            ? [entry.text.replace(/\s#.*$/, '')]
            : []
          : spans;
        for (const piece of pieces) {
          for (const found of findInvocations(piece)) {
            if (!scripts.has(found.script))
              result.missingCommands.push({
                doc,
                line: entry.line,
                command: found.command,
                script: found.script,
              });
          }
        }
      }

      // Environment variables named in documents.
      const envSources = entry.fence ? [entry.text] : spans;
      for (const piece of envSources) {
        for (const name of piece.match(DOC_ENV_REGEX) || []) {
          if (isIgnoredEnv(name) || seenEnv.has(name)) continue;
          if (computed.has(name) || (assigned.has(name) && expanded.has(name))) continue;
          // An upper-case name is an environment variable only when it is used
          // as one: assigned, expanded, exported or read from the environment.
          const n = escapeRegExp(name);
          if (
            !new RegExp(
              `(^|[\\s;&|(\`'"])(export\\s+)?${n}=|\\$\\{?${n}\\b|env\\.${n}\\b|env\\[['"]${n}['"]\\]`,
            ).test(piece)
          )
            continue;
          if (/^(YOUR|MY|EXAMPLE|SOME)_/.test(name)) continue;
          seenEnv.add(name);
          docEnvNames.push({ doc, name, line: entry.line });
        }
      }

      // Versions.
      if (
        versionPatterns.length &&
        /\d+\.\d+\.\d+/.test(entry.text) &&
        !CHANGE_WORDS.test(entry.text)
      ) {
        const seen = new Set();
        for (const { actual, regex } of versionPatterns) {
          regex.lastIndex = 0;
          let match;
          while ((match = regex.exec(entry.text))) {
            const key = `${actual.name}\0${match[1]}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (!sameVersion(match[1], actual.version)) {
              result.versionMismatches.push({
                doc,
                line: entry.line,
                name: actual.name,
                documented: match[1],
                actual: actual.version,
                source: actual.source,
              });
            }
          }
        }
      }
    }
  }

  // Environment variables: documents against code.
  const codeFiles = ctx.sourceFiles.filter(
    (file) =>
      !DOC_EXTENSIONS.has(path.posix.extname(file).toLowerCase()) &&
      !LOCKFILES.has(path.posix.basename(file)) &&
      !file.split('/').includes('node_modules'),
  );
  if (docEnvNames.length) {
    const unresolved = new Set(docEnvNames.map((e) => e.name));
    for (const file of codeFiles) {
      if (!unresolved.size) break;
      const text = ctx.readText(file);
      if (text === null) continue;
      for (const name of [...unresolved]) if (text.includes(name)) unresolved.delete(name);
    }
    for (const entry of docEnvNames) {
      if (unresolved.has(entry.name))
        result.unknownEnvVars.push({ doc: entry.doc, line: entry.line, name: entry.name });
    }
  }

  const envFiles = ctx.files.filter((file) => path.posix.basename(file).startsWith('.env'));
  for (const file of envFiles) {
    const text = ctx.readText(file);
    if (text !== null)
      for (const token of text.match(/[A-Z][A-Z0-9_]*/g) || []) documentedTokens.add(token);
  }
  const reported = new Set();
  for (const file of codeFiles) {
    if (!CODE_EXTENSIONS.has(path.posix.extname(file).toLowerCase()) || isTestFile(file)) continue;
    const text = ctx.readText(file);
    if (text === null) continue;
    CODE_ENV_REGEX.lastIndex = 0;
    let match;
    while ((match = CODE_ENV_REGEX.exec(text))) {
      const name = match[1] || match[2] || match[3] || match[4] || match[5];
      if (reported.has(name) || isIgnoredEnv(name) || IGNORED_CODE_ENV.has(name)) continue;
      reported.add(name);
      if (!documentedTokens.has(name)) result.undocumentedEnvVars.push({ name, file });
    }
  }

  result.brokenLinks = groupMentions(result.brokenLinks, (e) => e.key).map(
    ({ key, ...entry }) => entry,
  );
  result.missingPaths = groupMentions(result.missingPaths, (e) => e.path);

  result.staleDocuments = ctx.guard(notes, 'history', () => collectStale(ctx, referenced), []);
  if (ctx.budgetHit())
    notes.push('stopped reading text files early (size limit reached); results may be incomplete');
  return result;
}

function collectStale(ctx, referenced) {
  try {
    ctx.git(ctx.repo, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  } catch {
    return [];
  }
  const out = ctx.git(ctx.repo, [
    '-c',
    'core.quotepath=false',
    'log',
    '--no-merges',
    '--format=%x01%cs',
    '--name-only',
    '-n',
    String(LOG_LIMIT),
    'HEAD',
  ]);
  const dates = new Map();
  let current = null;
  for (const line of out.split('\n')) {
    if (!line) continue;
    if (line.charCodeAt(0) === 1) current = line.slice(1).trim();
    else if (current && !dates.has(line)) dates.set(line, current);
  }
  const stale = [];
  for (const [doc, refs] of referenced) {
    // Platform files such as templates name files without describing them.
    if (doc.startsWith('.github/')) continue;
    const docDate = dates.get(doc);
    if (!docDate) continue;
    let changed = 0;
    let newest = null;
    for (const ref of [...refs].sort()) {
      const date = dates.get(ref);
      if (!date || date <= docDate) continue;
      changed++;
      if (!newest || date > newest.date) newest = { path: ref, date };
    }
    if (changed >= 1) stale.push({ doc, docDate, changedPaths: changed, newest });
  }
  stale.sort(
    (a, b) =>
      b.changedPaths - a.changedPaths ||
      (a.docDate < b.docDate ? -1 : a.docDate > b.docDate ? 1 : 0) ||
      (a.doc < b.doc ? -1 : 1),
  );
  return stale;
}

function docsCount(docs) {
  if (!docs) return 0;
  return (
    docs.brokenLinks.length +
    docs.missingPaths.length +
    docs.missingCommands.length +
    docs.unknownEnvVars.length +
    docs.undocumentedEnvVars.length +
    docs.versionMismatches.length +
    docs.staleDocuments.length
  );
}

module.exports = { collectDocs, docsCount };
