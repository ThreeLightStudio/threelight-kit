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

check('viewer includes the session-only ?review= panel hooks', () => {
  assert(viewer.includes('id="review"'), 'review panel element missing');
  assert(viewer.includes('id="review-toggle"'), 'review toggle button missing');
  assert(viewer.includes("getAll('review')"), 'review query parser missing');
  assert(viewer.includes('focusSubRegion'), 'sub-region focus helper missing');
  assert(viewer.includes("className = 'spotlight'"), 'spotlight overlay missing');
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

// ---- kit design check ----

const os = require('os');
const { checkCanvas } = require('../lib/design');

function inTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-design-'));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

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
    fs.writeFileSync(path.join(dir, 'boards', 'Trial-C.html'), board());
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
      'A network address a board would load (1)',
      'A link to a board that does not exist (1)',
      '"old word" is still present (2)',
    ])
      assert(titles.includes(expected), `missing "${expected}" in: ${titles.join(' | ')}`);
    assert(checkCanvas(dir).findings.length === 8, 'nothing else is reported');
  });
});

check(
  "check: wording close to the product's is reported; sample content and drafts are not",
  () => {
    inTemp((dir) => {
      const design = path.join(dir, 'design');
      fs.mkdirSync(path.join(design, 'boards'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'src'));
      fs.writeFileSync(
        path.join(dir, 'src', 'messages.ts'),
        [
          'export const ko = {',
          "  'save': 'Save this note to the device',",
          "  'count': '{count} notes on this page',",
          "  'hint': 'Press [[Enter]] to save the note',",
          "  'empty': `Nothing has been written here yet`,",
          '}',
        ].join('\n'),
      );
      fs.writeFileSync(
        path.join(dir, 'src', 'messages.test.ts'),
        "const x = 'Save this note to a device'",
      );
      const board = (body) =>
        `<!doctype html><html><head><title>Save this note to the divice</title><style>.a{content:'Save this note to the devise'}</style></head><body>${body}</body></html>`;
      fs.writeFileSync(
        path.join(design, 'boards', 'A.html'),
        board(
          '<button>Save this note to the device</button><p>12 notes on this page</p><p>Press Enter to save the note</p>' +
            '<p>Nothing has been written here yet</p><p>A sample sentence somebody wrote about ferries.</p>' +
            '<input placeholder="Save this note on the device"><p>Nothing was written here yet</p>',
        ),
      );
      fs.writeFileSync(
        path.join(design, 'boards', 'Trial-B.html'),
        board('<p>Save the note to this device</p>'),
      );
      const canvas = {
        format: 1,
        title: 'Copy',
        launch: { page: 'screens' },
        copy: ['../src', '../gone'],
        pages: [
          { id: 'screens', name: 'Screens' },
          { id: 'trials', name: 'Trials' },
        ],
        boards: {
          'A.html': { page: 'screens', x: 0, y: 0, w: 100, h: 100, title: 'A' },
          'Trial-B.html': { page: 'trials', x: 0, y: 0, w: 100, h: 100, title: 'B' },
        },
        order: ['A.html', 'Trial-B.html'],
        notes: {},
      };
      fs.writeFileSync(path.join(design, 'canvas.json'), JSON.stringify(canvas));
      const { findings } = checkCanvas(design);
      const missing = findings.find((f) => f.title.startsWith('A `copy` path'));
      assert(
        missing && JSON.stringify(missing.rows) === '["../gone"]',
        'a copy path that is not there is reported',
      );
      const drift = findings.find((f) => f.title.startsWith('Wording on a confirmed board'));
      assert(drift, `no drift finding: ${findings.map((f) => f.title).join(' | ')}`);
      assert(drift.rows.length === 2, `rows: ${drift.rows.join(' || ')}`);
      assert(
        drift.rows.some(
          (r) => r.includes('"Save this note on the device"') && r.includes('A.html'),
        ),
        'the placeholder',
      );
      assert(
        drift.rows.some((r) => r.includes('"Nothing was written here yet"')),
        'the changed sentence',
      );
      assert(findings.length === 2, 'nothing else');

      delete canvas.copy;
      fs.writeFileSync(path.join(design, 'canvas.json'), JSON.stringify(canvas));
      assert(checkCanvas(design).findings.length === 0, 'without `copy` the wording is not read');
    });
  },
);

check("check: a viewer that is not the kit's is reported; a folder without one is not", () => {
  inTemp((dir) => {
    const canvas = { format: 1, title: 'V', pages: [], boards: {}, order: [], notes: {} };
    fs.writeFileSync(path.join(dir, 'canvas.json'), JSON.stringify(canvas));
    assert(checkCanvas(dir).findings.length === 0, 'no viewer, nothing reported');
    fs.writeFileSync(path.join(dir, 'index.html'), viewer);
    assert(checkCanvas(dir).findings.length === 0, 'the shipped viewer is clean');
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      viewer.replace(/(name="canvas-viewer" content=")[^"]*/, '$10.0.1'),
    );
    const older = checkCanvas(dir).findings;
    assert(older.length === 1 && older[0].title.startsWith('The viewer is not'), 'one finding');
    assert(
      older[0].rows[0].includes('is viewer 0.0.1') && older[0].rows[0].includes('kit init design'),
      older[0].rows[0],
    );
    fs.writeFileSync(path.join(dir, 'index.html'), `${viewer}\n`);
    assert(
      checkCanvas(dir).findings[0].rows[0].includes('edited or formatted'),
      'same version, other bytes',
    );
  });
});

