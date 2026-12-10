/**
 * The design canvas kept in a repository: a read-only check of the folder.
 * The format is described in docs/design-canvas.md.
 */

const fs = require('node:fs');
const path = require('node:path');

const FORMAT = 1;
/**
 * What to change in a canvas to move it from one format to the next, keyed by
 * the format moved from. The check reads the latest format only: when FORMAT
 * goes up, the checks below are rewritten for the new format and one entry is
 * added here. Nothing reads an older format.
 */
const FORMAT_CHANGES = {};
const VIEWER = path.join(__dirname, '..', 'modules', 'design', 'files', 'design', 'index.html');
const DRAFT_PAGE = 'trials';
const DRAFT_PREFIX = 'Trial-';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function viewerVersion(html) {
  const found = /<meta name="canvas-viewer" content="([^"]*)"/.exec(html);
  return found ? found[1] : 'no version';
}

/** A folder with no viewer is left alone: the example and test canvases have none. */
function viewerDrift(dir) {
  const file = path.join(dir, 'index.html');
  if (!fs.existsSync(file) || !fs.existsSync(VIEWER)) return [];
  const mine = fs.readFileSync(file, 'utf8');
  const shipped = fs.readFileSync(VIEWER, 'utf8');
  if (mine === shipped) return [];
  const [have, want] = [viewerVersion(mine), viewerVersion(shipped)];
  const what =
    have === want
      ? `index.html differs from the kit's viewer ${want}: it was edited or formatted`
      : `index.html is viewer ${have}; the kit ships ${want}`;
  return [`${what}. Run \`kit init design\` to replace it; canvas.json and the boards are kept`];
}

