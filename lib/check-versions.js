/**
 * Versions column of `kit check`: the version combination a repository really
 * uses, how it compares with verified records kept in this kit, installed
 * packages that conflict with the Node version or with each other, and what an
 * upgrade target would touch. Nothing is ever changed, and nothing from the
 * scanned repository is executed or required: package.json files are read as
 * text and parsed as JSON only.
 *
 * Receives the shared context built in lib/check.js:
 * { repo, guard, sourceFiles, readText, pkg, options }.
 * Options used: { targets, remote, recordsDir, kitRoot }.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const semver = require('./semver');
const { buildGraph } = require('./imports');
const { DEFECTS_FILE, defectLookup } = require('./defects');

const DEP_SECTIONS = ['dependencies', 'devDependencies'];
const LEVEL_RANK = { reported: 1, reproduced: 2, recommended: 3 };
const STATUSES = ['current', 'superseded'];
const MAX_PACKAGES = 20000;
const MAX_NESTED_DEPTH = 3;
const MAX_EXAMPLES = 10;
const NPM_TIMEOUT_MS = 30000;
const PACKAGE_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;

function emptyVersions() {
  return {
    combination: {
      runtime: { node: null, nodeSource: null, packageManager: null, packageManagerVersion: null },
      packages: [],
    },
    records: [],
    engineConflicts: [],
    peerConflicts: [],
    targets: [],
    notes: [],
  };
}

function versionsCount(versions) {
  if (!versions) return 0;
  // A difference from a verified record is information, not a fault: the
  // record may simply be older. Only conflicts count as something to look at.
  let count = versions.engineConflicts.length + versions.peerConflicts.length;
  for (const target of versions.targets) {
    if (target.kind === 'node') count += target.blocked.length;
    else {
      count += target.peerBlocked.length;
      if (target.targetRequirements) count += target.targetRequirements.peerProblems.length;
    }
  }
  return count;
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function stringMap(value) {
  return isObject(value) ? value : {};
}

// --- targets ----------------------------------------------------------------

/** Parses `--target name@version`; throws a usage error when it does not parse. */
function parseTarget(value) {
  const text = String(value === undefined ? '' : value);
  const at = text.lastIndexOf('@');
  const name = at > 0 ? text.slice(0, at) : '';
  const version = at > 0 ? text.slice(at + 1) : '';
  const parsed = semver.parse(version);
  if (!name || !parsed || (name !== 'node' && !PACKAGE_NAME.test(name))) {
    throw new Error(
      `Invalid --target ${JSON.stringify(text)}. Use <name>@<version>, for example react@20.0.0, @scope/pkg@1.2.3 or node@26.0.0.`,
    );
  }
  return { name, version: version.replace(/^v/, ''), raw: `${name}@${version.replace(/^v/, '')}` };
}

// --- manifests and installed packages ---------------------------------------

function isManifestPath(file) {
  if (path.posix.basename(file) !== 'package.json') return false;
  return !file.split('/').includes('node_modules');
}

/** Reads a package.json from disk as text; null when missing or unreadable. */
function readJson(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return isObject(data) ? data : null;
  } catch {
    return null;
  }
}

function packageDir(base, name) {
  return path.join(base, 'node_modules', ...name.split('/'));
}

function makeInstalledLookup(ctx, treeExists) {
  const cache = new Map();
  /** Installed package `name` as seen from `fromDir` (absolute), then from the repository root. */
  return function installed(name, fromDir) {
    if (!treeExists || !PACKAGE_NAME.test(name)) return null;
    const key = `${fromDir}\0${name}`;
    if (cache.has(key)) return cache.get(key);
    let found = null;
    for (const base of new Set([fromDir, ctx.repo])) {
      try {
        const dir = fs.realpathSync(packageDir(base, name));
        const data = readJson(path.join(dir, 'package.json'));
        if (data && typeof data.version === 'string') {
          found = { name, version: data.version, dir, pkg: data };
          break;
        }
      } catch {
        // not installed here; try the root
      }
    }
    cache.set(key, found);
    return found;
  };
}

function loadManifests(ctx, notes) {
  const manifests = [];
  if (ctx.pkg.exists && ctx.pkg.data)
    manifests.push({ path: 'package.json', dir: ctx.repo, data: ctx.pkg.data });
  for (const file of [...ctx.sourceFiles].sort()) {
    if (file === 'package.json' || !isManifestPath(file)) continue;
    const text = ctx.readText(file);
    if (text === null) continue;
    try {
      const data = JSON.parse(text);
      if (isObject(data))
        manifests.push({ path: file, dir: path.join(ctx.repo, path.posix.dirname(file)), data });
    } catch {
      notes.push(`${file}: could not be read as JSON`);
    }
  }
  return manifests;
}

