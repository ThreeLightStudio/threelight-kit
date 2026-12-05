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

const MAX_DEPTH = 4;
const DAY_MS = 24 * 60 * 60 * 1000;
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
    const detail = String((error.stderr && error.stderr.toString()) || error.message || error).trim().split('\n')[0];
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
  const head = guard(notes, 'branch', () => {
    try {
      return { name: git(repo, ['symbolic-ref', '--short', '-q', 'HEAD']).trim() };
    } catch {
      return { sha: git(repo, ['rev-parse', '--short', 'HEAD']).trim() };
    }
  }, null);
  if (head && head.name) name = head.name;
  else if (head) {
    name = head.sha;
    detached = true;
  }
  let upstream = null;
  let ahead = null;
  let behind = null;
  try {
    upstream = git(repo, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']).trim() || null;
  } catch {
    upstream = null;
  }
  if (upstream) {
    guard(notes, 'ahead/behind', () => {
      const [a, b] = git(repo, ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}']).trim().split(/\s+/).map(Number);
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
  return guard(notes, 'last commits', () => {
    // A repository with no commits yet has no log; that is not a failure.
    try {
      git(repo, ['rev-parse', '--verify', '--quiet', 'HEAD']);
    } catch {
      return [];
    }
    const out = git(repo, ['log', '-3', '--format=%h%x00%cI%x00%s']);
    return out.split('\n').filter(Boolean).map((line) => {
      const [sha, date, subject] = line.split('\0');
      return { sha, date, subject };
    });
  }, []);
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
  return guard(notes, 'stashes', () => {
    const out = git(repo, ['stash', 'list', '--format=%gd%x00%cI%x00%gs%x1e']);
    const records = out.split('\x1e').map((r) => r.replace(/^\n+/, '')).filter(Boolean);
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
        fileCount = gitLines(repo, ['stash', 'show', '--name-only', '--include-untracked', ref]).length;
      } catch {
        try {
          fileCount = gitLines(repo, ['stash', 'show', '--name-only', ref]).length;
        } catch {
          notes.push(`stash ${ref}: could not count files`);
        }
      }
      return { ref, created, branch, message, files: fileCount };
    });
  }, []);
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

function collectWorktrees(repo, defaultBranch, notes) {
  return guard(notes, 'worktrees', () => {
    const out = git(repo, ['worktree', 'list', '--porcelain']);
    const blocks = out.split(/\n\n+/).map((b) => b.trim()).filter(Boolean);
    const entries = blocks.map((block) => {
      const entry = { path: null, head: null, branch: null, detached: false, bare: false, prunable: false };
      for (const line of block.split('\n')) {
        if (line.startsWith('worktree ')) entry.path = line.slice(9);
        else if (line.startsWith('HEAD ')) entry.head = line.slice(5);
        else if (line.startsWith('branch ')) entry.branch = line.slice(7).replace(/^refs\/heads\//, '');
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
          result.merged = isAncestor(repo, entry.branch || entry.head, defaultBranch.name) ? 'yes' : 'no';
        } catch {
          result.merged = 'unknown';
        }
      }
      return result;
    });
  }, []);
}

function collectUnmergedBranches(repo, current, defaultBranch, notes) {
  return guard(notes, 'branches', () => {
    const format = '%(refname:short)%00%(upstream:short)%00%(upstream:track)%00%(committerdate:iso-strict)%00%(subject)';
    const lines = git(repo, ['for-each-ref', `--format=${format}`, 'refs/heads']).split('\n').filter(Boolean);
    const result = [];
    for (const line of lines) {
      const [name, upstreamName, track, date, subject] = line.split('\0');
      if (defaultBranch) {
        if (name === defaultBranch.localName) continue;
        let merged = false;
        try {
          merged = isAncestor(repo, name, defaultBranch.name);
        } catch (error) {
          notes.push(`branch ${name}: ${String(error.message).split('\n')[0]}`);
          continue;
        }
        if (merged) continue;
      } else if (name === current.name && !current.detached) continue;
      let ahead = null;
      if (defaultBranch) {
        try {
          ahead = Number(git(repo, ['rev-list', '--count', `${defaultBranch.name}..${name}`]).trim());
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
  }, []);
}

function collectDecisionRecords(repo, uncommitted, notes) {
  if (!uncommitted._oldest || !uncommitted._newest) return [];
  const from = uncommitted._oldest.getTime() - DAY_MS;
  const to = uncommitted._newest.getTime() + DAY_MS;
  return guard(notes, 'decision records', () => {
    const listed = git(repo, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean);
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
    return records.slice(0, 10).map((r) => ({ path: r.path, mtime: r.mtime.toISOString(), date: localDate(r.mtime) }));
  }, []);
}

function collectPullRequests(repo, notes) {
  try {
    execFileSync('gh', ['--version'], { stdio: 'ignore', timeout: 10000 });
  } catch {
    notes.push('pull requests: gh is not available; skipped');
    return null;
  }
  try {
    const out = execFileSync('gh', ['pr', 'list', '--state', 'all', '--limit', '200', '--json', 'number,state,headRefName,url'], {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60000,
    });
    const byBranch = new Map();
    for (const pr of JSON.parse(out)) {
      const existing = byBranch.get(pr.headRefName);
      const better = !existing
        || (pr.state === 'OPEN' && existing.state !== 'OPEN')
        || (pr.state === existing.state && pr.number > existing.number);
      if (better) byBranch.set(pr.headRefName, { number: pr.number, state: pr.state.toLowerCase(), url: pr.url });
    }
    return byBranch;
  } catch (error) {
    const detail = String((error.stderr && error.stderr.toString()) || error.message).trim().split('\n')[0];
    notes.push(`pull requests: ${detail}`);
    return null;
  }
}

// --- per repository ---------------------------------------------------------

function inspectRepository(repo, name, options) {
  const notes = [];
  const branch = collectBranch(repo, notes);
  const defaultBranch = collectDefaultBranch(repo);
  const lastCommits = collectLastCommits(repo, notes);
  const uncommitted = collectUncommitted(repo, notes);
  const stashes = collectStashes(repo, notes);
  const worktrees = collectWorktrees(repo, defaultBranch, notes);
  const unmerged = collectUnmergedBranches(repo, branch, defaultBranch, notes);
  const decisions = collectDecisionRecords(repo, uncommitted, notes);

  if (options.remote) {
    const prs = collectPullRequests(repo, notes);
    const attach = (item, branchName) => {
      item.pr = (prs && branchName && prs.get(branchName)) || null;
    };
    attach(branch, branch.detached ? null : branch.name);
    for (const w of worktrees) attach(w, w.branch);
    for (const b of unmerged) attach(b, b.name);
  }

  const unfinished = uncommitted.total > 0
    || stashes.length > 0
    || worktrees.length > 0
    || unmerged.length > 0
    || (branch.ahead || 0) > 0;

  const { _oldest, _newest, ...uncommittedPublic } = uncommitted;
  return {
    name,
    path: repo,
    unfinished,
    branch,
    defaultBranch: defaultBranch ? defaultBranch.name : null,
    lastCommits,
    uncommitted: uncommittedPublic,
    stashes,
    worktrees,
    unmergedBranches: unmerged,
    decisionRecords: decisions,
    notes,
  };
}

// --- entry point ------------------------------------------------------------

function runCheck(directory, options = {}) {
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
    repos = discoverRepositories(scanned).map((dir) => ({ dir, name: path.relative(scanned, dir).split(path.sep).join('/') }));
  }
  const repositories = repos.map(({ dir, name }) => {
    try {
      return inspectRepository(dir, name, options);
    } catch (error) {
      return {
        name,
        path: dir,
        unfinished: false,
        branch: { name: null, detached: false, upstream: null, ahead: null, behind: null },
        defaultBranch: null,
        lastCommits: [],
        uncommitted: { total: 0, oldest: null, newest: null, groups: [] },
        stashes: [],
        worktrees: [],
        unmergedBranches: [],
        decisionRecords: [],
        notes: [`inspection failed: ${String(error.message).split('\n')[0]}`],
      };
    }
  });
  return { scanned: single ? top : scanned, generatedAt: new Date().toISOString(), single, repositories };
}

// --- rendering --------------------------------------------------------------

function cell(value) {
  return String(value === null || value === undefined ? '' : value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function table(headers, rows) {
  const lines = [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`];
  for (const row of rows) lines.push(`| ${row.map(cell).join(' | ')} |`);
  return lines;
}

function kindsText(kinds) {
  return KIND_ORDER.filter((k) => kinds[k]).map((k) => `${kinds[k]} ${k}`).join(', ');
}

function prText(pr) {
  return pr ? `#${pr.number} ${pr.state} ${pr.url}` : '-';
}

function renderRepository(repo, options) {
  const out = [];
  out.push(`## ${repo.name}`, '');
  const b = repo.branch;
  const branchLabel = b.name ? (b.detached ? `detached HEAD \`${b.name}\`` : `\`${b.name}\``) : 'unknown';
  let line = `- Branch: ${branchLabel}, `;
  if (b.upstream) line += `upstream \`${b.upstream}\`, ahead ${b.ahead === null ? '?' : b.ahead}, behind ${b.behind === null ? '?' : b.behind}`;
  else line += 'no upstream';
  if (options.remote && b.pr) line += `, PR ${prText(b.pr)}`;
  out.push(line);
  out.push(`- Default branch: ${repo.defaultBranch ? `\`${repo.defaultBranch}\`` : 'none'}`);
  if (repo.lastCommits.length) {
    out.push(`- Last commits: ${repo.lastCommits.map((c) => `\`${c.sha}\` ${isoDate(c.date)} ${c.subject}`).join('; ')}`);
  }
  out.push('');

  const u = repo.uncommitted;
  if (u.total > 0) {
    let range = '';
    if (u.oldest) {
      const a = localDate(new Date(u.oldest));
      const z = localDate(new Date(u.newest));
      range = `, ${a === z ? a : `${a} to ${z}`}`;
    }
    out.push(`### Uncommitted changes (${u.total} files${range})`, '');
    out.push(...table(['Date', 'Where', 'Files', 'Kinds', 'Examples'], u.groups.map((g) => [
      g.date, `\`${g.location}\``, g.files, kindsText(g.kinds), g.examples.map((e) => `\`${e}\``).join(', '),
    ])), '');
  }

  if (repo.stashes.length) {
    out.push(`### Stashes (${repo.stashes.length})`, '');
    out.push(...table(['Stash', 'Created', 'Made on', 'Message', 'Files'], repo.stashes.map((s) => [
      `\`${s.ref}\``, isoDate(s.created), s.branch ? `\`${s.branch}\`` : '', s.message, s.files === null ? '?' : s.files,
    ])), '');
  }

  if (repo.worktrees.length) {
    const def = repo.defaultBranch ? `\`${repo.defaultBranch}\`` : 'default branch';
    const headers = ['Path', 'Branch', 'Last commit', 'Uncommitted', `Merged into ${def}`];
    if (options.remote) headers.push('PR');
    out.push(`### Worktrees (${repo.worktrees.length})`, '');
    out.push(...table(headers, repo.worktrees.map((w) => {
      const row = [
        `\`${w.path}\``,
        w.branch ? `\`${w.branch}\`` : `detached${w.head ? ` \`${w.head}\`` : ''}`,
        isoDate(w.lastCommit),
        w.state !== 'ok' ? w.state : (w.uncommitted === null ? '?' : w.uncommitted),
        w.merged,
      ];
      if (options.remote) row.push(prText(w.pr));
      return row;
    })), '');
  }

  if (repo.unmergedBranches.length) {
    const def = repo.defaultBranch ? `\`${repo.defaultBranch}\`` : 'default branch';
    const headers = ['Branch', 'Last commit', `Ahead of ${def}`, 'Upstream'];
    if (options.remote) headers.push('PR');
    out.push(`### Unmerged branches (${repo.unmergedBranches.length})`, '');
    out.push(...table(headers, repo.unmergedBranches.map((br) => {
      const row = [
        `\`${br.name}\``,
        `${isoDate(br.lastCommit)} ${br.subject}`,
        br.ahead === null ? '' : br.ahead,
        br.upstream === 'none' || br.upstream === 'gone' ? br.upstream : `\`${br.upstream}\``,
      ];
      if (options.remote) row.push(prText(br.pr));
      return row;
    })), '');
  }

  if (repo.decisionRecords.length) {
    out.push('### Decision records from the same days', '');
    for (const d of repo.decisionRecords) out.push(`- \`${d.path}\` (${d.date})`);
    out.push('');
  }

  if (repo.notes.length) {
    out.push('### Notes', '');
    for (const note of repo.notes) out.push(`- ${note}`);
    out.push('');
  }
  return out;
}

function renderMarkdown(report, options = {}) {
  const repos = report.repositories;
  const open = repos.filter((r) => r.unfinished);
  const out = ['# Work in progress', ''];
  out.push(`Scanned \`${report.scanned}\` on ${localDate(new Date(report.generatedAt))}: ${repos.length} ${repos.length === 1 ? 'repository' : 'repositories'}, ${open.length} with unfinished work.`, '');
  if (!open.length) out.push('Nothing unfinished.', '');
  // In a workspace, lead with one row per repository so a reader can pick where to look.
  if (!report.single && open.length) {
    out.push(...table(
      ['Repository', 'Uncommitted', 'Oldest change', 'Stashes', 'Worktrees', 'Unmerged branches', 'Ahead of upstream'],
      open.map((r) => [
        r.name,
        r.uncommitted.total || '',
        r.uncommitted.oldest ? localDate(new Date(r.uncommitted.oldest)) : '',
        r.stashes.length || '',
        r.worktrees.length || '',
        r.unmergedBranches.length || '',
        r.branch.ahead || '',
      ]),
    ), '');
  }
  if (options.summary) {
    const rest = repos.filter((r) => !r.unfinished).map((r) => r.name);
    if (!report.single && rest.length) out.push(`Clean: ${rest.join(', ')}`, '');
    return out.join('\n').replace(/\n+$/, '\n');
  }
  // A repository with notes but no unfinished work is still shown so failures are not hidden.
  const shown = repos.filter((r) => r.unfinished || r.notes.length);
  for (const repo of shown) out.push(...renderRepository(repo, options));
  if (!report.single) {
    const clean = repos.filter((r) => !shown.includes(r)).map((r) => r.name);
    if (clean.length) out.push(`Clean: ${clean.join(', ')}`, '');
  }
  return out.join('\n').replace(/\n+$/, '\n');
}

function renderJson(report) {
  return JSON.stringify({ scanned: report.scanned, generatedAt: report.generatedAt, repositories: report.repositories }, null, 2) + '\n';
}

module.exports = { runCheck, renderMarkdown, renderJson, discoverRepositories, parseStatus };
