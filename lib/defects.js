/**
 * Known defects of the versions a verified record names. A defect belongs to a
 * package and a version range, not to a record: it is matched when records are
 * read, so one defect flags every record that uses a matching version, and no
 * record file is edited for it.
 *
 * Two sources:
 * - `docs/records/defects.json`, kept in this kit: defects an advisory lookup
 *   of the record's own packages does not find, such as an advisory on a
 *   package that one of them always pulls in. Always read; no network.
 * - Advisory databases, only with `--remote`: the npm registry's bulk advisory
 *   endpoint, which serves the GitHub advisory database and is what `npm audit`
 *   asks. One request for every package version looked up.
 *
 * Nothing from a scanned repository is read here; only record versions.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const semver = require('./semver');

const DEFECTS_FILE = 'defects.json';
const SEVERITIES = ['low', 'moderate', 'high', 'critical'];
const ADVISORY_URL = 'https://registry.npmjs.org/-/npm/v1/security/advisories/bulk';
const FETCH_TIMEOUT_MS = 30000;
const ADVISORY_ID = /^GHSA(?:-[0-9a-z]{4}){3}$/;

// Runs in a child process so that the synchronous CLI can wait for fetch.
// Reads { url, body } on stdin and prints the JSON response.
const FETCH_SCRIPT = `
let input = '';
process.stdin.on('data', (c) => (input += c));
process.stdin.on('end', async () => {
  try {
    const { url, body } = JSON.parse(input);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(${FETCH_TIMEOUT_MS - 2000}),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    process.stdout.write(await res.text());
  } catch (error) {
    process.stderr.write(String(error && error.message ? error.message : error));
    process.exit(1);
  }
});
`;

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function severityRank(severity) {
  return SEVERITIES.indexOf(severity);
}

function validateDefects(data) {
  if (!isObject(data) || !Array.isArray(data.defects))
    throw new Error('expected an object with a "defects" list');
  data.defects.forEach((d, i) => {
    const where = `defect ${i + 1}`;
    if (!isObject(d)) throw new Error(`${where} is not an object`);
    for (const key of ['package', 'range', 'reason'])
      if (typeof d[key] !== 'string' || !d[key].trim())
        throw new Error(`${where}: "${key}" must be text`);
    if (!SEVERITIES.includes(d.severity))
      throw new Error(`${where}: "severity" must be one of ${SEVERITIES.join(', ')}`);
    if (semver.satisfies('0.0.0', d.range) === null)
      throw new Error(`${where}: range "${d.range}" cannot be read`);
    const evidence = Array.isArray(d.evidence) ? d.evidence : [d.evidence];
    if (!evidence.length || evidence.some((e) => typeof e !== 'string' || !/^https:\/\//.test(e)))
      throw new Error(`${where}: "evidence" must be one or more https links`);
    if (
      d.advisories !== undefined &&
      (!Array.isArray(d.advisories) || d.advisories.some((a) => !ADVISORY_ID.test(a)))
    )
      throw new Error(`${where}: "advisories" must list GHSA identifiers`);
  });
}

/** The kit's own defect entries, or [] with a note when the file is unreadable. */
function loadDefects(recordsDir, notes) {
  const file = path.join(recordsDir, DEFECTS_FILE);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  try {
    const data = JSON.parse(text);
    validateDefects(data);
    return data.defects.map((d) => ({
      ...d,
      evidence: Array.isArray(d.evidence) ? d.evidence : [d.evidence],
      advisories: d.advisories || [],
    }));
  } catch (error) {
    notes.push(`${DEFECTS_FILE} skipped: ${String(error.message).split('\n')[0]}`);
    return [];
  }
}

/**
 * Every { name, version, runtime } a record names. Runtime entries (node, the
 * package manager) are matched against the kit's list only: an npm package of
 * the same name is a different thing.
 */
function recordVersions(record) {
  const out = [];
  for (const key of ['runtime', 'packages'])
    for (const [name, version] of Object.entries(isObject(record[key]) ? record[key] : {}))
      if (typeof version === 'string') out.push({ name, version, runtime: key === 'runtime' });
  return out;
}

function advisoryId(advisory) {
  const fromUrl = /\/(GHSA-[\w-]+)\/?$/.exec(String(advisory.url || ''));
  if (fromUrl) return fromUrl[1];
  return advisory.github_advisory_id || String(advisory.id || '');
}