// --- combination ------------------------------------------------------------

function parsePackageManager(value) {
  if (typeof value !== 'string') return { name: null, version: null };
  const match = /^([^@]+)@([^+]+)(?:\+.*)?$/.exec(value.trim());
  return match ? { name: match[1], version: match[2] } : { name: null, version: null };
}

/**
 * Prepares everything the column and `kit record` share: manifests, the
 * installed-package lookup and the combination. Notes go into `notes`.
 */
function prepare(ctx, notes) {
  const manifests = loadManifests(ctx, notes);
  if (!manifests.length) {
    notes.push(
      ctx.pkg.exists && ctx.pkg.error
        ? 'package.json could not be read: versions not checked'
        : 'no package.json: versions not checked',
    );
    return {
      manifests,
      treeExists: false,
      installed: () => null,
      combination: emptyVersions().combination,
      entries: [],
    };
  }
  const treeExists =
    fs.existsSync(path.join(ctx.repo, 'node_modules')) &&
    fs.statSync(path.join(ctx.repo, 'node_modules')).isDirectory();
  if (!treeExists)
    notes.push(
      'dependencies are not installed: engines and peers not checked, versions are the declared ranges',
    );
  const installed = makeInstalledLookup(ctx, treeExists);

  const root = manifests.find((m) => m.path === 'package.json');
  const runtime = {
    node: null,
    nodeSource: null,
    packageManager: null,
    packageManagerVersion: null,
  };
  const nodeVersionFile = ctx.readText('.node-version');
  const fromFile = nodeVersionFile === null ? '' : nodeVersionFile.trim().replace(/^v/, '');
  if (fromFile) {
    runtime.node = fromFile;
    runtime.nodeSource = '.node-version';
  } else if (root && isObject(root.data.engines) && typeof root.data.engines.node === 'string') {
    runtime.node = root.data.engines.node;
    runtime.nodeSource = 'engines';
  }
  if (root) {
    const manager = parsePackageManager(root.data.packageManager);
    runtime.packageManager = manager.name;
    runtime.packageManagerVersion = manager.version;
  }

  const entries = [];
  for (const manifest of manifests) {
    for (const section of DEP_SECTIONS) {
      for (const [name, declared] of Object.entries(stringMap(manifest.data[section]))) {
        if (typeof declared !== 'string' || declared.startsWith('workspace:')) continue;
        const found = installed(name, manifest.dir);
        entries.push({
          name,
          declared,
          installed: found ? found.version : null,
          manifest: manifest.path,
          found,
        });
      }
    }
  }
  const packages = entries.map(({ name, declared, installed: version, manifest }) => ({
    name,
    declared,
    installed: version,
    manifest,
  }));
  return { manifests, treeExists, installed, combination: { runtime, packages }, entries };
}

// --- installed tree enumeration ---------------------------------------------

