#!/usr/bin/env node
/** Tests for the design module: the viewer file, the empty canvas and the example canvas. */

const fs = require('fs');
const path = require('path');

const MODULE = path.resolve(__dirname, '..', 'modules', 'design');
const VIEWER = path.join(MODULE, 'files', 'design', 'index.html');
const EMPTY = path.join(MODULE, 'files', 'design', 'canvas.json');
const EXAMPLE = path.join(MODULE, 'example');
// The example keeps one board entry without a file, to show the missing-file state.
const MISSING_ON_PURPOSE = 'Archive.html';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    failures.push({ name, message: e.message });
    console.log(`  ✗ ${name}\n      ${e.message.split('\n')[0]}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function assertEq(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${label}\n      expected: ${JSON.stringify(expected)}\n      actual:   ${JSON.stringify(actual)}`,
    );
  }
}

const viewer = fs.readFileSync(VIEWER, 'utf8');
const empty = JSON.parse(fs.readFileSync(EMPTY, 'utf8'));
const example = JSON.parse(fs.readFileSync(path.join(EXAMPLE, 'canvas.json'), 'utf8'));

console.log('design module');

check('viewer has the version marker', () => {
  assert(
    /<meta name="canvas-viewer" content="\d+\.\d+\.\d+"\s*\/?>/.test(viewer),
    'marker missing',
  );
});

check('viewer contains no network address', () => {
  assert(!/https?:\/\//i.test(viewer), 'viewer mentions an http(s) address');
});

check('viewer loads nothing external', () => {
  assert(!/<script[^>]*\ssrc=/i.test(viewer), 'external script');
  assert(!/<link\b/i.test(viewer), 'link element');
  const css = (viewer.match(/<style>[\s\S]*?<\/style>/) || [''])[0];
  assert(!/@import|url\(/i.test(css), 'css import or url()');
});

check('empty canvas has format 1 and the four pages', () => {
  assertEq(empty.format, 1, 'format');
  assertEq(
    empty.pages.map((p) => p.id),
    ['elements', 'components', 'screens', 'trials'],
    'page ids',
  );
  assertEq(
    empty.pages.map((p) => p.name),
    ['Elements', 'Components', 'Screens', 'Trials'],
    'page names',
  );
  assertEq(empty.launch, { page: 'screens' }, 'launch');
  assertEq([empty.boards, empty.order, empty.notes], [{}, [], {}], 'empty collections');
});

const keys = Object.keys(example.boards);
const files = fs.readdirSync(path.join(EXAMPLE, 'boards'));
const pageIds = example.pages.map((p) => p.id);

check('example: every board key has a file except the intentional one', () => {
  const missing = keys.filter((k) => !files.includes(k));
  assertEq(missing, [MISSING_ON_PURPOSE], 'keys without a file');
});

check('example: every file under boards/ has a key', () => {
  assertEq(
    files.filter((f) => !keys.includes(f)),
    [],
    'files without a key',
  );
});

check('example: order matches the keys', () => {
  assertEq([...example.order].sort(), [...keys].sort(), 'order');
});

check('example: boards and notes sit on listed pages', () => {
  for (const [k, b] of Object.entries(example.boards))
    assert(pageIds.includes(b.page), `board ${k}`);
  for (const [k, n] of Object.entries(example.notes)) assert(pageIds.includes(n.page), `note ${k}`);
});

check('example: no two frames on one page overlap', () => {
  for (const page of pageIds) {
    const list = keys.filter((k) => example.boards[k].page === page);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = example.boards[list[i]];
        const b = example.boards[list[j]];
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        assert(apart, `${list[i]} overlaps ${list[j]}`);
      }
    }
  }
});

// ---- kit design move / check ----

const os = require('os');
const { moveCanvas, checkCanvas } = require('../lib/design');

function hostedBoard(body, { head = '<style>body{margin:0}</style>', logic = '' } = {}) {
  return (
    '<!doctype html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n<title>A board</title>\n' +
    '<script src="./support.js"></script>\n</head>\n<body>\n<x-dc>\n<helmet>\n' +
    head +
    '\n</helmet>\n' +
    body +
    '\n</x-dc>\n<script type="text/x-dc" data-dc-script>\nclass Component extends DCLogic {\nrenderVals() {\nreturn {};\n}\n' +
    logic +
    '}\n</script>\n</body>\n</html>'
  );
}