check("check: the owner's wording is read only when `wording` names it", () => {
  inTemp((dir) => {
    const canvas = {
      format: 1,
      title: 'Wording',
      pages: [
        { id: 'screens', name: 'Screens' },
        { id: 'trials', name: 'Trials' },
        { id: 'legacy', name: 'Earlier' },
      ],
      boards: {},
      order: [],
      notes: {
        heading: { page: 'screens', x: 0, y: 0, w: 100, kind: 'title1', text: 'Home' },
        dated: { page: 'screens', x: 0, y: 0, w: 100, text: 'Picked by the owner (2026-12-01)' },
        undated: { page: 'screens', x: 0, y: 0, w: 100, text: 'A note with no date' },
        stale: { page: 'screens', x: 0, y: 0, w: 100, text: 'Tabs (2026-12-02 · open)\nmore' },
        olderPage: { page: 'legacy', x: 0, y: 0, w: 100, text: 'Menu (2026-01-01 · open)' },
        left: { page: 'trials', x: 0, y: 0, w: 100, text: 'settled · 2026-12-03 · Search' },
        kept: {
          page: 'trials',
          x: 0,
          y: 0,
          w: 100,
          text: 'past drafts · settled · 2026-12-04 · Nav',
        },
        sentence: { page: 'trials', x: 0, y: 0, w: 100, text: 'Not settled before 2026-12-05' },
      },
    };
    const write = () => fs.writeFileSync(path.join(dir, 'canvas.json'), JSON.stringify(canvas));
    write();
    assert(checkCanvas(dir).findings.length === 0, 'without `wording` nothing is read');

    canvas.wording = {
      dated: true,
      basis: 'basis:',
      confirmed: 'settled',
      past: 'past drafts',
      undecided: 'open)',
    };
    write();
    const found = Object.fromEntries(
      checkCanvas(dir).findings.map((f) => [f.title.split(':')[0].split(' (')[0], f.rows]),
    );
    const ids = (title) => (found[title] || []).map((row) => row.split(' ')[0]);
    assertEq(ids('A note without a date'), ['undated'], 'undated notes, headings left out');
    assert(found['No basis note'], `basis: ${Object.keys(found).join(' | ')}`);
    assertEq(
      ids('A group marked "settled" still on the draft page'),
      ['left'],
      'left on the draft page',
    );
    assertEq(
      ids('A group marked "open)" on a confirmed page'),
      ['stale'],
      'undecided on a confirmed page',
    );
    assertEq(Object.keys(found).length, 4, 'nothing else');

    canvas.notes.base = {
      page: 'screens',
      x: 0,
      y: 0,
      w: 100,
      text: 'basis: main abc1234 (2026-12-06)',
    };
    canvas.wording = { dated: 'yes', basis: 'basis:', extra: 1 };
    write();
    const rows = checkCanvas(dir).findings.flatMap((f) => [f.title, ...f.rows]);
    assert(
      rows.some((r) => r.startsWith('dated: "yes"')),
      rows.join(' | '),
    );
    assert(
      rows.some((r) => r.startsWith('extra: not a known key')),
      'unknown key',
    );
    assert(!rows.some((r) => r.startsWith('No basis note')), 'the basis note is found');
    assertEq(rows.length, 3, 'a key that cannot be used turns its part off');
  });
});

check('viewer carries a version', () => {
  assert(/<meta name="canvas-viewer" content="\d+\.\d+\.\d+"/.test(viewer), 'canvas-viewer meta');
});