function listDirents(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function readEnumerated(dir, name) {
  const data = readJson(path.join(dir, 'package.json'));
  if (!data || typeof data.version !== 'string') return null;
  return {
    name,
    version: data.version,
    engineNode:
      isObject(data.engines) && typeof data.engines.node === 'string' ? data.engines.node : null,
    peers: isObject(data.peerDependencies) ? data.peerDependencies : null,
    peerMeta: isObject(data.peerDependenciesMeta) ? data.peerDependenciesMeta : null,
  };
}

/** Package directories directly inside a node_modules directory: [{ name, dir }]. */
function packageEntries(nodeModules) {
  const result = [];
  for (const entry of listDirents(nodeModules)) {
    if (entry.name.startsWith('.')) continue;
    // Symlinks point outside the tree (workspace links) or at another copy found elsewhere.
    if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
    if (entry.name.startsWith('@')) {
      for (const child of listDirents(path.join(nodeModules, entry.name))) {
        if (child.isSymbolicLink() || !child.isDirectory() || child.name.startsWith('.')) continue;
        result.push({
          name: `${entry.name}/${child.name}`,
          dir: path.join(nodeModules, entry.name, child.name),
        });
      }
    } else {
      result.push({ name: entry.name, dir: path.join(nodeModules, entry.name) });
    }
  }
  return result;
}

/** Every installed package once: pnpm's store directories, or a flat node_modules walk. */
function enumerateInstalled(repo, notes) {
  const seen = new Set();
  const list = [];
  let capped = false;
  const add = (dir, name) => {
    if (capped) return;
    const item = readEnumerated(dir, name);
    if (!item) return;
    const key = `${item.name}@${item.version}`;
    if (seen.has(key)) return;
    if (list.length >= MAX_PACKAGES) {
      capped = true;
      return;
    }
    seen.add(key);
    list.push(item);
  };
  const root = path.join(repo, 'node_modules');
  const pnpm = path.join(root, '.pnpm');
  if (fs.existsSync(pnpm)) {
    for (const store of listDirents(pnpm)) {
      if (!store.isDirectory() || store.name === 'node_modules' || store.name.startsWith('.'))
        continue;
      // The package itself is a real directory; its dependencies are symlinks to other store directories.
      for (const { name, dir } of packageEntries(path.join(pnpm, store.name, 'node_modules')))
        add(dir, name);
      if (capped) break;
    }
  } else {
    const walk = (nodeModules, depth) => {
      for (const { name, dir } of packageEntries(nodeModules)) {
        if (capped) return;
        add(dir, name);
        if (depth < MAX_NESTED_DEPTH) walk(path.join(dir, 'node_modules'), depth + 1);
      }
    };
    walk(root, 1);
  }
  if (capped)
    notes.push(
      `installed packages: stopped after ${MAX_PACKAGES}; engines and peers were checked for those only`,
    );
  return list;
}

// --- verified records -------------------------------------------------------

function resolveRecordsDir(options) {
  if (options.recordsDir) return options.recordsDir;
  if (process.env.KIT_RECORDS_DIR) return process.env.KIT_RECORDS_DIR;
  return path.join(options.kitRoot || path.resolve(__dirname, '..'), 'docs', 'records');
}

function validateStack(data) {
  if (!isObject(data)) throw new Error('not a JSON object');
  if (typeof data.stack !== 'string' || !data.stack) throw new Error('missing "stack"');
  if (!Array.isArray(data.records)) throw new Error('"records" is not a list');
  for (const record of data.records) {
    if (!isObject(record)) throw new Error('a record is not an object');
    if (typeof record.id !== 'string' || !record.id) throw new Error('a record has no "id"');
    if (!LEVEL_RANK[record.level]) throw new Error(`record "${record.id}" has an unknown level`);
    if (typeof record.date !== 'string') throw new Error(`record "${record.id}" has no "date"`);
    if (record.usedFor !== undefined && typeof record.usedFor !== 'string')
      throw new Error(`record "${record.id}": "usedFor" must be text`);
    for (const key of ['runtime', 'packages']) {
      if (record[key] === undefined) continue;
      if (!isObject(record[key]) || Object.values(record[key]).some((x) => typeof x !== 'string'))
        throw new Error(`record "${record.id}": "${key}" must map names to version strings`);
    }
    validateStatus(record);
  }
}

/** `status`, `supersededBy` and `reason` of one record; links are checked across files later. */
function validateStatus(record) {
  const where = `record "${record.id}"`;
  if (record.status !== undefined && !STATUSES.includes(record.status))
    throw new Error(`${where}: "status" must be ${STATUSES.join(' or ')}`);
  if (record.status === 'superseded') {
    if (typeof record.supersededBy !== 'string' || !record.supersededBy)
      throw new Error(`${where}: a superseded record names its successor in "supersededBy"`);
    if (record.supersededBy === record.id) throw new Error(`${where}: supersedes itself`);
    if (typeof record.reason !== 'string' || !record.reason.trim())
      throw new Error(`${where}: a superseded record gives a checkable "reason"`);
  } else if (record.supersededBy !== undefined) {
    throw new Error(`${where}: "supersededBy" is set but "status" is not superseded`);
  }
}

function recordStatus(record) {
  return record.status === 'superseded' ? 'superseded' : 'current';
}

/**
 * Every record by id, across stacks. A superseded record whose successor is
 * missing, or whose chain loops, is noted and treated as current.
 */
function indexRecords(stacks, notes) {
  const byId = new Map();
  for (const stack of stacks) for (const record of stack.records) byId.set(record.id, record);
  const broken = new Set();
  for (const record of byId.values()) {
    if (recordStatus(record) !== 'superseded') continue;
    const seen = new Set([record.id]);
    let at = record;
    while (recordStatus(at) === 'superseded' && !broken.has(at.id)) {
      const next = byId.get(at.supersededBy);
      if (!next) {
        notes.push(
          `record "${at.id}": successor "${at.supersededBy}" not found; treated as current`,
        );
        broken.add(at.id);
        break;
      }
      if (seen.has(next.id)) {
        notes.push(`record "${record.id}": its successors loop; treated as current`);
        broken.add(record.id);
        break;
      }
      seen.add(next.id);
      at = next;
    }
  }
  return {
    get: (id) => byId.get(id),
    status: (record) => (broken.has(record.id) ? 'current' : recordStatus(record)),
    /** The records after `record` along supersededBy, last one current. */
    chain(record) {
      const out = [];
      let at = record;
      while (!broken.has(at.id) && recordStatus(at) === 'superseded') {
        at = byId.get(at.supersededBy);
        out.push(at);
      }
      return out;
    },
  };
}

function loadStacks(options, notes) {
  const dir = resolveRecordsDir(options);
  let names;
  try {
    names = fs
      .readdirSync(dir)
      .filter((n) => n.endsWith('.json') && n !== DEFECTS_FILE)
      .sort();
  } catch {
    return [];
  }
  const stacks = [];
  for (const name of names) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      validateStack(data);
      stacks.push(data);
    } catch (error) {
      notes.push(`record file ${name} skipped: ${String(error.message).split('\n')[0]}`);
    }
  }
  return stacks;
}