function hostedCanvas(dir) {
  const font = Buffer.from('not a real font').toString('base64');
  fs.writeFileSync(
    path.join(dir, 'canvas.json'),
    JSON.stringify({
      v: 3,
      title: 'Moved',
      launch: { page: 'screens', view: 'canvas' },
      pages: [
        { id: 'screens', name: 'Screens' },
        { id: 'trials', name: 'Trials' },
      ],
      boards: {
        'Home.dc.html': { x: 0, y: 0, w: 400, h: 300, page: 'screens', title: 'Home' },
        'Trial-Home.dc.html': { x: 0, y: 0, w: 400, h: 300, page: 'trials', title: 'Draft' },
      },
      order: ['Home.dc.html', 'Trial-Home.dc.html'],
      notes: {
        b: { page: 'screens', x: 0, y: -200, w: 300, text: 'Old', maxW: 900 },
        a: { page: 'trials', x: 0, y: -200, w: 300, text: 'Draft', fill: 'orange' },
      },
      noteOrder: ['a', 'b'],
      attachments: {},
    }),
  );
  fs.writeFileSync(
    path.join(dir, 'Home.dc.html'),
    hostedBoard('<div style="width:400px;height:300px">Home</div>', {
      head: `<style>@font-face{font-family:'My Face';src:url(data:font/woff2;base64,${font})}body{margin:0}</style>`,
    }),
  );
  fs.writeFileSync(
    path.join(dir, 'Trial-Home.dc.html'),
    hostedBoard('<div>Draft</div>', { logic: 'extra() {}\n' }),
  );
}

function inTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-design-'));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

check(
  'move: boards become plain documents, fonts become files, the structure file becomes format 1',
  () => {
    inTemp((dir) => {
      const source = path.join(dir, 'download');
      const dest = path.join(dir, 'design');
      fs.mkdirSync(source);
      hostedCanvas(source);
      const report = moveCanvas(source, dest);
      assert(report.boards.length === 2, 'two boards moved');
      const home = fs.readFileSync(path.join(dest, 'boards', 'Home.html'), 'utf8');
      for (const left of ['<x-dc', '<helmet', 'support.js', 'text/x-dc', 'data:font'])
        assert(!home.includes(left), `Home.html still has ${left}`);
      assert(home.includes('<div style="width:400px;height:300px">Home</div>'), 'the body is kept');
      assert(
        /<head>[\s\S]*body\{margin:0\}[\s\S]*<\/head>/.test(home),
        'head content moved into the head',
      );
      const fontRef = /url\(\.\.\/assets\/fonts\/(My-Face-[0-9a-f]{8}\.woff2)\)/.exec(home);
      assert(fontRef, 'the font is referenced by path');
      assert(
        fs.readFileSync(path.join(dest, 'assets', 'fonts', fontRef[1]), 'utf8') ===
          'not a real font',
        'the font file holds the bytes',
      );
      const canvas = JSON.parse(fs.readFileSync(path.join(dest, 'canvas.json'), 'utf8'));
      assert(
        canvas.format === 1 && !('v' in canvas) && !('attachments' in canvas),
        'format 1 without the dropped fields',
      );
      assert(
        JSON.stringify(canvas.order) === '["Home.html","Trial-Home.html"]',
        'order uses the new names',
      );
      assert(
        JSON.stringify(Object.keys(canvas.notes)) === '["a","b"]',
        'notes follow the note order',
      );
      assert(
        !('maxW' in canvas.notes.b) && report.dropped.includes('maxW'),
        'an unknown note field is dropped and reported',
      );
      assert(JSON.stringify(canvas.launch) === '{"page":"screens"}', 'launch keeps the page only');
      assert(
        report.odd.length === 1 && report.odd[0].board === 'Trial-Home.html',
        'a board with logic of its own is reported for a look by hand',
      );
      assert(checkCanvas(dest).findings.length === 0, 'the moved canvas passes the check');
    });
  },
);

