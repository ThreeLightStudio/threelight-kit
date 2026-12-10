/**
 * The design canvas kept in a repository: a read-only check of the folder.
 * The format is described in docs/design-canvas.md.
 */

const fs = require('node:fs');
const path = require('node:path');

const FORMAT = 1;
const DRAFT_PAGE = 'trials';
const DRAFT_PREFIX = 'Trial-';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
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

  if (canvas.format !== FORMAT) {
    report('Unknown format', [
      `format is ${JSON.stringify(canvas.format)}; this check reads format ${FORMAT}`,
    ]);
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

module.exports = { checkCanvas, FORMAT };