function declaredNames(manifests) {
  const names = new Set();
  for (const manifest of manifests) {
    for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      for (const name of Object.keys(stringMap(manifest.data[section]))) names.add(name);
    }
  }
  return names;
}

function sameVersion(a, b) {
  if (a === b) return true;
  return semver.compare(a, b) === 0;
}

/** Compares one record with the repository: { name, yours, recorded, state } per item. */
function compareRecord(record, state) {
  const { runtime } = state.combination;
  const items = [];
  for (const [name, recorded] of Object.entries(stringMap(record.runtime))) {
    let yours = null;
    let same = false;
    if (name === 'node') {
      yours = runtime.node;
      same =
        yours !== null &&
        (sameVersion(yours.replace(/^v/, ''), recorded) ||
          semver.satisfies(recorded, yours) === true);
    } else if (runtime.packageManager === name) {
      yours = runtime.packageManagerVersion;
      same = yours !== null && sameVersion(yours, recorded);
    }
    items.push({
      name,
      yours,
      recorded,
      state: yours === null ? 'absent' : same ? 'same' : 'different',
    });
  }
  for (const [name, recorded] of Object.entries(stringMap(record.packages))) {
    // The first entry that is installed wins; otherwise the first declaration.
    const entries = state.entries.filter((e) => e.name === name);
    const entry = entries.find((e) => e.installed !== null) || entries[0];
    if (!entry) {
      items.push({ name, yours: null, recorded, state: 'absent' });
    } else if (entry.installed !== null) {
      items.push({
        name,
        yours: entry.installed,
        recorded,
        state: sameVersion(entry.installed, recorded) ? 'same' : 'different',
      });
    } else {
      items.push({
        name,
        yours: entry.declared,
        recorded,
        state: semver.satisfies(recorded, entry.declared) === true ? 'same' : 'different',
      });
    }
  }
  return items;
}

/** 'behind' or 'ahead' by the lower bound of what the project declares; 'differs' when they cannot be ordered. */
function compareDirection(yours, recorded) {
  const lower = semver.lowerBound(typeof yours === 'string' ? yours.replace(/^v/, '') : yours);
  const order = lower === null ? null : semver.compare(lower, recorded);
  return order === null || order === 0 ? 'differs' : order < 0 ? 'behind' : 'ahead';
}

function isBetter(a, b) {
  if (!b) return true;
  if (a.same !== b.same) return a.same > b.same;
  const levelA = LEVEL_RANK[a.record.level];
  const levelB = LEVEL_RANK[b.record.level];
  if (levelA !== levelB) return levelA > levelB;
  if (a.record.date !== b.record.date) return a.record.date > b.record.date;
  return a.record.id < b.record.id;
}