check('kit design canvas tokens.css matches the shipped viewer :root block', () => {
  const tokensPath = path.resolve(__dirname, '..', 'design', 'shared', 'tokens.css');
  const tokens = fs.readFileSync(tokensPath, 'utf8');
  const readRoot = (css) => {
    const match = /:root\s*\{([\s\S]*?)\}/.exec(css);
    assert(match, 'missing :root block');
    return match[1]
      .split(';')
      .map((line) => line.replace(/\/\*[\s\S]*?\*\//g, '').trim())
      .filter(Boolean)
      .map((line) => line.replace(/\s+/g, ' '));
  };
  assertEq(readRoot(tokens), readRoot(viewer), 'design/shared/tokens.css vs viewer :root');
});

check('check: refuses a format it does not know', () => {
  inTemp((dir) => {
    fs.writeFileSync(path.join(dir, 'canvas.json'), JSON.stringify({ format: 2, title: 'Later' }));
    const { findings } = checkCanvas(dir);
    assert(findings.length === 1 && findings[0].title === 'Unknown format', 'one finding');
    assert(findings[0].rows[0].includes('newer kit'), 'a newer format points at the kit');
  });
});

check('check: custom draft page and prefix override the defaults', () => {
  inTemp((dir) => {
    fs.mkdirSync(path.join(dir, 'boards'));
    const html = '<!doctype html><html><body><p>ok</p></body></html>';
    fs.writeFileSync(path.join(dir, 'boards', 'Draft-Home.html'), html);
    fs.writeFileSync(path.join(dir, 'boards', 'Home.html'), html);
    const canvas = {
      format: 1,
      title: 'Custom draft',
      draft: { page: 'wip', prefix: 'Draft-' },
      pages: [
        { id: 'screens', name: 'Screens' },
        { id: 'wip', name: 'WIP' },
      ],
      boards: {
        'Home.html': { page: 'screens', x: 0, y: 0, w: 100, h: 100, title: 'Home' },
        'Draft-Home.html': { page: 'wip', x: 0, y: 0, w: 100, h: 100, title: 'Draft' },
      },
      order: ['Home.html', 'Draft-Home.html'],
      notes: {},
    };
    fs.writeFileSync(path.join(dir, 'canvas.json'), JSON.stringify(canvas));
    assertEq(checkCanvas(dir).findings.length, 0, 'valid custom draft is clean');

    canvas.boards['Draft-Home.html'].page = 'screens';
    canvas.boards['Draft-Home.html'].x = 200;
    fs.writeFileSync(path.join(dir, 'canvas.json'), JSON.stringify(canvas));
    const misplaced = checkCanvas(dir).findings;
    assert(
      misplaced.some((f) => f.title === 'A board named Draft- outside the draft page'),
      'misplaced custom draft reported',
    );

    canvas.draft = { page: '', extra: true };
    fs.writeFileSync(path.join(dir, 'canvas.json'), JSON.stringify(canvas));
    const invalid = checkCanvas(dir).findings;
    assert(
      invalid.some((f) => f.title === 'A `draft` setting that cannot be used'),
      'invalid draft config reported',
    );
  });
});

check('check: shared-part markers report unclosed, missing source, and drifted copies', () => {
  inTemp((dir) => {
    fs.mkdirSync(path.join(dir, 'boards'));
    const wrap = (body) => `<!doctype html><html><body>${body}</body></html>`;
    fs.writeFileSync(
      path.join(dir, 'boards', 'Part-Header.html'),
      wrap('<!-- part:Part-Header variant="app" --><header>New</header><!-- /part:Part-Header -->'),
    );
    fs.writeFileSync(
      path.join(dir, 'boards', 'Good.html'),
      wrap(
        '<!-- part:Part-Header variant="app" -->\n  <header>New</header>\n<!-- /part:Part-Header -->' +
          '<!-- part:Part-Header variant="other" --><header>Other</header><!-- /part:Part-Header -->',
      ),
    );
    fs.writeFileSync(
      path.join(dir, 'boards', 'Bad.html'),
      wrap(
        '<!-- part:Part-Header variant="app" --><header>Old</header><!-- /part:Part-Header -->' +
          '<!-- part:Part-Ghost --><p>x</p><!-- /part:Part-Ghost -->' +
          '<!-- part:Part-Header variant="open" --><header>Unclosed</header>',
      ),
    );
    const canvas = {
      format: 1,
      title: 'Parts',
      pages: [
        { id: 'components', name: 'Components' },
        { id: 'screens', name: 'Screens' },
      ],
      boards: {
        'Part-Header.html': { page: 'components', x: 0, y: 0, w: 100, h: 100, title: 'Header' },
        'Good.html': { page: 'screens', x: 0, y: 0, w: 100, h: 100, title: 'Good' },
        'Bad.html': { page: 'screens', x: 200, y: 0, w: 100, h: 100, title: 'Bad' },
      },
      order: ['Part-Header.html', 'Good.html', 'Bad.html'],
      notes: {},
    };
    fs.writeFileSync(path.join(dir, 'canvas.json'), JSON.stringify(canvas));
    const findings = checkCanvas(dir).findings;
    const byTitle = Object.fromEntries(findings.map((f) => [f.title, f.rows]));
    assertEq(
      byTitle['A shared-part marker that is not closed'],
      ['Bad.html: <!-- part:Part-Header -->'],
      'unclosed marker',
    );
    assertEq(
      byTitle['A shared-part marker whose source board does not exist'],
      ['Bad.html → Part-Ghost.html'],
      'missing source board',
    );
    assertEq(
      byTitle['A copied shared part that differs from its source board'],
      ['Bad.html: Part-Header (variant="app")'],
      'drifted copy',
    );
    assertEq(findings.length, 3, 'matching and distinct-variant copies are clean');
  });
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  for (const f of failures) console.log(`  ${f.name}: ${f.message}`);
  process.exit(1);
}