check('move: refuses a canvas that already has boards, and a folder that is not a download', () => {
  inTemp((dir) => {
    const source = path.join(dir, 'download');
    const dest = path.join(dir, 'design');
    fs.mkdirSync(source);
    hostedCanvas(source);
    moveCanvas(source, dest);
    let message = '';
    try {
      moveCanvas(source, dest);
    } catch (error) {
      message = error.message;
    }
    assert(message.includes('already has boards'), `second move: ${message}`);
    message = '';
    try {
      moveCanvas(EXAMPLE, path.join(dir, 'other'));
    } catch (error) {
      message = error.message;
    }
    assert(
      message.includes('already in the repository format'),
      `moving a moved canvas: ${message}`,
    );
  });
});

check('move: into the empty canvas that init copies', () => {
  inTemp((dir) => {
    const source = path.join(dir, 'download');
    const dest = path.join(dir, 'design');
    fs.mkdirSync(source);
    fs.mkdirSync(dest);
    hostedCanvas(source);
    fs.copyFileSync(EMPTY, path.join(dest, 'canvas.json'));
    assert(moveCanvas(source, dest).boards.length === 2, 'moved over the empty canvas');
  });
});

check('check: the example is clean but for the board left out on purpose', () => {
  const { findings } = checkCanvas(EXAMPLE);
  assert(findings.length === 1, `findings: ${findings.map((f) => f.title).join('; ')}`);
  assert(
    JSON.stringify(findings[0].rows) === JSON.stringify([MISSING_ON_PURPOSE]),
    'only the missing board',
  );
});

check('check: reports what breaks the format', () => {
  inTemp((dir) => {
    fs.mkdirSync(path.join(dir, 'boards'));
    const board = (extra = '') =>
      `<!doctype html><html><head><title>t</title></head><body>${extra}</body></html>`;
    fs.writeFileSync(
      path.join(dir, 'boards', 'A.html'),
      board('<a href="Gone.html">x</a><a href="https://example.com">out</a>'),
    );
    fs.writeFileSync(
      path.join(dir, 'boards', 'B.html'),
      board('<img src="https://example.com/a.png">'),
    );
    fs.writeFileSync(path.join(dir, 'boards', 'Trial-C.html'), board('<x-dc></x-dc>'));
    fs.writeFileSync(path.join(dir, 'boards', 'Stray.html'), board());
    fs.writeFileSync(
      path.join(dir, 'canvas.json'),
      JSON.stringify({
        format: 1,
        title: 'Broken',
        launch: { page: 'screens' },
        pages: [
          { id: 'screens', name: 'Screens' },
          { id: 'trials', name: 'Trials' },
        ],
        boards: {
          'A.html': { page: 'screens', x: 0, y: 0, w: 100, h: 100, title: 'old word' },
          'B.html': { page: 'screens', x: 50, y: 50, w: 100, h: 100, title: 'B' },
          'Trial-C.html': { page: 'screens', x: 500, y: 0, w: 100, h: 100, title: 'C' },
          'D.html': { page: 'nowhere', x: 0, y: 0, w: 100, h: 100, title: 'D' },
        },
        order: ['A.html', 'B.html', 'Trial-C.html'],
        notes: { n: { page: 'screens', x: 0, y: 0, w: 100, text: 'an old word here' } },
      }),
    );
    const titles = checkCanvas(dir, { find: ['old word'] }).findings.map(
      (f) => `${f.title} (${f.rows.length})`,
    );
    for (const expected of [
      'A board without a file in boards/ (1)',
      'A file in boards/ that the structure file does not name (1)',
      '`order` and `boards` differ (1)',
      'A page that does not exist (1)',
      'Overlapping frames on one page (1)',
      'A board named Trial- outside the draft page (1)',
      "Leftovers of the hosted tool's runtime in a board (1)",
      'A network address a board would load (1)',
      'A link to a board that does not exist (1)',
      '"old word" is still present (2)',
    ])
      assert(titles.includes(expected), `missing "${expected}" in: ${titles.join(' | ')}`);
    assert(checkCanvas(dir).findings.length === 9, 'nothing else is reported');
  });
});

check('check: refuses a format it does not know', () => {
  inTemp((dir) => {
    fs.writeFileSync(path.join(dir, 'canvas.json'), JSON.stringify({ format: 2, title: 'Later' }));
    const { findings } = checkCanvas(dir);
    assert(findings.length === 1 && findings[0].title === 'Unknown format', 'one finding');
  });
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  for (const f of failures) console.log(`  ${f.name}: ${f.message}`);
  process.exit(1);
}