/**
 * Advisories for the given versions, as Map name -> [{ id, url, title,
 * severity, range }], or null with a note when the lookup failed.
 * KIT_ADVISORIES_FILE names a file holding a bulk response, read in place of
 * the network (used by the tests).
 */
function fetchAdvisories(pairs, notes) {
  const body = {};
  for (const { name, version } of pairs) {
    if (!body[name]) body[name] = [];
    if (!body[name].includes(version)) body[name].push(version);
  }
  if (!Object.keys(body).length) return new Map();
  let data;
  try {
    let text;
    if (process.env.KIT_ADVISORIES_FILE)
      text = fs.readFileSync(process.env.KIT_ADVISORIES_FILE, 'utf8');
    else
      text = execFileSync(process.execPath, ['-e', FETCH_SCRIPT], {
        input: JSON.stringify({ url: ADVISORY_URL, body }),
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: FETCH_TIMEOUT_MS,
      });
    data = JSON.parse(text);
    if (!isObject(data)) throw new Error('the response is not an object');
  } catch (error) {
    const detail = String((error.stderr && error.stderr.toString()) || error.message || error)
      .trim()
      .split('\n')[0];
    notes.push(`advisory lookup failed (${detail}); only the kit's own defect list was used`);
    return null;
  }
  const result = new Map();
  for (const [name, list] of Object.entries(data)) {
    if (!Array.isArray(list)) continue;
    result.set(
      name,
      list
        .filter(isObject)
        .map((a) => ({
          id: advisoryId(a),
          url: typeof a.url === 'string' ? a.url : null,
          title: typeof a.title === 'string' ? a.title : '',
          severity: SEVERITIES.includes(a.severity) ? a.severity : 'moderate',
          range: typeof a.vulnerable_versions === 'string' ? a.vulnerable_versions : null,
        })),
    );
  }
  return result;
}

/**
 * Defects of one record: [{ package, version, severity, reason, advisories,
 * evidence, source }], most severe first. `advisories` is the Map from
 * fetchAdvisories, or null when the databases were not asked.
 */
function defectsFor(record, kitDefects, advisories) {
  const found = [];
  for (const { name, version, runtime } of recordVersions(record)) {
    const covered = new Set();
    for (const d of kitDefects) {
      if (d.package !== name || semver.satisfies(version, d.range) !== true) continue;
      for (const id of d.advisories) covered.add(id);
      found.push({
        package: name,
        version,
        severity: d.severity,
        range: d.range,
        reason: d.reason,
        advisories: d.advisories,
        evidence: d.evidence,
        source: 'kit',
      });
    }
    for (const a of (!runtime && advisories && advisories.get(name)) || []) {
      // The bulk endpoint answers for every version sent for this name.
      if (a.range && semver.satisfies(version, a.range) === false) continue;
      if (covered.has(a.id)) continue;
      covered.add(a.id);
      found.push({
        package: name,
        version,
        severity: a.severity,
        range: a.range,
        reason: a.title,
        advisories: a.id ? [a.id] : [],
        evidence: a.url ? [a.url] : [],
        source: 'advisory database',
      });
    }
  }
  return found.sort(
    (x, y) =>
      severityRank(y.severity) - severityRank(x.severity) ||
      (x.package < y.package ? -1 : x.package > y.package ? 1 : 0),
  );
}

function hasCritical(defects) {
  return defects.some((d) => d.severity === 'critical');
}

/**
 * Builds the defect lookup used by the versions column and `kit records`:
 * reads the kit's list, and with `remote` asks the advisory databases once for
 * every version of the given records.
 */
function defectLookup(recordsDir, records, remote, notes) {
  const kitDefects = loadDefects(recordsDir, notes);
  let advisories = null;
  if (remote)
    advisories = fetchAdvisories(
      records.flatMap(recordVersions).filter((v) => !v.runtime),
      notes,
    );
  else if (records.length)
    notes.push(
      "advisory databases not checked; defects come from the kit's own list only (--remote looks them up)",
    );
  return {
    checked: advisories !== null,
    of: (record) => defectsFor(record, kitDefects, advisories),
  };
}

module.exports = {
  DEFECTS_FILE,
  SEVERITIES,
  validateDefects,
  loadDefects,
  recordVersions,
  fetchAdvisories,
  defectsFor,
  defectLookup,
  hasCritical,
};
