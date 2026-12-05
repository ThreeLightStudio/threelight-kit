/**
 * Minimal semver without dependencies: just enough to compare installed
 * versions with the ranges that package.json files declare.
 *
 * parse(version)            -> { major, minor, patch, prerelease: [...] } or null
 * compare(a, b)             -> -1, 0, 1 (null when either side does not parse)
 * satisfies(version, range) -> true, false, or null when the range cannot be read
 * major(version)            -> number or null
 *
 * Ranges: `||` alternatives, space-separated AND, >= > <= < =, bare versions,
 * ^ (with the 0.x rules), ~, x-ranges (1, 1.x, 1.2.x, *, empty), hyphen ranges
 * and partial versions in comparators (>=18, <25).
 *
 * Prerelease rule (npm's, kept simple): a prerelease version satisfies an
 * alternative only if some comparator in that alternative has the same
 * major.minor.patch and carries a prerelease itself. Upper bounds produced by
 * ^, ~ and x-ranges carry no prerelease.
 */

const NUMBER = '(?:0|[1-9]\\d*)';
const PRERELEASE = '[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*';
const FULL = new RegExp(
  `^v?(${NUMBER})\\.(${NUMBER})\\.(${NUMBER})(?:-(${PRERELEASE}))?(?:\\+[0-9A-Za-z.-]+)?$`,
);
const PARTIAL = new RegExp(
  `^v?(${NUMBER}|[xX*])(?:\\.(${NUMBER}|[xX*]))?(?:\\.(${NUMBER}|[xX*]))?(?:-(${PRERELEASE}))?(?:\\+[0-9A-Za-z.-]+)?$`,
);

function parse(version) {
  if (typeof version !== 'string') return null;
  const match = FULL.exec(version.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4]
      ? match[4].split('.').map((id) => (/^\d+$/.test(id) ? Number(id) : id))
      : [],
  };
}

function asParsed(value) {
  return typeof value === 'string' ? parse(value) : value;
}

