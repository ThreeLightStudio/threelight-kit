/**
 * Rules column of `kit check`: compares one repository with the settled
 * conventions. Read-only; nothing from the scanned repository is executed.
 *
 * Every collector receives the shared context built in lib/check.js:
 * { repo, git, gitLines, guard, notes, defaultBranch, pkg, readText, options }.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const BRANCH_NAME = /^(feat|fix|docs|chore|refactor)\/[a-z0-9]+(-[a-z0-9]+)*$/;
const COMMIT_SUBJECT =
  /^(feat|fix|docs|chore|refactor|test|perf|build|ci|style|revert)(\([^)]+\))?!?: .+/;
// Branches opened by these tools are named by the tool, not by the team, so
// the naming convention is not judged for them.
const TOOL_BRANCH_PREFIXES = new Set([
  'codex',
  'claude',
  'cursor',
  'copilot',
  'devin',
  'dependabot',
  'renovate',
]);
const OTHER_LOCKS = ['package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb'];

function rule(id, state, detail = '') {
  return { id, state, detail };
}

function listDir(dir) {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

function depNames(pkg) {
  return new Set([
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ]);
}

function shorten(text, max = 80) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// --- individual rules -------------------------------------------------------

function licenseRule(ctx, names) {
  const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].find((n) => names.includes(n));
  if (!file) return rule('license', 'missing', 'no LICENSE file');
  const text = ctx.readText(file);
  if (text === null) return rule('license', 'different', `${file} could not be read`);
  if (text.includes('MIT License')) return rule('license', 'ok', file);
  const first =
    text
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) || '(empty)';
  return rule('license', 'different', shorten(first));
}

function packageManagerRule(ctx, pkg) {
  const lockFiles = OTHER_LOCKS.filter((f) => ctx.tracked.has(f));
  const field = pkg.packageManager;
  let state;
  let detail;
  if (typeof field !== 'string') {
    state = 'missing';
    detail = 'no packageManager field';
  } else if (field.startsWith('pnpm@')) {
    state = 'ok';
    detail = field;
  } else {
    state = 'different';
    detail = field;
  }
  if (lockFiles.length) {
    state = 'different';
    detail = `${detail}; tracked lockfile of another manager: ${lockFiles.join(', ')}`;
  }
  return rule('package-manager', state, detail);
}

function formatterLinterRule(names, pkg) {
  const deps = depNames(pkg);
  const hasName = (...list) => list.some((n) => names.includes(n));
  const oxlint = hasName('.oxlintrc.json') || deps.has('oxlint');
  const oxfmt = hasName('.oxfmtrc.json', '.oxfmtrc.jsonc') || deps.has('oxfmt');
  const others = [];
  if (hasName('biome.json', 'biome.jsonc') || deps.has('@biomejs/biome')) others.push('Biome');
  if (
    names.some((n) => n.startsWith('.prettierrc') || n.startsWith('prettier.config.')) ||
    deps.has('prettier')
  )
    others.push('Prettier');
  if (
    names.some((n) => n.startsWith('eslint.config.') || n.startsWith('.eslintrc')) ||
    deps.has('eslint')
  )
    others.push('ESLint');
  if (oxlint && oxfmt)
    return rule(
      'formatter-linter',
      'ok',
      others.length ? `also found: ${others.join(', ')}` : 'Oxlint and Oxfmt',
    );
  const found = [...(oxlint ? ['Oxlint'] : []), ...(oxfmt ? ['Oxfmt'] : []), ...others];
  if (!found.length) return rule('formatter-linter', 'missing', 'no formatter or linter found');
  const absent = [...(oxlint ? [] : ['Oxlint']), ...(oxfmt ? [] : ['Oxfmt'])];
  return rule(
    'formatter-linter',
    'different',
    `found: ${found.join(', ')}; missing: ${absent.join(', ')}`,
  );
}

function ciRule(ctx) {
  const dir = path.join(ctx.repo, '.github', 'workflows');
  const workflows = listDir(dir).filter((n) => /\.ya?ml$/.test(n));
  if (!workflows.length) return rule('ci', 'missing', 'no workflow in .github/workflows');
  const texts = workflows.map((n) => ctx.readText(`.github/workflows/${n}`) || '');
  const ok = texts.some(
    (t) =>
      t.includes('--frozen-lockfile') &&
      (t.includes('pnpm verify') || t.includes('pnpm run verify')),
  );
  return ok
    ? rule('ci', 'ok', `${workflows.length} workflow${workflows.length === 1 ? '' : 's'}`)
    : rule('ci', 'different', 'workflows exist but none runs a frozen install and verify');
}

function prTemplateRule(ctx, names) {
  const wanted = new Set(['pull_request_template.md']);
  const candidates = [
    ['.github', ''],
    ['', ''],
    ['docs', ''],
  ];
  for (const [dir] of candidates) {
    const list = dir ? listDir(path.join(ctx.repo, dir)) : names;
    const hit = list.find((n) => wanted.has(n.toLowerCase()));
    if (hit) return rule('pr-template', 'ok', dir ? `${dir}/${hit}` : hit);
  }
  const dirHit = listDir(path.join(ctx.repo, '.github')).find(
    (n) => n.toLowerCase() === 'pull_request_template',
  );
  if (dirHit) {
    try {
      if (fs.statSync(path.join(ctx.repo, '.github', dirHit)).isDirectory())
        return rule('pr-template', 'ok', `.github/${dirHit}/`);
    } catch {
      // fall through
    }
  }
  return rule('pr-template', 'missing', 'no pull request template');
}

function runtimePinRule(names, pkg) {
  const missing = [];
  if (!names.includes('.node-version')) missing.push('.node-version');
  if (!(pkg.engines && typeof pkg.engines === 'object' && pkg.engines.node))
    missing.push('engines.node');
  return missing.length
    ? rule('runtime-pin', 'missing', `no ${missing.join(' or ')}`)
    : rule('runtime-pin', 'ok', pkg.engines.node);
}

function versionRule(pkg) {
  if (pkg.version === undefined) return rule('version', 'missing', 'no version field');
  if (typeof pkg.version === 'string' && SEMVER.test(pkg.version))
    return rule('version', 'ok', pkg.version);
  return rule('version', 'different', String(pkg.version));
}

function tagsRule(ctx, pkg) {
  const tags = ctx.guard(
    ctx.notes,
    'tags',
    () => ctx.gitLines(ctx.repo, ['tag', '--list', 'v*', '--sort=-v:refname']),
    [],
  );
  if (!tags.length) return rule('tags', 'n/a', 'no tags');
  const newest = tags[0];
  if (!/^v\d+\.\d+\.\d+$/.test(newest))
    return rule('tags', 'different', `newest tag ${newest} is not vX.Y.Z`);
  if (pkg && typeof pkg.version === 'string' && SEMVER.test(pkg.version)) {
    if (newest !== `v${pkg.version}`)
      return rule('tags', 'different', `newest tag ${newest}, package version ${pkg.version}`);
  }
  return rule('tags', 'ok', newest);
}

function changelogRule(ctx, names, pkg) {
  if (!names.includes('CHANGELOG.md')) return rule('changelog', 'missing', 'no CHANGELOG.md');
  const text = ctx.readText('CHANGELOG.md');
  if (text === null) return rule('changelog', 'different', 'CHANGELOG.md could not be read');
  let top = null;
  for (const line of text.split('\n')) {
    const match = /^##\s+\[?(\d+\.\d+\.\d+[0-9A-Za-z.+-]*)\]?/.exec(line);
    if (match) {
      top = match[1];
      break;
    }
  }
  if (!top) return rule('changelog', 'n/a', 'no released entry');
  if (typeof pkg.version === 'string' && top !== pkg.version)
    return rule('changelog', 'different', `changelog ${top}, package version ${pkg.version}`);
  return rule('changelog', 'ok', top);
}

function branchNamesRule(ctx) {
  const all = ctx.guard(
    ctx.notes,
    'branch names',
    () => ctx.gitLines(ctx.repo, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']),
    [],
  );
  const skip = new Set(['main', 'master']);
  if (ctx.defaultBranch) skip.add(ctx.defaultBranch.localName);
  const others = all.filter((n) => !skip.has(n));
  const byTool = others.filter((n) => TOOL_BRANCH_PREFIXES.has(n.split('/')[0]));
  const checked = others.filter((n) => !TOOL_BRANCH_PREFIXES.has(n.split('/')[0]));
  const prefixes = [...new Set(byTool.map((n) => `${n.split('/')[0]}/`))];
  const toolNote = byTool.length
    ? `; ${byTool.length} made by a tool (${prefixes.join(', ')}) not judged`
    : '';
  const bad = checked.filter((n) => !BRANCH_NAME.test(n));
  if (!bad.length)
    return rule(
      'branch-names',
      'ok',
      `${checked.length || byTool.length ? `${checked.length} checked` : 'no other branches'}${toolNote}`,
    );
  return rule(
    'branch-names',
    'different',
    `${bad.length} of ${checked.length}: ${bad.slice(0, 5).join(', ')}${toolNote}`,
  );
}

function commitMessagesRule(ctx) {
  const ref = ctx.defaultBranch ? ctx.defaultBranch.name : 'HEAD';
  const commits = ctx.guard(
    ctx.notes,
    'commit messages',
    () => {
      try {
        ctx.git(ctx.repo, ['rev-parse', '--verify', '--quiet', ref]);
      } catch {
        return [];
      }
      // %P is empty for a commit with no parent.
      return ctx
        .gitLines(ctx.repo, ['log', '--no-merges', '-30', '--format=%P%x01%s', ref])
        .map((line) => {
          const split = line.indexOf('\x01');
          return { root: line.slice(0, split).trim() === '', subject: line.slice(split + 1) };
        });
    },
    [],
  );
  if (!commits.length) return rule('commit-messages', 'n/a', 'no commits');
  // The first commit has nothing before it to follow, so it is not judged.
  const subjects = commits.filter((c) => !c.root).map((c) => c.subject);
  if (!subjects.length) return rule('commit-messages', 'ok', 'only the first commit');
  const bad = subjects.filter((s) => !COMMIT_SUBJECT.test(s));
  if (!bad.length) return rule('commit-messages', 'ok', `${subjects.length} checked`);
  return rule(
    'commit-messages',
    'different',
    `${bad.length} of ${subjects.length}: ${bad
      .slice(0, 3)
      .map((s) => `"${shorten(s, 60)}"`)
      .join(', ')}`,
  );
}

// --- remote rules (--remote only) -------------------------------------------

function remoteRules(ctx) {
  try {
    execFileSync('gh', ['--version'], { stdio: 'ignore', timeout: 10000 });
  } catch {
    ctx.notes.push('remote rules: gh is not available; skipped');
    return [];
  }
  const gh = (args) =>
    execFileSync('gh', args, {
      cwd: ctx.repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60000,
    });
  const firstLine = (error) =>
    String((error.stderr && error.stderr.toString()) || error.message)
      .trim()
      .split('\n')[0];
  let info;
  try {
    info = JSON.parse(
      gh([
        'repo',
        'view',
        '--json',
        'nameWithOwner,visibility,deleteBranchOnMerge,defaultBranchRef',
      ]),
    );
  } catch (error) {
    ctx.notes.push(`remote rules: ${firstLine(error)}`);
    return [];
  }
  const visibility = String(info.visibility || 'unknown').toLowerCase();
  const results = [];
  results.push(
    rule(
      'delete-branch-on-merge',
      info.deleteBranchOnMerge ? 'ok' : 'different',
      `${info.deleteBranchOnMerge ? 'on' : 'off'}; ${visibility}`,
    ),
  );
  const defaultName = info.defaultBranchRef && info.defaultBranchRef.name;
  if (!defaultName) {
    ctx.notes.push('remote rules: no default branch on the remote; main-protection skipped');
    return results;
  }
  try {
    gh([
      'api',
      `repos/${info.nameWithOwner}/branches/${encodeURIComponent(defaultName)}/protection`,
    ]);
    results.push(rule('main-protection', 'ok', `${defaultName} is protected; ${visibility}`));
  } catch (error) {
    const text = `${error.stderr || ''}\n${error.stdout || ''}`;
    const status = /HTTP (\d{3})/.exec(text);
    const code = status ? Number(status[1]) : null;
    if (code === 404)
      results.push(
        rule('main-protection', 'missing', `${defaultName} has no protection; ${visibility}`),
      );
    else if (code === 403)
      results.push(
        rule(
          'main-protection',
          'n/a',
          `not available for this repository on the current plan; ${visibility}`,
        ),
      );
    else ctx.notes.push(`remote rules: main-protection: ${firstLine(error)}`);
  }
  return results;
}

// --- entry point ------------------------------------------------------------

const PACKAGE_RULES = [
  'package-manager',
  'formatter-linter',
  'verify-script',
  'ci',
  'runtime-pin',
  'version',
  'changelog',
];

function collectRules(ctx) {
  const names = listDir(ctx.repo);
  const { pkg: pkgInfo } = ctx;
  const results = [];
  const add = (r) => results.push(r);

  add(licenseRule(ctx, names));

  const pkg = pkgInfo.data;
  if (!pkgInfo.exists || !pkg) {
    const reason = pkgInfo.exists ? 'package.json is not usable' : 'no package.json';
    for (const id of PACKAGE_RULES) add(rule(id, 'n/a', reason));
  } else {
    add(packageManagerRule(ctx, pkg));
    add(formatterLinterRule(names, pkg));
    add(
      pkg.scripts && typeof pkg.scripts === 'object' && pkg.scripts.verify !== undefined
        ? rule('verify-script', 'ok', pkg.scripts.verify)
        : rule('verify-script', 'missing', 'no scripts.verify'),
    );
    add(ciRule(ctx));
    add(runtimePinRule(names, pkg));
    add(versionRule(pkg));
    add(changelogRule(ctx, names, pkg));
  }
  add(prTemplateRule(ctx, names));
  add(
    names.includes('AGENTS.md')
      ? rule('agents-file', 'ok', 'AGENTS.md')
      : rule('agents-file', 'missing', 'no AGENTS.md'),
  );
  add(tagsRule(ctx, pkg && pkgInfo.exists ? pkg : null));
  add(branchNamesRule(ctx));
  add(commitMessagesRule(ctx));
  if (ctx.options.remote) results.push(...remoteRules(ctx));

  // Present the rules in the order of the specification.
  const order = [
    'license',
    'package-manager',
    'formatter-linter',
    'verify-script',
    'ci',
    'pr-template',
    'agents-file',
    'runtime-pin',
    'version',
    'tags',
    'changelog',
    'branch-names',
    'commit-messages',
  ];
  return results.sort((a, b) => {
    const ia = order.indexOf(a.id);
    const ib = order.indexOf(b.id);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}

module.exports = { collectRules };