/** Stacks whose every `identifiedBy` name is declared in some manifest. */
function applicableStacks(stacks, manifests) {
  const declared = declaredNames(manifests);
  return stacks.filter(
    (s) =>
      Array.isArray(s.identifiedBy) &&
      s.identifiedBy.length > 0 &&
      s.identifiedBy.every((name) => typeof name === 'string' && declared.has(name)),
  );
}

/** The fields of a record that a report shows. */
function recordSummary(record, index, defects) {
  return {
    id: record.id,
    level: record.level,
    date: record.date,
    usedFor: record.usedFor || null,
    successes: Array.isArray(record.successes) ? record.successes.length : 0,
    recommendation: isObject(record.recommendation) ? record.recommendation : null,
    status: index.status(record),
    reason: typeof record.reason === 'string' ? record.reason : null,
    defects: defects.of(record),
  };
}

function differencesOf(items) {
  return items
    .filter((i) => i.state !== 'same')
    .map((i) => ({
      name: i.name,
      yours: i.yours,
      recorded: i.recorded,
      kind: i.state,
      compared: i.state === 'absent' ? null : compareDirection(i.yours, i.recorded),
    }));
}

/**
 * Comparing: every record is a candidate, superseded ones included, because
 * the closest record is the one the project resembles. When it is superseded,
 * the chain of successors is followed to its end and the project is compared
 * with that record too.
 */
function matchRecords(state, stacks, notes, options = {}) {
  const applicable = applicableStacks(stacks, state.manifests);
  const index = indexRecords(stacks, notes);
  const closest = [];
  for (const stack of applicable) {
    let best = null;
    for (const record of stack.records) {
      const items = compareRecord(record, state);
      const candidate = { record, items, same: items.filter((i) => i.state === 'same').length };
      if (isBetter(candidate, best)) best = candidate;
    }
    if (best) closest.push({ stack, best, chain: index.chain(best.record) });
  }
  const looked = closest.flatMap((c) => [c.best.record, ...c.chain]);
  const defects = defectLookup(resolveRecordsDir(options), looked, options.remote, notes);
  const result = closest.map(({ stack, best, chain }) => {
    const record = recordSummary(best.record, index, defects);
    let successor = null;
    if (chain.length) {
      const end = chain[chain.length - 1];
      const items = compareRecord(end, state);
      successor = {
        chain: chain.map((r) => r.id),
        reasons: [best.record, ...chain.slice(0, -1)].map((r) => ({ id: r.id, reason: r.reason })),
        record: recordSummary(end, index, defects),
        same: items.filter((i) => i.state === 'same').length,
        total: items.length,
        differences: differencesOf(items),
      };
    }
    return {
      stack: stack.stack,
      title: typeof stack.title === 'string' ? stack.title : stack.stack,
      record,
      same: best.same,
      total: best.items.length,
      differences: differencesOf(best.items),
      successor,
      // A known defect with no verified successor: the record stays current.
      noSuccessor: !successor && record.defects.length > 0,
      defectsChecked: defects.checked,
      otherRecords: stack.records.length - 1,
    };
  });
  if (!result.length) notes.push('no verified record matches this stack');
  return result;
}

// --- conflicts --------------------------------------------------------------

function exactNode(runtime) {
  return runtime.nodeSource === '.node-version' && semver.parse(runtime.node) ? runtime.node : null;
}

function collectEngineConflicts(state, tree) {
  const node = exactNode(state.combination.runtime);
  if (!node || !state.treeExists) return [];
  const result = [];
  for (const item of tree()) {
    if (item.engineNode && semver.satisfies(node, item.engineNode) === false) {
      result.push({ name: item.name, version: item.version, range: item.engineNode, node });
    }
  }
  return result;
}