/** Read-only check of a canvas folder. Returns the title line and the findings. */
function checkCanvas(dir, { find = [] } = {}) {
  const canvasPath = path.join(dir, 'canvas.json');
  if (!fs.existsSync(canvasPath)) throw new Error(`No canvas.json in ${dir}`);
  const canvas = readJson(canvasPath);
  const findings = [];
  const report = (title, rows) => {
    if (rows.length) findings.push({ title, rows });
  };

  report('The viewer is not the one this kit ships', viewerDrift(dir));

  if (canvas.format !== FORMAT) {
    const older = Number.isInteger(canvas.format) && canvas.format >= 1 && canvas.format < FORMAT;
    if (older) {
      // Only the latest format is checked. An older canvas is told what to change, then checked again.
      const steps = [];
      for (let from = canvas.format; from < FORMAT; from++) {
        for (const step of FORMAT_CHANGES[from] || [])
          steps.push(`format ${from} to ${from + 1}: ${step}`);
      }
      steps.push(`then set "format" to ${FORMAT} and run the check again`);
      report(
        `An older format (${canvas.format}); this check reads format ${FORMAT}. Change the canvas`,
        steps,
      );
    } else {
      report('Unknown format', [
        `format is ${JSON.stringify(canvas.format)}; this check reads format ${FORMAT}. A newer canvas needs a newer kit`,
      ]);
    }
    return { summary: canvas.title || '', findings };
  }
  const pages = new Map((canvas.pages || []).map((page) => [page.id, page.name]));
  const boards = canvas.boards || {};
  const notes = canvas.notes || {};
  const pageName = (id) => pages.get(id) || id || '(no page)';
  const boardsDir = path.join(dir, 'boards');
  const onDisk = fs.existsSync(boardsDir)
    ? fs.readdirSync(boardsDir).filter((f) => f.endsWith('.html'))
    : [];
  const names = Object.keys(boards).sort();

  report(
    'A board without a file in boards/',
    names.filter((name) => !onDisk.includes(name)),
  );
  report(
    'A file in boards/ that the structure file does not name',
    onDisk.filter((f) => !(f in boards)).sort(),
  );
  const order = canvas.order || [];
  report(
    '`order` and `boards` differ',
    [...names.filter((n) => !order.includes(n)), ...order.filter((n) => !(n in boards))].sort(),
  );
  report('A page that does not exist', [
    ...names.filter((n) => !pages.has(boards[n].page)).map((n) => `board ${n}: ${boards[n].page}`),
    ...Object.keys(notes)
      .filter((id) => !pages.has(notes[id].page))
      .map((id) => `note ${id}: ${notes[id].page}`),
    ...(canvas.launch && !pages.has(canvas.launch.page) ? [`launch: ${canvas.launch.page}`] : []),
  ]);
  report(
    'A board without a position or size',
    names.filter((n) => ['x', 'y', 'w', 'h'].some((k) => typeof boards[n][k] !== 'number')),
  );

  const overlaps = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = boards[names[i]];
      const b = boards[names[j]];
      if (a.page !== b.page) continue;
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) {
        overlaps.push(`${names[i]} and ${names[j]} (${pageName(a.page)})`);
      }
    }
  }
  report('Overlapping frames on one page', overlaps);

  report(
    `A board named ${DRAFT_PREFIX} outside the draft page`,
    names
      .filter((n) => n.startsWith(DRAFT_PREFIX) && boards[n].page !== DRAFT_PAGE)
      .map((n) => `${n} (${pageName(boards[n].page)})`),
  );
  if (pages.has(DRAFT_PAGE)) {
    report(
      `A board on the draft page whose name does not start with ${DRAFT_PREFIX}`,
      names.filter((n) => boards[n].page === DRAFT_PAGE && !n.startsWith(DRAFT_PREFIX)),
    );
  }
  const split = [];
  for (const name of names) {
    const narrow = /^(.+)-(Narrow|Phone)\.html$/.exec(name);
    if (!narrow) continue;
    const wide = boards[`${narrow[1]}.html`];
    if (wide && wide.page !== boards[name].page)
      split.push(`${name} (${pageName(boards[name].page)})`);
  }
  report('A narrow board on another page than its wide counterpart', split);

  const texts = new Map();
  for (const name of onDisk) texts.set(name, fs.readFileSync(path.join(boardsDir, name), 'utf8'));
  const network = [];
  const links = [];
  for (const [name, text] of texts) {
    const addresses = new Set();
    // A link in an <a> is where the drawn screen would go; it loads nothing.
    for (const m of text.matchAll(/\bsrc\s*=\s*["'](?:https?:)?\/\/[^"']+["']/gi))
      addresses.add(m[0]);
    for (const m of text.matchAll(/<link\b[^>]*\bhref\s*=\s*["'](?:https?:)?\/\/[^"']+["']/gi))
      addresses.add(m[0]);
    for (const m of text.matchAll(/url\(\s*["']?(?:https?:)?\/\/[^)]+\)/gi)) addresses.add(m[0]);
    for (const m of text.matchAll(/@import\s+["'](?:https?:)?\/\/[^"']+["']/gi))
      addresses.add(m[0]);
    const loaded = [...addresses];
    if (loaded.length)
      network.push(
        `${name}: ${loaded[0].slice(0, 80)}${loaded.length > 1 ? ` (+${loaded.length - 1})` : ''}`,
      );
    for (const m of text.matchAll(/href\s*=\s*["']((?:\.\/)?[\w.-]+\.html)(?:#[^"']*)?["']/gi)) {
      const target = m[1].replace(/^\.\//, '');
      if (!(target in boards)) links.push(`${name} → ${target}`);
    }
  }
  report('A network address a board would load', network.sort());
  report('A link to a board that does not exist', links.sort());

  if (canvas.copy !== undefined) {
    const { missing, strings } = readCopy(dir, canvas.copy);
    report('A `copy` path that does not exist', missing);
    const confirmed = names.filter((n) => boards[n].page !== DRAFT_PAGE && texts.has(n));
    report(
      "Wording on a confirmed board that is close to the product's but not the same",
      copyDrift(
        confirmed.map((n) => [n, texts.get(n)]),
        strings,
      ),
    );
  }

  for (const term of find) {
    const hits = [];
    for (const [id, note] of Object.entries(notes)) {
      if ((note.text || '').includes(term)) hits.push(`note ${id} (${pageName(note.page)})`);
    }
    for (const name of names)
      if ((boards[name].title || '').includes(term)) hits.push(`title of ${name}`);
    for (const [name, text] of texts) {
      const count = text.split(term).length - 1;
      if (count) hits.push(`${name} (${count})`);
    }
    report(`"${term}" is still present`, hits);
  }

  const summary = `${canvas.title || ''} · ${pages.size} pages · ${names.length} boards · ${Object.keys(notes).length} notes`;
  return { summary, findings };
}

const COPY_ENDINGS = /\.(?:[cm]?[jt]sx?|json|vue|svelte|astro)$/;
const COPY_SKIPPED = /\.(?:test|spec|d)\.[^.]+$/;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };

function tidy(text) {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Collects the string literals of the files `copy` names. Paths are relative
 * to the canvas folder; a folder is read through. The files are read as text.
 */
function readCopy(dir, copy) {
  const missing = [];
  const strings = new Set();
  const files = [];
  const collect = (target) => {
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(target)) {
        if (entry !== 'node_modules' && !entry.startsWith('.')) collect(path.join(target, entry));
      }
    } else if (COPY_ENDINGS.test(target) && !COPY_SKIPPED.test(target)) files.push(target);
  };
  for (const entry of Array.isArray(copy) ? copy : [copy]) {
    const target = path.resolve(dir, String(entry));
    if (fs.existsSync(target)) collect(target);
    else missing.push(String(entry));
  }
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const m of source.matchAll(
      /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g,
    )) {
      const raw = m[1] ?? m[2] ?? m[3];
      const value = tidy(raw.replace(/\\n/g, ' ').replace(/\\(.)/g, '$1'));
      if (value.length >= 2 && /\p{L}/u.test(value)) strings.add(value);
    }
  }
  return { missing, strings: [...strings] };
}

