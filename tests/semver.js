#!/usr/bin/env node
/** Tests for lib/semver.js: tables of version, range and expected result. */

const { parse, compare, satisfies, major } = require('../lib/semver');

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

function assertEq(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${label}\n      expected: ${JSON.stringify(expected)}\n      actual:   ${JSON.stringify(actual)}`,
    );
  }
}

function table(rows) {
  const problems = [];
  for (const [version, range, expected] of rows) {
    const actual = satisfies(version, range);
    if (actual !== expected)
      problems.push(
        `satisfies(${JSON.stringify(version)}, ${JSON.stringify(range)}) = ${actual}, expected ${expected}`,
      );
  }
  if (problems.length)
    throw new Error(`${problems.length} wrong\n      ${problems.join('\n      ')}`);
}

console.log('\nsemver');

check('parse accepts v prefix, prerelease and build metadata', () => {
  assertEq(parse('1.2.3'), { major: 1, minor: 2, patch: 3, prerelease: [] }, 'plain');
  assertEq(parse('v1.2.3'), { major: 1, minor: 2, patch: 3, prerelease: [] }, 'v prefix');
  assertEq(
    parse('1.2.3-beta.2'),
    { major: 1, minor: 2, patch: 3, prerelease: ['beta', 2] },
    'prerelease',
  );
  assertEq(
    parse('1.2.3+build.5'),
    { major: 1, minor: 2, patch: 3, prerelease: [] },
    'build ignored',
  );
  assertEq(
    parse('1.2.3-rc.1+sha.abc'),
    { major: 1, minor: 2, patch: 3, prerelease: ['rc', 1] },
    'both',
  );
  assertEq(parse(' 24.21.0\n'), { major: 24, minor: 21, patch: 0, prerelease: [] }, 'whitespace');
});

check('parse returns null for things that are not versions', () => {
  for (const bad of [
    '',
    '1',
    '1.2',
    '1.2.x',
    'latest',
    'workspace:*',
    '01.2.3',
    '1.2.3.4',
    'a.b.c',
    '^1.2.3',
    null,
    undefined,
    5,
  ]) {
    assertEq(parse(bad), null, `parse(${JSON.stringify(bad)})`);
  }
});

check('major', () => {
  assertEq(major('19.3.0'), 19, 'plain');
  assertEq(major('v8.0.0-beta'), 8, 'prefixed');
  assertEq(major('nope'), null, 'unparseable');
});

check('compare orders versions and prereleases', () => {
  const rows = [
    ['1.2.3', '1.2.3', 0],
    ['1.2.3', '1.2.4', -1],
    ['1.3.0', '1.2.9', 1],
    ['2.0.0', '1.99.99', 1],
    ['1.0.0-alpha', '1.0.0', -1],
    ['1.0.0', '1.0.0-rc.1', 1],
    ['1.0.0-alpha', '1.0.0-beta', -1],
    ['1.0.0-alpha.1', '1.0.0-alpha', 1],
    ['1.0.0-alpha.2', '1.0.0-alpha.10', -1],
    ['1.0.0-1', '1.0.0-alpha', -1],
    ['1.0.0+a', '1.0.0+b', 0],
    ['v2.0.0', '2.0.0', 0],
  ];
  for (const [a, b, expected] of rows) assertEq(compare(a, b), expected, `compare(${a}, ${b})`);
  assertEq(compare('x', '1.0.0'), null, 'unparseable');
  assertEq(compare(parse('1.0.0'), '1.0.1'), -1, 'accepts parsed objects');
});

check('exact versions and comparators', () => {
  table([
    ['1.2.3', '1.2.3', true],
    ['1.2.3', '=1.2.3', true],
    ['1.2.3', 'v1.2.3', true],
    ['1.2.4', '1.2.3', false],
    ['1.2.3', '>=1.2.3', true],
    ['1.2.2', '>=1.2.3', false],
    ['1.2.4', '>1.2.3', true],
    ['1.2.3', '>1.2.3', false],
    ['1.2.3', '<=1.2.3', true],
    ['1.2.4', '<=1.2.3', false],
    ['1.2.2', '<1.2.3', true],
    ['1.2.3', '<1.2.3', false],
    ['1.2.3', '>= 1.2.3', true],
    ['1.2.3', '>=1.0.0 <2.0.0', true],
    ['2.0.0', '>=1.0.0 <2.0.0', false],
    ['1.5.0', '>1.2.3 <=1.5.0', true],
    ['1.5.1', '>1.2.3 <=1.5.0', false],
  ]);
});

check('partial versions in comparators', () => {
  table([
    ['18.0.0', '>=18', true],
    ['17.9.9', '>=18', false],
    ['24.21.0', '>=18', true],
    ['24.21.0', '<25', true],
    ['25.0.0', '<25', false],
    ['24.99.0', '<=24', true],
    ['25.0.0', '<=24', false],
    ['2.0.0', '>1', true],
    ['1.9.9', '>1', false],
    ['1.3.0', '>1.2', true],
    ['1.2.9', '>1.2', false],
    ['1.2.9', '<=1.2', true],
    ['1.3.0', '<=1.2', false],
    ['0.9.9', '<1', true],
    ['1.0.0', '<1', false],
    ['1.2.0', '>=1.2', true],
    ['1.1.9', '>=1.2', false],
    ['22.5.0', '>=22 <25', true],
    ['25.0.1', '>=22 <25', false],
    ['20.19.0', '>=20.19.0', true],
    ['20.18.0', '>=20.19', false],
  ]);
});

check('caret ranges, including the 0.x rules', () => {
  table([
    ['1.2.3', '^1.2.3', true],
    ['1.9.0', '^1.2.3', true],
    ['2.0.0', '^1.2.3', false],
    ['1.2.2', '^1.2.3', false],
    ['0.2.9', '^0.2.3', true],
    ['0.3.0', '^0.2.3', false],
    ['0.2.2', '^0.2.3', false],
    ['0.0.3', '^0.0.3', true],
    ['0.0.4', '^0.0.3', false],
    ['0.0.2', '^0.0.3', false],
    ['1.9.9', '^1.2', true],
    ['2.0.0', '^1.2', false],
    ['1.2.0', '^1', true],
    ['1.9.0', '^1', true],
    ['2.0.0', '^1', false],
    ['0.0.9', '^0.0', true],
    ['0.1.0', '^0.0', false],
    ['0.9.0', '^0', true],
    ['1.0.0', '^0', false],
    ['1.5.0', '^1.x', true],
    ['0.5.0', '^0.x', true],
    ['1.0.0', '^0.x', false],
    ['1.2.3', '^ 1.2.3', true],
  ]);
});

check('tilde ranges', () => {
  table([
    ['1.2.3', '~1.2.3', true],
    ['1.2.9', '~1.2.3', true],
    ['1.3.0', '~1.2.3', false],
    ['1.2.2', '~1.2.3', false],
    ['1.2.9', '~1.2', true],
    ['1.3.0', '~1.2', false],
    ['1.9.0', '~1', true],
    ['2.0.0', '~1', false],
    ['0.2.5', '~0.2.1', true],
    ['0.3.0', '~0.2.1', false],
  ]);
});

check('x-ranges and wildcards', () => {
  table([
    ['1.2.3', '*', true],
    ['0.0.1', '', true],
    ['9.9.9', 'x', true],
    ['9.9.9', 'X', true],
    ['3.0.0', '  ', true],
    ['1.0.0', '1', true],
    ['1.9.9', '1', true],
    ['2.0.0', '1', false],
    ['1.4.0', '1.x', true],
    ['2.0.0', '1.x', false],
    ['1.2.9', '1.2.x', true],
    ['1.3.0', '1.2.x', false],
    ['1.2.9', '1.2.*', true],
    ['1.2.9', '1.2', true],
    ['1.3.0', '1.2', false],
    ['1.2.3', '>=*', true],
    ['5.0.0', '>=1.x', true],
    ['0.9.0', '>=1.x', false],
  ]);
});

check('hyphen ranges', () => {
  table([
    ['1.2.3', '1.2.3 - 2.3.4', true],
    ['2.3.4', '1.2.3 - 2.3.4', true],
    ['2.3.5', '1.2.3 - 2.3.4', false],
    ['1.2.2', '1.2.3 - 2.3.4', false],
    ['2.9.9', '1.2.3 - 2', true],
    ['3.0.0', '1.2.3 - 2', false],
    ['2.3.9', '1.2.3 - 2.3', true],
    ['2.4.0', '1.2.3 - 2.3', false],
    ['1.2.0', '1.2 - 2.0.0', true],
    ['1.1.9', '1.2 - 2.0.0', false],
  ]);
});

check('|| alternatives and AND', () => {
  table([
    ['18.20.0', '^18.18.0 || >=20.0.0', true],
    ['19.0.0', '^18.18.0 || >=20.0.0', false],
    ['22.0.0', '^18.18.0 || >=20.0.0', true],
    ['16.0.0', '^18.18.0 || ^20.9.0 || >=22', false],
    ['20.9.5', '^18.18.0||^20.9.0||>=22', true],
    ['1.0.0', '2 || 1', true],
    ['3.0.0', '2 || 1', false],
    ['1.5.0', '>=1 <2 || >=3', true],
    ['2.5.0', '>=1 <2 || >=3', false],
    ['24.21.0', '^20.19.0 || ^22.12.0 || >=24.0.0', true],
    ['23.1.0', '^20.19.0 || ^22.12.0 || >=24.0.0', false],
  ]);
});

check('prereleases satisfy only comparators on the same version with a prerelease', () => {
  table([
    ['1.2.3-beta.2', '^1.2.3-beta.1', true],
    ['1.2.3-beta.0', '^1.2.3-beta.1', false],
    ['1.2.4-beta.1', '^1.2.3-beta.1', false],
    ['1.2.3-beta.2', '^1.2.3', false],
    ['1.2.3-beta.2', '*', false],
    ['1.2.3-beta.2', '>=1.0.0', false],
    ['2.0.0-rc.1', '>=2.0.0-rc.0', true],
    ['2.0.0-rc.1', '>=2.0.0-rc.0 <3', true],
    ['2.1.0-rc.1', '>=2.0.0-rc.0 <3', false],
    ['1.2.3-beta.2', '1.2.3-beta.2', true],
    ['1.2.3-beta.2', '1.2.3', false],
    ['1.2.3', '^1.2.3-beta.1', true],
    ['1.2.3-beta.2', '^2 || ^1.2.3-beta.1', true],
  ]);
});

check('unreadable ranges mean "cannot tell" (null)', () => {
  const bad = [
    'latest',
    'next',
    'workspace:*',
    'workspace:^1.0.0',
    'npm:other@^1.0.0',
    'file:../x',
    'link:../x',
    'git+https://github.com/o/r.git',
    'github:o/r',
    'o/r',
    'https://example.com/x.tgz',
    'catalog:',
    '>=1.2.3 foo',
    '1.2.3 - ',
  ];
  for (const range of bad)
    assertEq(satisfies('1.2.3', range), null, `satisfies(1.2.3, ${JSON.stringify(range)})`);
  assertEq(satisfies('1.2.3', '^2 || latest'), null, 'unreadable alternative that does not match');
  assertEq(satisfies('1.2.3', '^1 || latest'), true, 'a matching alternative wins');
  assertEq(satisfies('not-a-version', '^1'), null, 'unparseable version');
  assertEq(satisfies('1.2.3', undefined), null, 'non-string range');
});

console.log(`\nsemver tests: ${passed} passed, ${failed} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f.name}\n      ${f.message}`);
  process.exit(1);
}
