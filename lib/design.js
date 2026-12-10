/**
 * The design canvas kept in a repository: moving a hosted canvas download into
 * the folder, and a read-only check of the folder. The format is described in
 * docs/design-canvas.md.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FORMAT = 1;
const HOSTED_ENDING = '.dc.html';
const DRAFT_PAGE = 'trials';
const DRAFT_PREFIX = 'Trial-';
const FONT_ENDINGS = {
  'font/woff2': 'woff2',
  'font/woff': 'woff',
  'font/ttf': 'ttf',
  'font/otf': 'otf',
};
/** The logic block the hosted tool writes for a board that has no logic of its own. */
const EMPTY_LOGIC = 'class Component extends DCLogic { renderVals() { return {}; } }';
const NOTE_FIELDS = ['page', 'x', 'y', 'w', 'text', 'fill', 'kind'];
const BOARD_FIELDS = ['page', 'x', 'y', 'w', 'h', 'title', 'expand', 'is_interactive'];

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function plainName(name) {
  return name.endsWith(HOSTED_ENDING) ? `${name.slice(0, -HOSTED_ENDING.length)}.html` : name;
}

/**
 * Rewrites one hosted board as a plain document. Returns the document, the
 * fonts taken out of it and the reasons it needs a look by hand.
 */
function moveBoard(name, text) {
  const odd = [];
  const fonts = [];
  const wrapped = /<x-dc>([\s\S]*)<\/x-dc>/.exec(text);
  if (!wrapped)
    return { html: null, fonts, odd: ['no wrapping element: not a board of the hosted tool'] };

  const lang = (/<html[^>]*\blang="([^"]+)"/.exec(text) || [])[1] || 'en';
  const title = (/<title>([\s\S]*?)<\/title>/.exec(text) || [])[1] || name;
  const inner = wrapped[1];
  const heads = [];
  const body = inner
    .replace(/<helmet>([\s\S]*?)<\/helmet>\n?/g, (_, head) => {
      heads.push(head.replace(/^\n+|\n+$/g, ''));
      return '';
    })
    .replace(/^\n+|\n+$/g, '');

  const logic = (/<script type="text\/x-dc"[^>]*>([\s\S]*?)<\/script>/.exec(
    text.slice(wrapped.index),
  ) || [])[1];
  if (logic && logic.replace(/\s+/g, ' ').trim() !== EMPTY_LOGIC) odd.push('has logic of its own');
  if (/\{\{/.test(body)) odd.push('uses template values');
  if (/<dc-/.test(body)) odd.push('draws another board inside it');
  if (/<script/i.test(body)) odd.push('has a script');

  let head = heads.join('\n');
  head = head.replace(
    /url\(\s*["']?data:(font\/[\w+-]+);base64,([A-Za-z0-9+/=]+)["']?\s*\)/g,
    (match, kind, data, offset) => {
      const ending = FONT_ENDINGS[kind];
      if (!ending) return match;
      const bytes = Buffer.from(data, 'base64');
      const families = [...head.slice(0, offset).matchAll(/font-family:\s*'?([\w ]+)'?/g)];
      const family = families.length ? families[families.length - 1][1].trim() : 'font';
      const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 8);
      const file = `${family.replace(/\W+/g, '-')}-${hash}.${ending}`;
      fonts.push({ file, bytes });
      return `url(../assets/fonts/${file})`;
    },
  );

  const html =
    `<!doctype html>\n<html lang="${lang}">\n<head>\n<meta charset="utf-8">\n<title>${title}</title>\n` +
    `${head}\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
  return { html, fonts, odd };
}

/**
 * Moves a downloaded hosted canvas (canvas.json and its board files in one
 * folder) into `dest`. Refuses to write over a canvas that already has boards.
 */
function moveCanvas(source, dest) {
  const sourceCanvas = path.join(source, 'canvas.json');
  if (!fs.existsSync(sourceCanvas)) throw new Error(`No canvas.json in ${source}`);
  const hosted = readJson(sourceCanvas);
  if ('format' in hosted) throw new Error(`${sourceCanvas} is already in the repository format`);
  if (!hosted.boards || !Array.isArray(hosted.pages))
    throw new Error(`${sourceCanvas} is not a canvas structure file`);

  const destCanvas = path.join(dest, 'canvas.json');
  if (fs.existsSync(destCanvas)) {
    const existing = readJson(destCanvas);
    if (Object.keys(existing.boards || {}).length) {
      throw new Error(`${destCanvas} already has boards. Move into an empty canvas.`);
    }
  }
  const boardsDir = path.join(dest, 'boards');
  if (fs.existsSync(boardsDir) && fs.readdirSync(boardsDir).length) {
    throw new Error(`${boardsDir} is not empty. Move into an empty canvas.`);
  }

  const report = { boards: [], fonts: new Map(), odd: [], missing: [], dropped: new Set() };
  const moved = new Map();
  for (const name of Object.keys(hosted.boards)) {
    const file = path.join(source, name);
    if (!fs.existsSync(file)) {
      report.missing.push(name);
      continue;
    }
    const result = moveBoard(name, fs.readFileSync(file, 'utf8'));
    for (const reason of result.odd) report.odd.push({ board: plainName(name), reason });
    if (!result.html) continue;
    moved.set(plainName(name), result);
  }

  fs.mkdirSync(boardsDir, { recursive: true });
  for (const [name, result] of moved) {
    fs.writeFileSync(path.join(boardsDir, name), result.html);
    report.boards.push(name);
    for (const font of result.fonts) {
      const fontsDir = path.join(dest, 'assets', 'fonts');
      fs.mkdirSync(fontsDir, { recursive: true });
      const target = path.join(fontsDir, font.file);
      if (!fs.existsSync(target)) fs.writeFileSync(target, font.bytes);
      if (!report.fonts.has(font.file))
        report.fonts.set(font.file, { bytes: font.bytes.length, boards: [] });
      report.fonts.get(font.file).boards.push(name);
    }
  }

  const pick = (entry, fields) => {
    const out = {};
    for (const field of fields) if (field in entry) out[field] = entry[field];
    for (const field of Object.keys(entry)) if (!fields.includes(field)) report.dropped.add(field);
    return out;
  };
  const notes = hosted.notes || {};
  const noteOrder = [
    ...(hosted.noteOrder || []).filter((id) => id in notes),
    ...Object.keys(notes).filter((id) => !(hosted.noteOrder || []).includes(id)),
  ];
  const canvas = {
    format: FORMAT,
    title: hosted.title || 'Design canvas',
    launch: { page: (hosted.launch && hosted.launch.page) || hosted.pages[0].id },
    pages: hosted.pages.map((page) => ({ id: page.id, name: page.name })),
    boards: Object.fromEntries(
      Object.entries(hosted.boards).map(([name, entry]) => [
        plainName(name),
        pick(entry, BOARD_FIELDS),
      ]),
    ),
    order: (hosted.order || Object.keys(hosted.boards)).map(plainName),
    notes: Object.fromEntries(noteOrder.map((id) => [id, pick(notes[id], NOTE_FIELDS)])),
  };
  fs.writeFileSync(destCanvas, `${JSON.stringify(canvas, null, 2)}\n`);
  return { ...report, dropped: [...report.dropped].sort(), fonts: [...report.fonts] };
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
  const leftovers = [];
  const network = [];
  const links = [];
  for (const [name, text] of texts) {
    if (/<x-dc[\s>]|<helmet[\s>]|<dc-|text\/x-dc|support\.js/.test(text)) leftovers.push(name);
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
  report("Leftovers of the hosted tool's runtime in a board", leftovers.sort());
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

module.exports = { moveCanvas, moveBoard, checkCanvas, FORMAT };
