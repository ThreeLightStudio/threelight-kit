/**
 * `kit check`: read-only report of unfinished work in one repository or in
 * every repository under a workspace folder.
 *
 * Every git command runs without a shell, with --no-optional-locks, and with
 * cwd set to the scanned repository. Nothing here writes to a repository.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { collectRules } = require('./check-rules');
const { collectCleanup, cleanupCount } = require('./check-cleanup');
const { renderRemovals } = require('./check-remove');
const { collectDocs, docsCount } = require('./check-docs');
const { collectVersions, versionsCount, emptyVersions } = require('./check-versions');

const MAX_DEPTH = 4;
const DAY_MS = 24 * 60 * 60 * 1000;
const COLUMNS = ['work', 'rules', 'cleanup', 'docs', 'versions'];
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TEXT_BYTES = 64 * 1024 * 1024;
const LIST_CAP = 30;
const KIND_ORDER = ['modified', 'added', 'deleted', 'renamed', 'untracked', 'conflicted'];

// --- process helpers --------------------------------------------------------

function git(cwd, args) {
  return execFileSync('git', ['--no-optional-locks', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 256 * 1024 * 1024,
  });
}

function gitLines(cwd, args) {
  return git(cwd, args).split('\n').filter(Boolean);
}

/** Runs fn; on failure records a note and returns the fallback. */
function guard(notes, label, fn, fallback) {
  try {
    return fn();
  } catch (error) {
    const detail = String((error.stderr && error.stderr.toString()) || error.message || error)
      .trim()
      .split('\n')[0];
    notes.push(`${label}: ${detail}`);
    return fallback;
  }
}

function localDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function isoDate(iso) {
  return iso ? iso.slice(0, 10) : '';
}

// --- discovery --------------------------------------------------------------

function findGitTopLevel(directory) {
  try {
    return git(directory, ['rev-parse', '--show-toplevel']).trim() || null;
  } catch {
    return null;
  }
}

function discoverRepositories(root) {
  const found = [];
  function walk(dir, depth) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const child = path.join(dir, entry.name);
      let gitEntry = null;
      try {
        gitEntry = fs.lstatSync(path.join(child, '.git'));
      } catch {
        gitEntry = null;
      }
      if (gitEntry && gitEntry.isDirectory()) {
        found.push(child);
        continue;
      }
      if (gitEntry) continue; // .git file: linked worktree or submodule
      if (depth + 1 < MAX_DEPTH) walk(child, depth + 1);
    }
  }
  walk(root, 0);
  return found;
}

// --- collectors -------------------------------------------------------------