function collectPeerConflicts(state) {
  if (!state.treeExists) return [];
  const result = [];
  const seen = new Set();
  for (const manifest of state.manifests) {
    for (const section of DEP_SECTIONS) {
      for (const name of Object.keys(stringMap(manifest.data[section]))) {
        const dep = state.installed(name, manifest.dir);
        if (!dep) continue;
        const peers = stringMap(dep.pkg.peerDependencies);
        for (const [peer, range] of Object.entries(peers)) {
          if (typeof range !== 'string' || !PACKAGE_NAME.test(peer)) continue;
          const meta = stringMap(stringMap(dep.pkg.peerDependenciesMeta)[peer]);
          // The sibling of the dependency's real directory is where pnpm and npm both put its peers.
          let siblings = path.dirname(dep.dir);
          if (name.startsWith('@')) siblings = path.dirname(siblings);
          let found = null;
          const data = readJson(path.join(siblings, ...peer.split('/'), 'package.json'));
          if (data && typeof data.version === 'string') found = data.version;
          else {
            const via = state.installed(peer, manifest.dir);
            if (via) found = via.version;
          }
          let kind = null;
          if (found === null) {
            if (meta.optional === true) continue;
            kind = 'missing';
          } else if (semver.satisfies(found, range) === false) kind = 'mismatch';
          else continue;
          const key = `${manifest.path}\0${name}@${dep.version}\0${peer}`;
          if (seen.has(key)) continue;
          seen.add(key);
          result.push({
            name,
            version: dep.version,
            peer,
            range,
            installedPeer: found,
            kind,
            manifest: manifest.path,
          });
        }
      }
    }
  }
  return result;
}

// --- targets ----------------------------------------------------------------

function countUsage(ctx, name) {
  const files = [...(buildGraph(ctx).packageUsers.get(name) || [])].sort();
  return { files: files.length, examples: files.slice(0, MAX_EXAMPLES) };
}

function githubUrl(owner, repo) {
  return `https://github.com/${owner}/${repo.replace(/\.git$/, '')}/releases`;
}

/** Turns a package.json `repository` value into a releases page when it is a GitHub repository. */
function normaliseRepository(value) {
  const text = isObject(value) ? value.url : value;
  if (typeof text !== 'string') return null;
  const trimmed = text.trim().replace(/^git\+/, '');
  let match = /^github:([\w.-]+)\/([\w.-]+)$/.exec(trimmed);
  if (!match) match = /^git@github\.com:([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(trimmed);
  if (!match)
    match =
      /^(?:https?|git|ssh):\/\/(?:[^@/]+@)?github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?].*)?$/.exec(
        trimmed,
      );
  if (!match) match = /^([\w.-]+)\/([\w.-]+)$/.exec(trimmed);
  if (match) return githubUrl(match[1], match[2]);
  return /^https?:\/\//.test(trimmed) ? trimmed.replace(/\.git$/, '') : null;
}

function changeNotesFor(pkg) {
  const urls = [];
  const repository = normaliseRepository(pkg.repository);
  if (repository) urls.push(repository);
  if (
    typeof pkg.homepage === 'string' &&
    /^https?:\/\//.test(pkg.homepage) &&
    !urls.includes(pkg.homepage)
  )
    urls.push(pkg.homepage);
  return urls;
}

function npmAvailable() {
  try {
    execFileSync('npm', ['--version'], { stdio: 'ignore', timeout: 10000 });
    return true;
  } catch {
    return false;
  }
}

function fetchRequirements(name, version, state, notes) {
  let data;
  try {
    const out = execFileSync(
      'npm',
      [
        'view',
        `${name}@${version}`,
        'engines',
        'peerDependencies',
        'peerDependenciesMeta',
        '--json',
      ],
      {
        cwd: os.tmpdir(),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: NPM_TIMEOUT_MS,
      },
    );
    data = out.trim() ? JSON.parse(out) : {};
  } catch (error) {
    const detail = String((error.stderr && error.stderr.toString()) || error.message || error)
      .trim()
      .split('\n')[0];
    notes.push(`npm view ${name}@${version}: ${detail}`);
    return null;
  }
  if (Array.isArray(data)) data = data[data.length - 1] || {};
  if (!isObject(data)) data = {};
  const engines = isObject(data.engines) ? data.engines : null;
  const peerDependencies = isObject(data.peerDependencies) ? data.peerDependencies : null;
  const meta = stringMap(data.peerDependenciesMeta);
  const node = exactNode(state.combination.runtime);
  const peerProblems = [];
  for (const [peer, range] of Object.entries(stringMap(peerDependencies))) {
    if (typeof range !== 'string') continue;
    const have = state.installed(peer, state.root);
    if (!have) {
      if (!stringMap(meta[peer]).optional)
        peerProblems.push({ peer, range, installed: null, kind: 'missing' });
    } else if (semver.satisfies(have.version, range) === false) {
      peerProblems.push({ peer, range, installed: have.version, kind: 'mismatch' });
    }
  }
  return {
    engines,
    peerDependencies,
    nodeOk:
      engines && typeof engines.node === 'string' && node
        ? semver.satisfies(node, engines.node)
        : null,
    peerProblems,
  };
}