function compareIdentifiers(a, b) {
  const aNumber = typeof a === 'number';
  const bNumber = typeof b === 'number';
  if (aNumber && bNumber) return a === b ? 0 : a < b ? -1 : 1;
  if (aNumber) return -1;
  if (bNumber) return 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

function compare(a, b) {
  const x = asParsed(a);
  const y = asParsed(b);
  if (!x || !y) return null;
  for (const key of ['major', 'minor', 'patch']) {
    if (x[key] !== y[key]) return x[key] < y[key] ? -1 : 1;
  }
  if (!x.prerelease.length && !y.prerelease.length) return 0;
  if (!x.prerelease.length) return 1;
  if (!y.prerelease.length) return -1;
  const length = Math.max(x.prerelease.length, y.prerelease.length);
  for (let i = 0; i < length; i++) {
    if (x.prerelease[i] === undefined) return -1;
    if (y.prerelease[i] === undefined) return 1;
    const result = compareIdentifiers(x.prerelease[i], y.prerelease[i]);
    if (result) return result;
  }
  return 0;
}

function major(version) {
  const parsed = parse(version);
  return parsed ? parsed.major : null;
}

// --- ranges -----------------------------------------------------------------

const v = (major, minor, patch, prerelease = []) => ({ major, minor, patch, prerelease });
const gte = (version) => ({ op: '>=', version });
const lt = (version) => ({ op: '<', version });

/** Parses a possibly partial version; missing or wildcard parts are null. */
function parsePartial(text) {
  const match = PARTIAL.exec(text);
  if (!match) return null;
  const part = (value) => (value === undefined || /^[xX*]$/.test(value) ? null : Number(value));
  const result = {
    major: part(match[1]),
    minor: part(match[2]),
    patch: part(match[3]),
    prerelease: match[4]
      ? match[4].split('.').map((id) => (/^\d+$/.test(id) ? Number(id) : id))
      : [],
  };
  // 1.x.3 is not a version anyone means: a wildcard hides everything after it.
  if (result.major === null) return { major: null, minor: null, patch: null, prerelease: [] };
  if (result.minor === null) return { ...result, patch: null, prerelease: [] };
  if (result.patch === null) return { ...result, prerelease: [] };
  return result;
}

/** Comparators for `<op><partial>`; [] means any version; null means unreadable. */
function comparatorsFor(op, text) {
  const p = parsePartial(text);
  if (!p) return null;
  const { major: M, minor: m, patch: pt, prerelease } = p;
  if (M === null) return [];
  const floor = v(M, m === null ? 0 : m, pt === null ? 0 : pt, prerelease);
  switch (op) {
    case '':
    case '=':
      if (m === null) return [gte(floor), lt(v(M + 1, 0, 0))];
      if (pt === null) return [gte(floor), lt(v(M, m + 1, 0))];
      return [{ op: '=', version: floor }];
    case '^':
      if (m === null) return [gte(floor), lt(v(M + 1, 0, 0))];
      if (M > 0) return [gte(floor), lt(v(M + 1, 0, 0))];
      if (pt === null) return [gte(floor), lt(v(0, m + 1, 0))];
      if (m > 0) return [gte(floor), lt(v(0, m + 1, 0))];
      return [gte(floor), lt(v(0, 0, pt + 1))];
    case '~':
      if (m === null) return [gte(floor), lt(v(M + 1, 0, 0))];
      return [gte(floor), lt(v(M, m + 1, 0))];
    case '>=':
      return [gte(floor)];
    case '>':
      if (m === null) return [gte(v(M + 1, 0, 0))];
      if (pt === null) return [gte(v(M, m + 1, 0))];
      return [{ op: '>', version: floor }];
    case '<=':
      if (m === null) return [lt(v(M + 1, 0, 0))];
      if (pt === null) return [lt(v(M, m + 1, 0))];
      return [{ op: '<=', version: floor }];
    case '<':
      return [lt(floor)];
    default:
      return null;
  }
}

/** Comparators of one `||` alternative, or null when any part is unreadable. */
function parseAlternative(text) {
  let source = text.trim();
  // Hyphen range: "1.2.3 - 2.3.4"
  const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(source);
  if (hyphen) {
    const from = parsePartial(hyphen[1]);
    const to = parsePartial(hyphen[2]);
    if (!from || !to) return null;
    const lower =
      from.major === null
        ? []
        : [
            gte(
              v(
                from.major,
                from.minor === null ? 0 : from.minor,
                from.patch === null ? 0 : from.patch,
                from.prerelease,
              ),
            ),
          ];
    let upper = [];
    if (to.major !== null) {
      if (to.minor === null) upper = [lt(v(to.major + 1, 0, 0))];
      else if (to.patch === null) upper = [lt(v(to.major, to.minor + 1, 0))];
      else upper = [{ op: '<=', version: v(to.major, to.minor, to.patch, to.prerelease) }];
    }
    return [...lower, ...upper];
  }
  // ">= 1.2.3" is the same as ">=1.2.3"
  source = source.replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1');
  if (!source) return [];
  const comparators = [];
  for (const token of source.split(/\s+/)) {
    const match = /^(>=|<=|>|<|=|\^|~)?(.*)$/.exec(token);
    const list = comparatorsFor(match[1] || '', match[2]);
    if (!list) return null;
    comparators.push(...list);
  }
  return comparators;
}

function test(version, comparator) {
  const result = compare(version, comparator.version);
  switch (comparator.op) {
    case '>=':
      return result >= 0;
    case '>':
      return result > 0;
    case '<=':
      return result <= 0;
    case '<':
      return result < 0;
    default:
      return result === 0;
  }
}

function matches(version, comparators) {
  if (version.prerelease.length) {
    const allowed = comparators.some(
      (c) =>
        c.version.prerelease.length &&
        c.version.major === version.major &&
        c.version.minor === version.minor &&
        c.version.patch === version.patch,
    );
    if (!allowed) return false;
  }
  return comparators.every((c) => test(version, c));
}

function satisfies(version, range) {
  const parsed = parse(version);
  if (!parsed || typeof range !== 'string') return null;
  const alternatives = range.split('||').map(parseAlternative);
  let unreadable = false;
  for (const comparators of alternatives) {
    if (comparators === null) unreadable = true;
    else if (matches(parsed, comparators)) return true;
  }
  return unreadable ? null : false;
}

/**
 * The lowest version a range allows, as a version string, or null when the
 * range is unreadable. A plain version is its own lower bound.
 */
function lowerBound(range) {
  if (typeof range !== 'string') return null;
  let lowest = null;
  for (const alternative of range.split('||')) {
    const comparators = parseAlternative(alternative);
    if (comparators === null) return null;
    let floor = v(0, 0, 0);
    for (const c of comparators) {
      if ((c.op === '>=' || c.op === '>' || c.op === '=') && compare(c.version, floor) > 0)
        floor = c.version;
    }
    if (!lowest || compare(floor, lowest) < 0) lowest = floor;
  }
  if (!lowest) return null;
  const pre = lowest.prerelease.length ? `-${lowest.prerelease.join('.')}` : '';
  return `${lowest.major}.${lowest.minor}.${lowest.patch}${pre}`;
}

module.exports = { parse, compare, satisfies, major, lowerBound };