/** The text a board shows: text between tags and the labels a reader would meet. */
function shownText(html) {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|script|title)\b[\s\S]*?<\/\1>/gi, '');
  const found = [];
  for (const m of body.matchAll(/\b(?:placeholder|aria-label|alt)="([^"]*)"/g)) found.push(m[1]);
  for (const piece of body.replace(/<[^>]+>/g, '\n').split('\n')) found.push(piece);
  const shown = new Set();
  for (const piece of found) {
    const text = tidy(piece.replace(/&(#?\w+);/g, (whole, key) => ENTITIES[key] ?? whole));
    if (text.length >= 6 && /\p{L}{2}/u.test(text)) shown.add(text);
  }
  return [...shown];
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Edit distance, given up early (as Infinity) when the lengths alone put the two too far apart. */
function distance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return Infinity;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

/**
 * Board text that is nearly, but not exactly, one of the product's strings.
 * Text with no near string is taken for sample content and left alone.
 */
function copyDrift(boardTexts, strings) {
  // Markup inside a message ([[like this]]) is not shown; a placeholder ({name}) stands for any text.
  const plain = strings.map((s) => tidy(s.replace(/\[\[|\]\]/g, '')));
  const exact = new Set(plain);
  const patterns = [];
  for (const s of plain) {
    if (!/\{[^}]*\}/.test(s)) continue;
    const literal = s.replace(/\$?\{[^}]*\}/g, '').replace(/[\s\p{P}]/gu, '');
    if (literal.length < 3) continue;
    patterns.push(
      new RegExp(
        `^${s
          .split(/\$?\{[^}]*\}/)
          .map(escapeRegExp)
          .join('.+?')}$`,
      ),
    );
  }
  const candidates = plain.filter((s) => s.length >= 6 && s.length <= 300);
  const verdicts = new Map();
  const judge = (text) => {
    if (verdicts.has(text)) return verdicts.get(text);
    let verdict = null;
    const same =
      exact.has(text) ||
      patterns.some((pattern) => pattern.test(text)) ||
      candidates.some(
        (s) => s.includes(text) || (text.includes(s) && s.length >= text.length * 0.6),
      );
    if (!same && text.length <= 300) {
      // Short text needs to be closer: two short labels are easily alike by chance.
      const allowed = Math.floor(text.length * (text.length < 12 ? 0.2 : 0.3));
      let best = allowed + 1;
      for (const s of candidates) {
        const d = distance(text, s, best - 1);
        if (d < best) {
          best = d;
          verdict = s;
        }
      }
      if (best > allowed) verdict = null;
    }
    verdicts.set(text, verdict);
    return verdict;
  };
  const drift = new Map();
  for (const [name, html] of boardTexts) {
    for (const text of shownText(html)) {
      const near = judge(text);
      if (!near) continue;
      if (!drift.has(text)) drift.set(text, { near, boards: [] });
      drift.get(text).boards.push(name);
    }
  }
  return [...drift].map(([text, { near, boards: on }]) => {
    const where = on.length > 2 ? `${on[0]} and ${on.length - 1} more` : on.join(', ');
    return `board: "${text}" / product: "${near}" (${where})`;
  });
}

module.exports = { checkCanvas, FORMAT };
