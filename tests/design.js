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

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  for (const f of failures) console.log(`  ${f.name}: ${f.message}`);
  process.exit(1);
}