function currentMajor(runtime) {
  if (runtime.nodeSource !== '.node-version') return null;
  const match = /^(\d+)/.exec(runtime.node || '');
  return match ? Number(match[1]) : null;
}

function nodeTarget(target, state, tree) {
  const { runtime } = state.combination;
  const current = currentMajor(runtime);
  const blocked = [];
  for (const manifest of state.manifests) {
    const range = stringMap(manifest.data.engines).node;
    if (typeof range === 'string' && semver.satisfies(target.version, range) === false) {
      blocked.push({ name: `(this repository) ${manifest.path}`, version: null, range });
    }
  }
  if (state.treeExists) {
    for (const item of tree()) {
      if (item.engineNode && semver.satisfies(target.version, item.engineNode) === false) {
        blocked.push({ name: item.name, version: item.version, range: item.engineNode });
      }
    }
  }
  return {
    target: target.raw,
    kind: 'node',
    current: runtime.node,
    majorChange: current !== null && current !== semver.major(target.version),
    blocked,
  };
}

function packageTarget(ctx, target, state, tree, notes) {
  const entries = state.entries.filter((e) => e.name === target.name);
  const entry = entries.find((e) => e.installed !== null) || entries[0] || null;
  const declaredIn = [...new Set(entries.map((e) => e.manifest))];
  const current = entry ? (entry.installed !== null ? entry.installed : entry.declared) : null;
  if (!entry)
    notes.push(`target ${target.raw}: ${target.name} is not declared in any package.json`);
  const have = entry && entry.installed !== null ? semver.parse(entry.installed) : null;
  const want = semver.parse(target.version);
  let majorChange = false;
  if (have) {
    majorChange =
      have.major !== want.major ||
      (have.major === 0 && want.major === 0 && have.minor !== want.minor);
  }
  const peerBlocked = [];
  if (state.treeExists) {
    for (const item of tree()) {
      const range = item.peers && item.peers[target.name];
      if (typeof range === 'string' && semver.satisfies(target.version, range) === false) {
        peerBlocked.push({ name: item.name, version: item.version, range });
      }
    }
  }
  const installedPkg = entry && entry.found ? entry.found.pkg : null;
  const result = {
    target: target.raw,
    kind: 'package',
    current,
    declaredIn,
    majorChange,
    peerBlocked,
    usage: countUsage(ctx, target.name),
    changeNotes: installedPkg ? changeNotesFor(installedPkg) : [],
    targetRequirements: null,
  };
  if (ctx.options.remote) {
    if (npmAvailable())
      result.targetRequirements = fetchRequirements(target.name, target.version, state, notes);
    else
      notes.push(
        `target ${target.raw}: --remote needs npm, which is not available; requirements not fetched`,
      );
  }
  return result;
}

// --- entry point ------------------------------------------------------------

function collectVersions(ctx) {
  const notes = [];
  const options = ctx.options || {};
  const state = prepare(ctx, notes);
  if (!state.manifests.length) return { ...emptyVersions(), notes };
  state.root = ctx.repo;

  let cache = null;
  const tree = () => {
    if (!cache)
      cache = ctx.guard(notes, 'installed packages', () => enumerateInstalled(ctx.repo, notes), []);
    return cache;
  };

  const stacks = loadStacks(options, notes);
  const records = ctx.guard(
    notes,
    'records',
    () => matchRecords(state, stacks, notes, options),
    [],
  );
  const engineConflicts = ctx.guard(
    notes,
    'engine conflicts',
    () => collectEngineConflicts(state, tree),
    [],
  );
  const peerConflicts = ctx.guard(notes, 'peer conflicts', () => collectPeerConflicts(state), []);
  const targets = [];
  for (const target of options.targets || []) {
    const result = ctx.guard(
      notes,
      `target ${target.raw}`,
      () =>
        target.name === 'node'
          ? nodeTarget(target, state, tree)
          : packageTarget(ctx, target, state, tree, notes),
      null,
    );
    if (result) targets.push(result);
  }
  return {
    combination: state.combination,
    records,
    engineConflicts,
    peerConflicts,
    targets,
    notes,
  };
}

module.exports = {
  collectVersions,
  versionsCount,
  emptyVersions,
  parseTarget,
  prepare,
  loadStacks,
  applicableStacks,
  matchRecords,
  indexRecords,
  resolveRecordsDir,
  LEVEL_RANK,
  normaliseRepository,
};