function collectBranch(repo, notes) {
  let name = null;
  let detached = false;
  const head = guard(
    notes,
    'branch',
    () => {
      try {
        return { name: git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']).trim() };
      } catch {
        return { sha: git(repo, ['rev-parse', '--short', 'HEAD']).trim() };
      }
    },
    null,
  );
  if (head && head.name) name = head.name;
  else if (head) {
    name = head.sha;
    detached = true;
  }
  let upstream = null;
  let ahead = null;
  let behind = null;
  try {
    upstream =
      git(repo, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']).trim() ||
      null;
  } catch {
    upstream = null;
  }
  if (upstream) {
    guard(notes, 'ahead/behind', () => {
      const [a, b] = git(repo, ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'])
        .trim()
        .split(/\s+/)
        .map(Number);
      ahead = a;
      behind = b;
    });
  }
  return { name, detached, upstream, ahead, behind };
}

function collectDefaultBranch(repo) {
  try {
    const target = git(repo, ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD']).trim();
    if (target) {
      try {
        git(repo, ['rev-parse', '--verify', '--quiet', `refs/remotes/${target}`]);
        return { name: target, localName: target.replace(/^origin\//, '') };
      } catch {
        // dangling origin/HEAD: fall through to local names
      }
    }
  } catch {
    // not set
  }
  for (const candidate of ['main', 'master']) {
    try {
      git(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${candidate}`]);
      return { name: candidate, localName: candidate };
    } catch {
      // try next
    }
  }
  return null;
}

function collectLastCommits(repo, notes) {
  return guard(
    notes,
    'last commits',
    () => {
      // A repository with no commits yet has no log; that is not a failure.
      try {
        git(repo, ['rev-parse', '--verify', '--quiet', 'HEAD']);
      } catch {
        return [];
      }
      const out = git(repo, ['log', '-3', '--format=%h%x00%cI%x00%s']);
      return out
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [sha, date, subject] = line.split('\0');
          return { sha, date, subject };
        });
    },
    [],
  );
}

function classify(xy) {
  const [x, y] = xy;
  if (xy === '??') return 'untracked';
  if (x === 'U' || y === 'U' || xy === 'AA' || xy === 'DD') return 'conflicted';
  if (x === 'R' || y === 'R') return 'renamed';
  if (x === 'D' || y === 'D') return 'deleted';
  if (x === 'A' || y === 'A' || x === 'C' || y === 'C') return 'added';
  return 'modified';
}

function parseStatus(output) {
  const parts = output.split('\0');
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (!entry) continue;
    const xy = entry.slice(0, 2);
    const file = entry.slice(3);
    if (xy[0] === 'R' || xy[0] === 'C' || xy[1] === 'R' || xy[1] === 'C') i++; // skip original path
    files.push({ path: file, kind: classify(xy) });
  }
  return files;
}

function readStatus(cwd) {
  return parseStatus(git(cwd, ['status', '--porcelain=v1', '-z', '--untracked-files=all']));
}

function locationOf(file) {
  const dir = path.posix.dirname(file);
  if (dir === '.') return '.';
  return dir.split('/').slice(0, 2).join('/');
}

function collectUncommitted(repo, notes) {
  const files = guard(notes, 'uncommitted changes', () => readStatus(repo), []);
  const groups = new Map();
  let oldest = null;
  let newest = null;
  const mtimes = [];
  for (const file of files) {
    let mtime = null;
    try {
      mtime = fs.lstatSync(path.join(repo, file.path)).mtime;
    } catch {
      mtime = null;
    }
    const date = mtime ? localDate(mtime) : 'deleted';
    if (mtime) {
      mtimes.push(mtime);
      if (!oldest || mtime < oldest) oldest = mtime;
      if (!newest || mtime > newest) newest = mtime;
    }
    const location = locationOf(file.path);
    const key = `${date}\0${location}`;
    if (!groups.has(key)) groups.set(key, { date, location, files: 0, kinds: {}, examples: [] });
    const group = groups.get(key);
    group.files++;
    group.kinds[file.kind] = (group.kinds[file.kind] || 0) + 1;
    if (group.examples.length < 5) group.examples.push(file.path);
  }
  const sorted = [...groups.values()].sort((a, b) => {
    if ((a.date === 'deleted') !== (b.date === 'deleted')) return a.date === 'deleted' ? 1 : -1;
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.location < b.location ? -1 : a.location > b.location ? 1 : 0;
  });
  return {
    total: files.length,
    oldest: oldest ? oldest.toISOString() : null,
    newest: newest ? newest.toISOString() : null,
    groups: sorted,
    _oldest: oldest,
    _newest: newest,
  };
}

function collectStashes(repo, notes) {
  return guard(
    notes,
    'stashes',
    () => {
      const out = git(repo, ['stash', 'list', '--format=%gd%x00%cI%x00%gs%x1e']);
      const records = out
        .split('\x1e')
        .map((r) => r.replace(/^\n+/, ''))
        .filter(Boolean);
      return records.map((record) => {
        const [ref, created, subject] = record.split('\0');
        let branch = null;
        let message = subject;
        let match = /^WIP on ([^:]+): (.*)$/s.exec(subject);
        if (match) {
          branch = match[1];
          message = match[2];
        } else if ((match = /^On ([^:]+): (.*)$/s.exec(subject))) {
          branch = match[1];
          message = match[2];
        }
        let fileCount = null;
        try {
          fileCount = gitLines(repo, [
            'stash',
            'show',
            '--name-only',
            '--include-untracked',
            ref,
          ]).length;
        } catch {
          try {
            fileCount = gitLines(repo, ['stash', 'show', '--name-only', ref]).length;
          } catch {
            notes.push(`stash ${ref}: could not count files`);
          }
        }
        return { ref, created, branch, message, files: fileCount };
      });
    },
    [],
  );
}

function isAncestor(repo, ancestor, descendant) {
  try {
    git(repo, ['merge-base', '--is-ancestor', ancestor, descendant]);
    return true;
  } catch (error) {
    if (error.status === 1) return false;
    throw error;
  }
}

const SQUASH_SEARCH_LIMIT = 1000;

function patchIds(repo, diff) {
  if (!diff.trim()) return [];
  return execFileSync('git', ['--no-optional-locks', 'patch-id', '--stable'], {
    cwd: repo,
    input: diff,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: 256 * 1024 * 1024,
  })
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split(' ')[0]);
}

/**
 * Whether `branch` is in `base`: 'merged' when it is an ancestor, 'squashed' when one commit on
 * `base` since they parted carries the whole change of the branch (a squash merge), else false.
 * Read-only: patch ids are computed from diffs, no object is written.
 */
function mergedInto(repo, branch, base) {
  if (isAncestor(repo, branch, base)) return 'merged';
  let mergeBase;
  try {
    mergeBase = git(repo, ['merge-base', base, branch]).trim();
  } catch (error) {
    if (error.status === 1) return false; // no common history
    throw error;
  }
  const diffArgs = ['--no-color', '--no-ext-diff', '--no-textconv'];
  const [own] = patchIds(repo, git(repo, ['diff', ...diffArgs, mergeBase, branch]));
  if (!own) return false;
  const onBase = patchIds(
    repo,
    git(repo, [
      'log',
      '-p',
      '--no-merges',
      ...diffArgs,
      `--max-count=${SQUASH_SEARCH_LIMIT}`,
      `${mergeBase}..${base}`,
    ]),
  );
  return onBase.includes(own) ? 'squashed' : false;
}

function collectWorktrees(repo, defaultBranch, notes) {
  return guard(
    notes,
    'worktrees',
    () => {
      const out = git(repo, ['worktree', 'list', '--porcelain']);
      const blocks = out
        .split(/\n\n+/)
        .map((b) => b.trim())
        .filter(Boolean);
      const entries = blocks.map((block) => {
        const entry = {
          path: null,
          head: null,
          branch: null,
          detached: false,
          bare: false,
          prunable: false,
        };
        for (const line of block.split('\n')) {
          if (line.startsWith('worktree ')) entry.path = line.slice(9);
          else if (line.startsWith('HEAD ')) entry.head = line.slice(5);
          else if (line.startsWith('branch '))
            entry.branch = line.slice(7).replace(/^refs\/heads\//, '');
          else if (line === 'detached') entry.detached = true;
          else if (line === 'bare') entry.bare = true;
          else if (line.startsWith('prunable')) entry.prunable = true;
        }
        return entry;
      });
      let selfReal = repo;
      try {
        selfReal = fs.realpathSync(repo);
      } catch {
        // keep as is
      }
      const linked = entries.slice(1).filter((entry) => {
        try {
          return fs.realpathSync(entry.path) !== selfReal;
        } catch {
          return true;
        }
      });
      return linked.map((entry) => {
        const result = {
          path: entry.path,
          branch: entry.branch,
          detached: entry.detached || !entry.branch,
          head: entry.head ? entry.head.slice(0, 7) : null,
          lastCommit: null,
          state: 'ok',
          uncommitted: null,
          merged: 'unknown',
        };
        if (entry.head) {
          try {
            result.lastCommit = git(repo, ['log', '-1', '--format=%cI', entry.head]).trim() || null;
          } catch {
            result.lastCommit = null;
          }
        }
        if (entry.prunable) result.state = 'prunable';
        else if (!fs.existsSync(entry.path)) result.state = 'missing';
        else {
          try {
            result.uncommitted = readStatus(entry.path).length;
          } catch (error) {
            notes.push(`worktree ${entry.path}: ${String(error.message).split('\n')[0]}`);
          }
        }
        if (defaultBranch) {
          try {
            const how = mergedInto(repo, entry.branch || entry.head, defaultBranch.name);
            result.merged = how ? 'yes' : 'no';
            if (how === 'squashed') result.squashed = true;
          } catch {
            result.merged = 'unknown';
          }
        }
        return result;
      });
    },
    [],
  );
}

function collectUnmergedBranches(repo, current, defaultBranch, notes) {
  return guard(
    notes,
    'branches',
    () => {
      const format =
        '%(refname:short)%00%(upstream:short)%00%(upstream:track)%00%(committerdate:iso-strict)%00%(subject)';
      const lines = git(repo, ['for-each-ref', `--format=${format}`, 'refs/heads'])
        .split('\n')
        .filter(Boolean);
      const result = [];
      for (const line of lines) {
        const [name, upstreamName, track, date, subject] = line.split('\0');
        if (defaultBranch) {
          if (name === defaultBranch.localName) continue;
          let merged = false;
          try {
            merged = Boolean(mergedInto(repo, name, defaultBranch.name));
          } catch (error) {
            notes.push(`branch ${name}: ${String(error.message).split('\n')[0]}`);
            continue;
          }
          if (merged) continue;
        } else if (name === current.name && !current.detached) continue;
        let ahead = null;
        if (defaultBranch) {
          try {
            ahead = Number(
              git(repo, ['rev-list', '--count', `${defaultBranch.name}..${name}`]).trim(),
            );
          } catch {
            ahead = null;
          }
        }
        let upstream = 'none';
        if (/gone/.test(track)) upstream = 'gone';
        else if (upstreamName) upstream = upstreamName;
        result.push({ name, lastCommit: date, subject, ahead, upstream });
      }
      return result;
    },
    [],
  );
}

function collectDecisionRecords(repo, uncommitted, notes) {
  if (!uncommitted._oldest || !uncommitted._newest) return [];
  const from = uncommitted._oldest.getTime() - DAY_MS;
  const to = uncommitted._newest.getTime() + DAY_MS;
  return guard(
    notes,
    'decision records',
    () => {
      const listed = git(repo, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])
        .split('\0')
        .filter(Boolean);
      const records = [];
      for (const file of new Set(listed)) {
        const segments = file.split('/');
        if (segments.includes('node_modules')) continue;
        if (!segments.slice(0, -1).includes('decisions')) continue;
        let mtime;
        try {
          mtime = fs.statSync(path.join(repo, file)).mtime;
        } catch {
          continue;
        }
        if (mtime.getTime() >= from && mtime.getTime() <= to) records.push({ path: file, mtime });
      }
      records.sort((a, b) => a.mtime - b.mtime || (a.path < b.path ? -1 : 1));
      return records
        .slice(0, 10)
        .map((r) => ({ path: r.path, mtime: r.mtime.toISOString(), date: localDate(r.mtime) }));
    },
    [],
  );
}

function collectPullRequests(repo, notes) {
  try {
    execFileSync('gh', ['--version'], { stdio: 'ignore', timeout: 10000 });
  } catch {
    notes.push('pull requests: gh is not available; skipped');
    return null;
  }
  try {
    const out = execFileSync(
      'gh',
      ['pr', 'list', '--state', 'all', '--limit', '200', '--json', 'number,state,headRefName,url'],
      { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 },
    );
    const byBranch = new Map();
    for (const pr of JSON.parse(out)) {
      const existing = byBranch.get(pr.headRefName);
      const better =
        !existing ||
        (pr.state === 'OPEN' && existing.state !== 'OPEN') ||
        (pr.state === existing.state && pr.number > existing.number);
      if (better)
        byBranch.set(pr.headRefName, {
          number: pr.number,
          state: pr.state.toLowerCase(),
          url: pr.url,
        });
    }
    return byBranch;
  } catch (error) {
    const detail = String((error.stderr && error.stderr.toString()) || error.message)
      .trim()
      .split('\n')[0];
    notes.push(`pull requests: ${detail}`);
    return null;
  }
}

// --- columns and shared context ---------------------------------------------

/** Parses `--only work,rules`; throws a usage error for unknown or empty names. */
function parseColumns(value) {
  if (value === undefined || value === null) return [...COLUMNS];
  const names = String(value)
    .split(',')
    .map((n) => n.trim());
  const bad = names.filter((n) => !COLUMNS.includes(n));
  if (!names.length || bad.length) {
    throw new Error(
      `Unknown column for --only: ${bad.length ? bad.map((n) => JSON.stringify(n)).join(', ') : '(empty)'}. Use a comma-separated subset of ${COLUMNS.join(',')}.`,
    );
  }
  return COLUMNS.filter((c) => names.includes(c));
}

function readPackage(repo) {
  const file = path.join(repo, 'package.json');
  if (!fs.existsSync(file)) return { exists: false, data: null, error: null };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data))
      throw new Error('not a JSON object');
    return { exists: true, data, error: null };
  } catch (error) {
    return { exists: true, data: null, error: String(error.message).split('\n')[0] };
  }
}

/** Reads a text file under the repository; null when too large, binary or unreadable. */
function makeTextReader(repo, state) {
  const cache = new Map();
  return (file) => {
    if (cache.has(file)) return cache.get(file);
    let text = null;
    try {
      const full = path.join(repo, file);
      const stat = fs.statSync(full);
      if (stat.isFile() && stat.size <= MAX_FILE_BYTES) {
        if (state.bytes + stat.size > MAX_TEXT_BYTES) state.hit = true;
        else {
          state.bytes += stat.size;
          const buffer = fs.readFileSync(full);
          if (!buffer.subarray(0, 8000).includes(0)) text = buffer.toString('utf8');
        }
      }
    } catch {
      text = null;
    }
    cache.set(file, text);
    return text;
  };
}

// --- per repository ---------------------------------------------------------

/** The context shared by the collectors that read files; also used by `kit record`. */
function buildContext(repo, notes, options) {
  const files = guard(
    notes,
    'tracked files',
    () => git(repo, ['ls-files', '-z']).split('\0').filter(Boolean),
    [],
  );
  // Files not committed yet still use dependencies, so a search for uses also reads them.
  const untracked = guard(
    notes,
    'untracked files',
    () =>
      git(repo, ['ls-files', '-z', '--others', '--exclude-standard']).split('\0').filter(Boolean),
    [],
  );
  const sourceFiles = files.concat(untracked);
  const textState = { bytes: 0, hit: false };
  const pkg = readPackage(repo);
  if (pkg.error) notes.push(`package.json: ${pkg.error}`);
  return {
    repo,
    git,
    gitLines,
    guard,
    isAncestor,
    mergedInto,
    notes,
    options,
    pkg,
    files,
    tracked: new Set(files),
    sourceFiles,
    readText: makeTextReader(repo, textState),
    budgetHit: () => textState.hit,
  };
}

function inspectRepository(repo, name, options) {
  const notes = [];
  const columns = options.columns || COLUMNS;
  const has = (column) => columns.includes(column);
  const branch = collectBranch(repo, notes);
  const defaultBranch = collectDefaultBranch(repo);
  const lastCommits = collectLastCommits(repo, notes);
  const uncommitted = has('work')
    ? collectUncommitted(repo, notes)
    : { total: 0, oldest: null, newest: null, groups: [], _oldest: null, _newest: null };
  const stashes = has('work') ? collectStashes(repo, notes) : [];
  const worktrees =
    has('work') || has('cleanup') ? collectWorktrees(repo, defaultBranch, notes) : [];
  const unmerged = has('work') ? collectUnmergedBranches(repo, branch, defaultBranch, notes) : [];
  const decisions = has('work') ? collectDecisionRecords(repo, uncommitted, notes) : [];

  if (options.remote && has('work')) {
    const prs = collectPullRequests(repo, notes);
    const attach = (item, branchName) => {
      item.pr = (prs && branchName && prs.get(branchName)) || null;
    };
    attach(branch, branch.detached ? null : branch.name);
    for (const w of worktrees) attach(w, w.branch);
    for (const b of unmerged) attach(b, b.name);
  }

  let rules;
  let cleanup;
  let docs;
  let versions;
  if (has('rules') || has('cleanup') || has('docs') || has('versions')) {
    const ctx = buildContext(repo, notes, options);
    Object.assign(ctx, {
      branch,
      defaultBranch,
      worktrees,
      removals: (options.removalPlan && options.removalPlan.get(repo)) || [],
      single: Boolean(options.single),
    });
    if (has('rules')) rules = guard(notes, 'rules', () => collectRules(ctx), []);
    if (has('cleanup'))
      cleanup = guard(notes, 'cleanup', () => collectCleanup(ctx), emptyCleanup());
    if (has('docs')) docs = guard(notes, 'docs', () => collectDocs(ctx), emptyDocs());
    if (has('versions'))
      versions = guard(notes, 'versions', () => collectVersions(ctx), emptyVersions());
  }

  const unfinished =
    has('work') &&
    (uncommitted.total > 0 ||
      stashes.length > 0 ||
      worktrees.length > 0 ||
      unmerged.length > 0 ||
      (branch.ahead || 0) > 0);
  const findings =
    unfinished ||
    rulesToLookAt(rules).length > 0 ||
    cleanupCount(cleanup) > 0 ||
    docsCount(docs) > 0 ||
    versionsCount(versions) > 0;

  const { _oldest, _newest, ...uncommittedPublic } = uncommitted;
  const result = {
    name,
    path: repo,
    unfinished,
    findings,
    branch,
    defaultBranch: defaultBranch ? defaultBranch.name : null,
    lastCommits,
    uncommitted: uncommittedPublic,
    stashes,
    worktrees: has('work') ? worktrees : [],
    unmergedBranches: unmerged,
    decisionRecords: decisions,
  };
  if (rules) result.rules = rules;
  if (cleanup) result.cleanup = cleanup;
  if (docs) result.docs = docs;
  if (versions) result.versions = versions;
  result.notes = notes;
  return result;
}

function emptyCleanup() {
  return {
    mergedBranches: [],
    worktrees: [],
    unusedDependencies: [],
    unlinkedDocuments: [],
    unimportedFiles: [],
    removals: [],
    notes: [],
  };
}

function emptyDocs() {
  return {
    brokenLinks: [],
    missingPaths: [],
    missingCommands: [],
    unknownEnvVars: [],
    undocumentedEnvVars: [],
    versionMismatches: [],
    staleDocuments: [],
    notes: [],
    skippedRecords: 0,
    skippedCreationPaths: 0,
  };
}

function rulesToLookAt(rules) {
  return (rules || []).filter((r) => r.state === 'missing' || r.state === 'different');
}

// --- entry point ------------------------------------------------------------

/**
 * Decides which repository answers each `--remove` target. A path that exists
 * under the current directory inside one scanned repository belongs to that
 * repository only; anything else is looked up in every repository.
 */
function planRemovals(removals, dirs, cwd) {
  const plan = new Map(dirs.map((dir) => [dir, []]));
  const real = (p) => {
    try {
      return fs.realpathSync(p);
    } catch {
      return null;
    }
  };
  const roots = dirs.map((dir) => ({ dir, real: real(dir) || dir }));
  for (const raw of new Set(removals)) {
    const found = real(path.resolve(cwd, raw));
    const owner =
      found && roots.find((r) => found !== r.real && found.startsWith(r.real + path.sep));
    if (owner) plan.get(owner.dir).push(path.relative(owner.real, found).split(path.sep).join('/'));
    else for (const dir of dirs) plan.get(dir).push(raw);
  }
  return plan;
}

function runCheck(directory, rawOptions = {}) {
  const options = { ...rawOptions, columns: rawOptions.columns || parseColumns(rawOptions.only) };
  options.removals = options.removals || [];
  if (options.removals.length && !options.columns.includes('cleanup'))
    throw new Error('--remove needs the cleanup column');
  const scanned = path.resolve(directory || '.');
  let stat;
  try {
    stat = fs.statSync(scanned);
  } catch {
    throw new Error(`Directory does not exist: ${scanned}`);
  }
  if (!stat.isDirectory()) throw new Error(`Not a directory: ${scanned}`);

  const top = findGitTopLevel(scanned);
  let repos;
  let single = false;
  if (top) {
    single = true;
    repos = [{ dir: top, name: path.basename(top) }];
  } else {
    repos = discoverRepositories(scanned).map((dir) => ({
      dir,
      name: path.relative(scanned, dir).split(path.sep).join('/'),
    }));
  }
  const planned = {
    ...options,
    single,
    removalPlan: planRemovals(
      options.removals || [],
      repos.map((r) => r.dir),
      process.cwd(),
    ),
  };
  const repositories = repos.map(({ dir, name }) => {
    try {
      return inspectRepository(dir, name, planned);
    } catch (error) {
      return {
        name,
        path: dir,
        unfinished: false,
        findings: false,
        branch: { name: null, detached: false, upstream: null, ahead: null, behind: null },
        defaultBranch: null,
        lastCommits: [],
        uncommitted: { total: 0, oldest: null, newest: null, groups: [] },
        stashes: [],
        worktrees: [],
        unmergedBranches: [],
        decisionRecords: [],
        ...(options.columns.includes('rules') ? { rules: [] } : {}),
        ...(options.columns.includes('cleanup') ? { cleanup: emptyCleanup() } : {}),
        ...(options.columns.includes('docs') ? { docs: emptyDocs() } : {}),
        ...(options.columns.includes('versions') ? { versions: emptyVersions() } : {}),
        notes: [`inspection failed: ${String(error.message).split('\n')[0]}`],
      };
    }
  });
  return {
    scanned: single ? top : scanned,
    generatedAt: new Date().toISOString(),
    single,
    columns: options.columns,
    repositories,
  };
}

// --- rendering --------------------------------------------------------------

function cell(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ');
}

function table(headers, rows) {
  const lines = [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`];
  for (const row of rows) lines.push(`| ${row.map(cell).join(' | ')} |`);
  return lines;
}

function kindsText(kinds) {
  return KIND_ORDER.filter((k) => kinds[k])
    .map((k) => `${kinds[k]} ${k}`)
    .join(', ');
}

function prText(pr) {
  return pr ? `#${pr.number} ${pr.state} ${pr.url}` : '-';
}

function capped(items, render) {
  const lines = items.slice(0, LIST_CAP).map(render);
  if (items.length > LIST_CAP) lines.push(`- … and ${items.length - LIST_CAP} more`);
  return lines;
}

function renderRules(rules) {
  const out = [];
  const look = rulesToLookAt(rules);
  out.push(look.length ? `### Rules (${look.length} to look at)` : '### Rules (all OK)', '');
  if (look.length)
    out.push(
      ...table(
        ['Rule', 'State', 'Detail'],
        look.map((r) => [`\`${r.id}\``, r.state, r.detail]),
      ),
      '',
    );
  const ok = rules.filter((r) => r.state === 'ok').map((r) => r.id);
  const na = rules.filter((r) => r.state === 'n/a').map((r) => r.id);
  if (ok.length) out.push(`OK: ${ok.join(', ')}`, '');
  // A passing rule's detail is shown only when it says something was left unjudged.
  const notes = rules.filter((r) => r.state === 'ok' && /not judged/.test(r.detail || ''));
  for (const r of notes) out.push(`\`${r.id}\`: ${r.detail}`, '');
  if (na.length) out.push(`Not applicable: ${na.join(', ')}`, '');
  return out;
}

function renderCleanup(cleanup) {
  const out = [];
  const count = cleanupCount(cleanup);
  const removals = cleanup.removals || [];
  if (count === 0 && removals.length) out.push('### Cleanup', '');
  if (count > 0) {
    out.push(`### Cleanup (${count} ${count === 1 ? 'candidate' : 'candidates'})`, '');
    if (cleanup.mergedBranches.length) {
      out.push('**Merged branches**', '');
      out.push(
        ...capped(
          cleanup.mergedBranches,
          (b) =>
            `- \`${b.name}\` (last commit ${b.lastCommit}${b.squashed ? ', squash-merged' : ''}${b.upstreamGone ? ', upstream gone' : ''})`,
        ),
        '',
      );
    }
    if (cleanup.worktrees.length) {
      out.push('**Worktrees**', '');
      out.push(
        ...capped(
          cleanup.worktrees,
          (w) => `- \`${w.path}\`${w.branch ? ` (\`${w.branch}\`)` : ''}: ${w.reason}`,
        ),
        '',
      );
    }
    if (cleanup.unusedDependencies.length) {
      out.push('**Dependencies with no reference found**', '');
      out.push(
        ...capped(
          cleanup.unusedDependencies,
          (d) => `- \`${d.name}\` (${d.section} in \`${d.manifest}\`)`,
        ),
        '',
      );
    }
    if (cleanup.unlinkedDocuments.length) {
      out.push('**Documents nothing links to**', '');
      out.push(
        ...capped(cleanup.unlinkedDocuments, (d) =>
          d.directory !== undefined
            ? `- \`${d.directory}/\`: ${d.count} documents`
            : `- \`${d.path}\`${d.date ? ` (last commit ${d.date})` : ''}`,
        ),
        '',
      );
    }
    if ((cleanup.unimportedFiles || []).length) {
      out.push('**Source files nothing imports**', '');
      out.push(
        ...capped(
          cleanup.unimportedFiles,
          (f) => `- \`${f.file}\`${f.lastCommit ? ` (last commit ${f.lastCommit})` : ''}`,
        ),
        '',
      );
    }
  }
  if (removals.length) out.push(...renderRemovals(removals));
  if (cleanup.notes.length) {
    if (count === 0 && !removals.length) out.push('### Cleanup notes', '');
    for (const note of cleanup.notes) out.push(`- ${note}`);
    out.push('');
  }
  return out;
}

function mentionsText(mentions) {
  if (!mentions || mentions.length < 2) return '';
  const documents = new Set(mentions.map((m) => m.file)).size;
  return ` (${mentions.length} mentions in ${documents} ${documents === 1 ? 'document' : 'documents'})`;
}

function renderDocs(docs) {
  const out = [];
  const count = docsCount(docs);
  if (count > 0) {
    out.push(`### Documents against code (${count} to look at)`, '');
    if (docs.brokenLinks.length) {
      out.push('**Links that lead nowhere**', '');
      out.push(
        ...capped(
          docs.brokenLinks,
          (d) => `- \`${d.doc}:${d.line}\` → \`${d.target}\`${mentionsText(d.mentions)}`,
        ),
        '',
      );
    }
    if (docs.missingPaths.length) {
      out.push('**Paths that do not exist**', '');
      out.push(
        ...capped(
          docs.missingPaths,
          (d) => `- \`${d.doc}:${d.line}\` → \`${d.path}\`${mentionsText(d.mentions)}`,
        ),
        '',
      );
    }
    if (docs.missingCommands.length) {
      out.push('**Commands with no matching script**', '');
      out.push(
        ...capped(
          docs.missingCommands,
          (d) => `- \`${d.doc}:${d.line}\` \`${d.command}\` (no script \`${d.script}\`)`,
        ),
        '',
      );
    }
    if (docs.unknownEnvVars.length) {
      out.push('**Environment variables found in no code**', '');
      out.push(...capped(docs.unknownEnvVars, (d) => `- \`${d.doc}:${d.line}\` \`${d.name}\``), '');
    }
    if (docs.undocumentedEnvVars.length) {
      out.push('**Environment variables read in code but documented nowhere**', '');
      out.push(
        ...capped(docs.undocumentedEnvVars, (d) => `- \`${d.name}\` (read in \`${d.file}\`)`),
        '',
      );
    }
    if (docs.versionMismatches.length) {
      out.push('**Versions that differ**', '');
      out.push(
        ...capped(
          docs.versionMismatches,
          (d) =>
            `- \`${d.doc}:${d.line}\` ${d.name} ${d.documented}, actual ${d.actual} (\`${d.source}\`)`,
        ),
        '',
      );
    }
    if (docs.staleDocuments.length) {
      out.push('**Documents older than the files they point to**', '');
      out.push(
        ...capped(
          docs.staleDocuments,
          (d) =>
            `- \`${d.doc}\` (${d.docDate}): ${d.changedPaths} referenced ${d.changedPaths === 1 ? 'file' : 'files'} changed later, newest \`${d.newest.path}\` on ${d.newest.date}`,
        ),
        '',
      );
    }
  }
  if (count > 0 && docs.skippedRecords) {
    out.push(
      `${docs.skippedRecords} point-in-time ${docs.skippedRecords === 1 ? 'document was' : 'documents were'} not read (dated, archived, issue or log files).`,
      '',
    );
  }
  if (count > 0 && docs.skippedCreationPaths) {
    out.push(
      `${docs.skippedCreationPaths} missing ${docs.skippedCreationPaths === 1 ? 'path was' : 'paths were'} not listed because the sentence says to create them.`,
      '',
    );
  }
  if (docs.notes.length) {
    if (count === 0) out.push('### Documents notes', '');
    for (const note of docs.notes) out.push(`- ${note}`);
    out.push('');
  }
  return out;
}

function nameAt(item) {
  return item.version ? `${item.name}@${item.version}` : item.name;
}

function defectText(d) {
  const ids = d.advisories.length ? ` (${d.advisories.join(', ')})` : '';
  return `${d.reason}${ids}`;
}

function renderDefects(defects) {
  return table(
    ['Package', 'Version', 'Severity', 'Defect', 'From'],
    defects.map((d) => [d.package, d.version, d.severity, defectText(d), d.source]),
  );
}

function renderComparison(stack, r) {
  const out = [];
  const different = stack.differences.filter((d) => d.kind !== 'absent');
  const absent = stack.differences.filter((d) => d.kind === 'absent');
  const tooFar = stack.same === 0 && stack.total > 0;
  if (tooFar) out.push('Too far apart to compare item by item.', '');
  if (different.length && !tooFar) {
    out.push(
      ...table(
        ['Item', 'Yours', 'Recorded', 'Compared'],
        different.map((d) => [d.name, d.yours, d.recorded, d.compared]),
      ),
      '',
    );
  }
  if (absent.length && !tooFar)
    out.push(
      `In the record but not in this project: ${absent.map((d) => `\`${d.name}\``).join(', ')}`,
      '',
    );
  if (!stack.differences.length) {
    out.push(`On a verified combination: \`${r.id}\` (${r.level}).`, '');
  }
  return out;
}

function renderVersions(versions, options) {
  const out = [];
  const count = versionsCount(versions);
  if (
    !count &&
    !(options.targets || []).length &&
    !versions.notes.length &&
    !versions.records.length
  )
    return out;
  out.push(count > 0 ? `### Versions (${count} to look at)` : '### Versions', '');

  const { runtime } = versions.combination;
  const parts = [];
  if (runtime.node) parts.push(`Node ${runtime.node} (${runtime.nodeSource})`);
  if (runtime.packageManager)
    parts.push(
      `${runtime.packageManager}${runtime.packageManagerVersion ? ` ${runtime.packageManagerVersion}` : ''}`,
    );
  if (parts.length) out.push(parts.join(', '), '');

  for (const stack of versions.records) {
    const r = stack.record;
    const noun = r.successes === 1 ? 'success' : 'successes';
    const usedFor = r.usedFor ? `, used for ${r.usedFor}` : '';
    out.push(
      `Closest verified record: \`${r.id}\` (${r.level}, ${r.date}, ${r.successes} ${noun}${usedFor}): ${stack.same} of ${stack.total} the same.`,
      '',
    );
    out.push(...renderComparison(stack, r));
    if (r.defects.length) {
      out.push(`Known defects in \`${r.id}\`:`, '', ...renderDefects(r.defects), '');
    }
    if (stack.noSuccessor)
      out.push(
        `Warning: \`${r.id}\` has known defects and no verified successor yet. It stays a verified record; raise the affected packages as the versions procedure describes, and report the combination that passes.`,
        '',
      );
    if (stack.successor) {
      const next = stack.successor;
      const end = next.record;
      out.push(
        `\`${r.id}\` is superseded by ${next.chain.map((id) => `\`${id}\``).join(' → ')}.`,
        '',
        ...next.reasons.map((x) => `- \`${x.id}\`: ${x.reason}`),
        '',
        `Against \`${end.id}\` (${end.level}, ${end.date}${end.usedFor ? `, used for ${end.usedFor}` : ''}): ${next.same} of ${next.total} the same.`,
        '',
        ...renderComparison(next, end),
      );
      if (end.defects.length)
        out.push(`Known defects in \`${end.id}\`:`, '', ...renderDefects(end.defects), '');
    }
    if (r.recommendation)
      out.push(`Recommended when: ${r.recommendation.when}. Why: ${r.recommendation.why}`, '');
  }

  if (versions.engineConflicts.length) {
    out.push('**Installed packages that do not accept this Node**', '');
    out.push(
      ...capped(
        versions.engineConflicts,
        (c) => `- \`${c.name}@${c.version}\` requires Node \`${c.range}\``,
      ),
      '',
    );
  }
  if (versions.peerConflicts.length) {
    out.push('**Peer dependencies that do not fit**', '');
    out.push(
      ...capped(
        versions.peerConflicts,
        (c) =>
          `- \`${c.name}@${c.version}\` needs \`${c.peer}\` \`${c.range}\`${c.installedPeer ? `; installed \`${c.installedPeer}\`` : '; not installed'}`,
      ),
      '',
    );
  }

  for (const target of versions.targets) {
    const now = target.current
      ? `now ${target.current}`
      : target.kind === 'node'
        ? 'no Node version set'
        : 'not declared';
    out.push(
      `**Target \`${target.target}\`** (${now}${target.majorChange ? ', major change' : ''})`,
      '',
    );
    if (target.kind === 'node') {
      if (target.blocked.length)
        out.push(
          ...capped(target.blocked, (b) => `- \`${nameAt(b)}\` requires Node \`${b.range}\``),
        );
      else out.push('- Nothing installed or declared here rules this Node version out.');
    } else {
      if (target.declaredIn.length)
        out.push(`- Declared in: ${target.declaredIn.map((m) => `\`${m}\``).join(', ')}`);
      if (target.peerBlocked.length)
        out.push(
          ...capped(
            target.peerBlocked,
            (b) =>
              `- \`${nameAt(b)}\` needs \`${target.target.slice(0, target.target.lastIndexOf('@'))}\` \`${b.range}\``,
          ),
        );
      else if (target.current)
        out.push('- No installed package declares a peer range that rules this version out.');
      if (target.usage.files)
        out.push(
          `- Used in ${target.usage.files} ${target.usage.files === 1 ? 'file' : 'files'}: ${target.usage.examples.join(', ')}${target.usage.files > target.usage.examples.length ? ', …' : ''}`,
        );
      else if (target.current) out.push('- Not imported in any source file.');
      if (target.changeNotes.length) out.push(`- Change notes: ${target.changeNotes.join(', ')}`);
      const req = target.targetRequirements;
      if (req) {
        const engines =
          req.engines && req.engines.node
            ? `Node \`${req.engines.node}\`${req.nodeOk === true ? ' (fits)' : req.nodeOk === false ? ' (does not fit)' : ''}`
            : 'no Node requirement listed';
        out.push(`- This version requires: ${engines}`);
        if (req.peerDependencies) {
          out.push(
            `- This version has peers: ${Object.entries(req.peerDependencies)
              .map(([n, r]) => `\`${n}\` \`${r}\``)
              .join(', ')}`,
          );
        }
        for (const p of req.peerProblems) {
          out.push(
            `- Peer \`${p.peer}\` \`${p.range}\`: ${p.kind === 'missing' ? 'not installed' : `installed \`${p.installed}\``}`,
          );
        }
      }
    }
    out.push('');
  }

  if (versions.notes.length) {
    for (const note of versions.notes) out.push(`- ${note}`);
    out.push('');
  }
  return out;
}

function renderRepository(repo, options) {
  const out = [];
  out.push(`## ${repo.name}`, '');
  const b = repo.branch;
  const branchLabel = b.name
    ? b.detached
      ? `detached HEAD \`${b.name}\``
      : `\`${b.name}\``
    : 'unknown';
  let line = `- Branch: ${branchLabel}, `;
  if (b.upstream)
    line += `upstream \`${b.upstream}\`, ahead ${b.ahead === null ? '?' : b.ahead}, behind ${b.behind === null ? '?' : b.behind}`;
  else line += 'no upstream';
  if (options.remote && b.pr) line += `, PR ${prText(b.pr)}`;
  out.push(line);
  out.push(`- Default branch: ${repo.defaultBranch ? `\`${repo.defaultBranch}\`` : 'none'}`);
  if (repo.lastCommits.length) {
    out.push(
      `- Last commits: ${repo.lastCommits.map((c) => `\`${c.sha}\` ${isoDate(c.date)} ${c.subject}`).join('; ')}`,
    );
  }
  out.push('');

  if (options.columns.includes('work')) {
    const u = repo.uncommitted;
    if (u.total > 0) {
      let range = '';
      if (u.oldest) {
        const a = localDate(new Date(u.oldest));
        const z = localDate(new Date(u.newest));
        range = `, ${a === z ? a : `${a} to ${z}`}`;
      }
      out.push(`### Uncommitted changes (${u.total} files${range})`, '');
      out.push(
        ...table(
          ['Date', 'Where', 'Files', 'Kinds', 'Examples'],
          u.groups.map((g) => [
            g.date,
            `\`${g.location}\``,
            g.files,
            kindsText(g.kinds),
            g.examples.map((e) => `\`${e}\``).join(', '),
          ]),
        ),
        '',
      );
    }

    if (repo.stashes.length) {
      out.push(`### Stashes (${repo.stashes.length})`, '');
      out.push(
        ...table(
          ['Stash', 'Created', 'Made on', 'Message', 'Files'],
          repo.stashes.map((s) => [
            `\`${s.ref}\``,
            isoDate(s.created),
            s.branch ? `\`${s.branch}\`` : '',
            s.message,
            s.files === null ? '?' : s.files,
          ]),
        ),
        '',
      );
    }

    if (repo.worktrees.length) {
      const def = repo.defaultBranch ? `\`${repo.defaultBranch}\`` : 'default branch';
      const headers = ['Path', 'Branch', 'Last commit', 'Uncommitted', `Merged into ${def}`];
      if (options.remote) headers.push('PR');
      out.push(`### Worktrees (${repo.worktrees.length})`, '');
      out.push(
        ...table(
          headers,
          repo.worktrees.map((w) => {
            const row = [
              `\`${w.path}\``,
              w.branch ? `\`${w.branch}\`` : `detached${w.head ? ` \`${w.head}\`` : ''}`,
              isoDate(w.lastCommit),
              w.state !== 'ok' ? w.state : w.uncommitted === null ? '?' : w.uncommitted,
              w.squashed ? 'yes (squash)' : w.merged,
            ];
            if (options.remote) row.push(prText(w.pr));
            return row;
          }),
        ),
        '',
      );
    }

    if (repo.unmergedBranches.length) {
      const def = repo.defaultBranch ? `\`${repo.defaultBranch}\`` : 'default branch';
      const headers = ['Branch', 'Last commit', `Ahead of ${def}`, 'Upstream'];
      if (options.remote) headers.push('PR');
      out.push(`### Unmerged branches (${repo.unmergedBranches.length})`, '');
      out.push(
        ...table(
          headers,
          repo.unmergedBranches.map((br) => {
            const row = [
              `\`${br.name}\``,
              `${isoDate(br.lastCommit)} ${br.subject}`,
              br.ahead === null ? '' : br.ahead,
              br.upstream === 'none' || br.upstream === 'gone' ? br.upstream : `\`${br.upstream}\``,
            ];
            if (options.remote) row.push(prText(br.pr));
            return row;
          }),
        ),
        '',
      );
    }

    if (repo.decisionRecords.length) {
      out.push('### Decision records from the same days', '');
      for (const d of repo.decisionRecords) out.push(`- \`${d.path}\` (${d.date})`);
      out.push('');
    }
  }

  if (repo.rules) out.push(...renderRules(repo.rules));
  if (repo.cleanup) out.push(...renderCleanup(repo.cleanup));
  if (repo.docs) out.push(...renderDocs(repo.docs));
  if (repo.versions) out.push(...renderVersions(repo.versions, options));

  if (repo.notes.length) {
    out.push('### Notes', '');
    for (const note of repo.notes) out.push(`- ${note}`);
    out.push('');
  }
  return out;
}

function renderMarkdown(report, options = {}) {
  const columns = report.columns || COLUMNS;
  const has = (column) => columns.includes(column);
  const repos = report.repositories;
  const open = repos.filter((r) => r.findings);
  const out = ['# Check report', ''];
  out.push(
    `Scanned \`${report.scanned}\` on ${localDate(new Date(report.generatedAt))}: ${repos.length} ${repos.length === 1 ? 'repository' : 'repositories'}, ${open.length} with findings.`,
    '',
  );
  if (!open.length)
    out.push(columns.length === 1 && has('work') ? 'Nothing unfinished.' : 'No findings.', '');
  // In a workspace, lead with one row per repository so a reader can pick where to look.
  if (!report.single && open.length) {
    const headers = ['Repository'];
    if (has('work'))
      headers.push(
        'Uncommitted',
        'Oldest change',
        'Stashes',
        'Worktrees',
        'Unmerged branches',
        'Ahead of upstream',
      );
    if (has('rules')) headers.push('Rules to look at');
    if (has('cleanup')) headers.push('Cleanup candidates');
    if (has('docs')) headers.push('Docs to look at');
    if (has('versions')) headers.push('Versions to look at');
    out.push(
      ...table(
        headers,
        open.map((r) => {
          const row = [r.name];
          if (has('work')) {
            row.push(
              r.uncommitted.total || '',
              r.uncommitted.oldest ? localDate(new Date(r.uncommitted.oldest)) : '',
              r.stashes.length || '',
              r.worktrees.length || '',
              r.unmergedBranches.length || '',
              r.branch.ahead || '',
            );
          }
          if (has('rules')) row.push(rulesToLookAt(r.rules).length || '');
          if (has('cleanup')) row.push(cleanupCount(r.cleanup) || '');
          if (has('docs')) row.push(docsCount(r.docs) || '');
          if (has('versions')) row.push(versionsCount(r.versions) || '');
          return row;
        }),
      ),
      '',
    );
  }
  if (options.summary) {
    const rest = repos.filter((r) => !r.findings).map((r) => r.name);
    if (!report.single && rest.length) out.push(`Clean: ${rest.join(', ')}`, '');
    return out.join('\n').replace(/\n+$/, '\n');
  }
  // A repository with notes but no findings is still shown so failures are not hidden.
  // An explicit upgrade target is always answered, even when nothing else is open.
  // A single repository asked about its versions always gets its comparison.
  const asked =
    has('versions') &&
    ((options.targets || []).length > 0 ||
      (report.single && repos.some((r) => r.versions && r.versions.records.length)));
  const answered = (r) => Boolean(r.cleanup && r.cleanup.removals && r.cleanup.removals.length);
  const hasCleanupNotes = (r) => Boolean(r.cleanup && r.cleanup.notes.length);
  const shown = repos.filter(
    (r) => r.findings || r.notes.length || asked || answered(r) || hasCleanupNotes(r),
  );
  const renderOptions = { ...options, columns };
  for (const repo of shown) out.push(...renderRepository(repo, renderOptions));
  if (!report.single) {
    const clean = repos.filter((r) => !shown.includes(r)).map((r) => r.name);
    if (clean.length) out.push(`Clean: ${clean.join(', ')}`, '');
  }
  return out.join('\n').replace(/\n+$/, '\n');
}

function renderJson(report) {
  return (
    JSON.stringify(
      {
        scanned: report.scanned,
        generatedAt: report.generatedAt,
        columns: report.columns,
        repositories: report.repositories,
      },
      null,
      2,
    ) + '\n'
  );
}

module.exports = {
  COLUMNS,
  parseColumns,
  runCheck,
  renderMarkdown,
  renderJson,
  discoverRepositories,
  parseStatus,
  buildContext,
  findGitTopLevel,
};
