#!/usr/bin/env node
/**
 * Tests for `kit check --remove`, the source files nothing imports, and lib/imports.js: builds throwaway
 * repositories with real git in temp directories and asserts on the report. No network, no dependency on the
 * user's global git configuration.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const KIT = path.resolve(__dirname, '..', 'kit');

let passed = 0;
let failed = 0;
const failures = [];
const tempDirs = [];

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

function assertIncludes(haystack, needle, label) {
  if (!haystack.includes(needle)) {
    throw new Error(
      `${label}\n      expected to include: ${JSON.stringify(needle)}\n      actual: ${haystack.slice(0, 1500)}`,
    );
  }
}

function assertNotIncludes(haystack, needle, label) {
  if (haystack.includes(needle)) {
    throw new Error(
      `${label}\n      expected NOT to include: ${JSON.stringify(needle)}\n      actual: ${haystack.slice(0, 1500)}`,
    );
  }
}

function assertEq(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(
      `${label}\n      expected: ${JSON.stringify(expected)}\n      actual:   ${JSON.stringify(actual)}`,
    );
  }
}

// --- helpers ----------------------------------------------------------------

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

function git(cwd, ...args) {
  return execFileSync(
    'git',
    ['-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args],
    { cwd, env: GIT_ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

function runKit(args, { cwd } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [KIT, ...args], {
      cwd,
      env: GIT_ENV,
      encoding: 'utf8',
    });
    return { status: 0, stdout, stderr: '' };
  } catch (e) {
    return {
      status: e.status === undefined ? -1 : e.status,
      stdout: String(e.stdout || ''),
      stderr: String(e.stderr || ''),
    };
  }
}

function tempDir(label) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `kit-check-${label}-`)));
  tempDirs.push(dir);
  return dir;
}

function write(dir, file, content = 'x\n') {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

function touch(dir, file, isoLocal) {
  const t = new Date(isoLocal);
  fs.utimesSync(path.join(dir, file), t, t);
}

/** Creates a repository with one commit containing the given files. */
function makeRepo(dir, files = { 'README.md': 'hello\n' }, message = 'feat: initial') {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
  return dir;
}

function commit(dir, message, file = `f-${Math.random().toString(36).slice(2)}.txt`) {
  write(dir, file);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
}

function report(dir, extra = []) {
  const r = runKit(['check', dir, ...extra]);
  assertEq(r.status, 0, `exit status\n      stderr: ${r.stderr}`);
  return r.stdout;
}

function reportJson(dir, extra = []) {
  return JSON.parse(report(dir, ['--json', ...extra]));
}

const imports = require('../lib/imports');

function removalsOf(dir, targets, extra = []) {
  const args = ['--only', 'cleanup'];
  for (const t of targets) args.push('--remove', t);
  return reportJson(dir, [...args, ...extra]).repositories[0].cleanup.removals;
}

function removalOf(dir, target, extra = []) {
  const found = removalsOf(dir, [target], extra).find((r) => r.target === target);
  assert(found, `no removal for ${target}`);
  return found;
}

function unimportedOf(dir) {
  return reportJson(dir, ['--only', 'cleanup']).repositories[0].cleanup;
}

function fake(files) {
  return { sourceFiles: Object.keys(files), readText: (f) => (f in files ? files[f] : null) };
}

console.log('\nA. Specifiers and resolution (lib/imports.js)');

check('specifiers: every import form, and commented-out imports are ignored', () => {
  const text = [
    "import a from './a';",
    'import { b,',
    '  c } from "../b";',
    "import type { T } from '@scope/types';",
    "import './side-effect.css';",
    "export * from './re-export';",
    'export { x } from `./tick`;',
    "const r = require('cjs-pkg/sub');",
    "const d = await import('./dynamic');",
    'const t = import(`./tpl/${name}`);',
    "// import nope from './line-comment';",
    "/* import nope2 from './block-comment'; */",
    "const url = 'http://example.com/x'; import last from './last';",
    "const s = 'a/*b'; import after from './after';",
  ].join('\n');
  const found = imports.specifiers(text).sort();
  assertEq(
    found.join(','),
    [
      './a',
      '../b',
      '@scope/types',
      './side-effect.css',
      './re-export',
      './tick',
      'cjs-pkg/sub',
      './dynamic',
      './last',
      './after',
    ]
      .sort()
      .join(','),
    'specifiers',
  );
});

check('packageOf: scoped and plain names, nothing for relative or aliased paths', () => {
  assertEq(imports.packageOf('react'), 'react', 'plain');
  assertEq(imports.packageOf('lodash/fp'), 'lodash', 'subpath');
  assertEq(imports.packageOf('@scope/name/deep/file'), '@scope/name', 'scoped');
  assertEq(imports.packageOf('./x'), null, 'relative');
  assertEq(imports.packageOf('@/x'), null, 'alias');
  assertEq(imports.packageOf('node:fs'), null, 'builtin prefix');
});

check('resolve: extension probing, directory index, .js to .ts, assets', () => {
  const r = imports.createResolver(
    fake({
      'src/a.ts': '',
      'src/b.tsx': '',
      'src/dir/index.ts': '',
      'src/c.ts': '',
      'src/data.json': '',
      'src/style.css': '',
      'index.ts': '',
      'src/e.js': '',
      'src/e.ts': '',
      'node_modules/p/index.js': '',
    }),
  );
  assertEq(r.resolve('src/x.ts', './a'), 'src/a.ts', 'ts extension');
  assertEq(r.resolve('src/x.ts', './b'), 'src/b.tsx', 'tsx extension');
  assertEq(r.resolve('src/x.ts', './dir'), 'src/dir/index.ts', 'directory index');
  assertEq(r.resolve('src/x.ts', './dir/'), 'src/dir/index.ts', 'directory index with slash');
  assertEq(r.resolve('src/x.ts', './c.js'), 'src/c.ts', 'NodeNext .js to .ts');
  assertEq(r.resolve('src/x.ts', './e.js'), 'src/e.js', 'exact file wins');
  assertEq(r.resolve('src/x.ts', './data'), 'src/data.json', 'json');
  assertEq(r.resolve('src/x.ts', './style'), 'src/style.css', 'css');
  assertEq(r.resolve('src/x.ts', './style.css?inline'), 'src/style.css', 'query is dropped');
  assertEq(r.resolve('src/deep/x.ts', '../a'), 'src/a.ts', 'parent directory');
  assertEq(r.resolve('src/x.ts', '..'), 'index.ts', 'parent directory index');
  assertEq(r.resolve('src/x.ts', './missing'), null, 'missing');
  assertEq(r.resolve('src/x.ts', '../../outside'), null, 'outside the repository');
  assertEq(r.resolve('src/x.ts', 'p'), null, 'a bare package is not a file');
});

check(
  'resolve: tsconfig paths (with comments and trailing commas), exact keys and the nearest tsconfig',
  () => {
    const tsconfig =
      '// root\n{\n  /* options */\n  "compilerOptions": {\n    "baseUrl": ".",\n    "paths": {\n      "@/*": ["./src/*"],\n      "~lib": ["lib/index.ts"], // exact\n    },\n  },\n}\n';
    const r = imports.createResolver(
      fake({
        'tsconfig.json': tsconfig,
        'src/util/a.ts': '',
        'lib/index.ts': '',
        'src/main.ts': '',
        'packages/web/package.json': '{"name":"web"}',
        'packages/web/tsconfig.json': '{"compilerOptions":{"paths":{"@/*":["./app/*"]}}}',
        'packages/web/app/y.ts': '',
        'packages/web/app/x.ts': '',
      }),
    );
    assertEq(r.resolve('src/main.ts', '@/util/a'), 'src/util/a.ts', 'star mapping');
    assertEq(r.resolve('src/main.ts', '~lib'), 'lib/index.ts', 'exact key');
    assertEq(r.resolve('src/main.ts', 'src/util/a'), 'src/util/a.ts', 'baseUrl');
    assertEq(
      r.resolve('packages/web/app/x.ts', '@/y'),
      'packages/web/app/y.ts',
      'nearest tsconfig wins',
    );
    assertEq(r.resolve('src/main.ts', '@/nothing'), null, 'mapped but missing');
    assertEq(
      imports.parseJsonc('{ "a": "// not a comment", /* c */ "b": [1, 2,], }').a,
      '// not a comment',
      'strings keep slashes',
    );
    assertEq(imports.parseJsonc('{ nope'), null, 'parse failure');
  },
);

check('resolve: workspace packages by name, entry fallbacks, subpaths', () => {
  const r = imports.createResolver(
    fake({
      'package.json': '{"name":"root"}',
      'packages/core/package.json': '{"name":"@org/core","main":"dist/index.js"}',
      'packages/core/src/index.ts': '',
      'packages/core/src/utils/a.ts': '',
      'packages/core/lib/b.ts': '',
      'packages/ui/package.json':
        '{"name":"ui","exports":{".":{"types":"./x.d.ts","import":"./src/main.ts"}}}',
      'packages/ui/src/main.ts': '',
      'packages/str/package.json': '{"name":"str","exports":"./entry.js"}',
      'packages/str/entry.ts': '',
      'packages/plain/package.json': '{"name":"plain"}',
      'packages/plain/index.ts': '',
      'app/x.ts': '',
    }),
  );
  assertEq(
    r.resolve('app/x.ts', '@org/core'),
    'packages/core/src/index.ts',
    'build folder falls back to src/index',
  );
  assertEq(
    r.resolve('app/x.ts', '@org/core/utils/a'),
    'packages/core/src/utils/a.ts',
    'subpath under src',
  );
  assertEq(
    r.resolve('app/x.ts', '@org/core/lib/b'),
    'packages/core/lib/b.ts',
    'subpath in the package directory',
  );
  assertEq(r.resolve('app/x.ts', 'ui'), 'packages/ui/src/main.ts', 'exports with conditions');
  assertEq(r.resolve('app/x.ts', 'str'), 'packages/str/entry.ts', 'exports string, .js to .ts');
  assertEq(r.resolve('app/x.ts', 'plain'), 'packages/plain/index.ts', 'index fallback');
  assertEq(r.resolve('app/x.ts', 'react'), null, 'bare package');
});

check('buildGraph: importers, package users, unresolved count, cached on ctx', () => {
  const ctx = fake({
    'src/a.ts':
      "import b from './b';\nimport r from 'react';\nimport f from 'lodash/fp';\nimport z from './gone';\nimport q from '@/x';\n",
    'src/b.ts': "import 'react';\n",
    'pkg/package.json': '{"name":"@w/pkg"}',
    'pkg/src/index.ts': 'export {}',
    'src/c.ts': "import p from '@w/pkg';\n",
  });
  const g = imports.buildGraph(ctx);
  assertEq([...g.importers.get('src/b.ts')].join(','), 'src/a.ts', 'importers');
  assertEq([...g.importers.get('pkg/src/index.ts')].join(','), 'src/c.ts', 'workspace importer');
  assertEq([...g.packageUsers.get('react')].sort().join(','), 'src/a.ts,src/b.ts', 'package users');
  assertEq([...g.packageUsers.get('lodash')].join(','), 'src/a.ts', 'package from subpath');
  assertEq(g.unresolved, 2, 'missing relative and unmatched alias');
  assert(imports.buildGraph(ctx) === g, 'cached');
});

console.log('\nB. --remove: files and directories');

const FILE_REPO = {
  'package.json': JSON.stringify(
    { name: 'app', main: 'src/main.js', scripts: { start: 'node scripts/run.js' } },
    null,
    2,
  ),
  'tsconfig.json':
    '{\n  // paths\n  "compilerOptions": { "paths": { "@/*": ["./src/*"], }, },\n}\n',
  'src/main.js': "require('./old/helper');\n",
  'src/old/helper.ts': 'export const h = 1;\n',
  'src/old/other.ts': "import { h } from './helper';\nexport const o = h;\n",
  'src/a.ts': "import { h } from './old/helper';\nexport const a = h;\n",
  'src/b.ts': "import { h } from '@/old/helper';\nexport const b = h;\n",
  'tests/helper.test.ts': "import { h } from '../src/old/helper';\n",
  'README.md': 'Intro\n\nSee src/old/helper.ts for details and src/entry-page.ts too.\n',
  'docs/notes.md': 'Talks about lonely-widget.ts and utils.ts and ab.ts and helper.ts.\n',
  'index.html': '<script type="module" src="/src/entry-page.ts"></script>\n',
  '.github/workflows/ci.yml': 'steps:\n  - run: node scripts/run.js\n',
  'src/entry-page.ts': 'export {};\n',
  'src/lonely-widget.ts': 'export {};\n',
  'src/utils.ts': 'export {};\n',
  'src/ab.ts': 'export {};\n',
  'src/dead/thing.ts': 'export {};\n',
  'scripts/run.js': 'console.log(1);\n',
  'src/mods/auto.ts': 'export {};\n',
  'src/loader.ts': "const m = import.meta.glob('./mods/*.ts');\nexport { m };\n",
  'src/pages/about.tsx': 'export {};\n',
  'types/global.d.ts': 'export {};\n',
  'vite.config.ts': 'export default {};\n',
  '.oxlintrc.json': '{}\n',
  'tests/legacy.test.ts': 'export {};\n',
};

check(
  'file target: importers (relative, alias, test), path references, last commit, verdict',
  () => {
    const dir = makeRepo(path.join(tempDir('rm-file'), 'repo'), FILE_REPO);
    const r = removalOf(dir, 'src/old/helper.ts');
    assertEq(r.kind, 'file', 'kind');
    assertEq(r.files, 1, 'files');
    assertEq(r.verdict, 'referenced', 'verdict');
    assert(/^\d{4}-\d{2}-\d{2}$/.test(r.lastCommit), `last commit ${r.lastCommit}`);
    const by = Object.fromEntries(r.importedBy.map((i) => [i.file, i]));
    assertEq(
      Object.keys(by).sort().join(','),
      'src/a.ts,src/b.ts,src/main.js,src/old/other.ts,tests/helper.test.ts',
      'importers',
    );
    assertEq(by['tests/helper.test.ts'].test, true, 'test flag');
    assertEq(by['src/a.ts'].test, false, 'not a test');
    assertEq(by['src/b.ts'].imports, 'src/old/helper.ts', 'imports field');
    const readme = r.referencedBy.find((x) => x.file === 'README.md');
    assertEq(`${readme.kind}:${readme.line}`, 'path:3', 'README path reference with line');
    assert(!r.referencedBy.some((x) => x.file === 'src/a.ts'), 'an importer line is not repeated');
    const md = report(dir, ['--only', 'cleanup', '--remove', 'src/old/helper.ts']);
    assertIncludes(md, '**Remove `src/old/helper.ts`?** referenced', 'heading line');
    assertIncludes(
      md,
      '- Imported by 5 files (1 test): `src/a.ts`, `src/b.ts`, `src/main.js`, `src/old/other.ts`, `tests/helper.test.ts`',
      'importers line',
    );
    assertIncludes(md, '- Named in: `README.md:3`', 'named in');
    assertIncludes(md, '- Last commit: ', 'last commit line');
  },
);

check('file target: references from package.json main, HTML, workflows and scripts', () => {
  const dir = makeRepo(path.join(tempDir('rm-ref'), 'repo'), FILE_REPO);
  const main = removalOf(dir, 'src/main.js');
  assertEq(main.verdict, 'referenced', 'main verdict');
  assert(
    main.referencedBy.some((x) => x.file === 'package.json' && x.kind === 'path'),
    'package.json main',
  );
  const page = removalOf(dir, 'src/entry-page.ts');
  assert(
    page.referencedBy.some((x) => x.file === 'index.html' && x.kind === 'path'),
    'HTML script src',
  );
  assert(
    page.referencedBy.some((x) => x.file === 'README.md' && x.kind === 'path'),
    'README',
  );
  const run = removalOf(dir, 'scripts/run.js');
  const files = run.referencedBy
    .map((x) => x.file)
    .sort()
    .join(',');
  assertEq(files, '.github/workflows/ci.yml,package.json', 'workflow and script');
  assertEq(run.referencedBy.find((x) => x.file === 'package.json').line, 5, 'package.json line');
});

check('file target: name-only references and their exclusions', () => {
  const dir = makeRepo(path.join(tempDir('rm-name'), 'repo'), FILE_REPO);
  const lonely = removalOf(dir, 'src/lonely-widget.ts');
  assertEq(
    JSON.stringify(lonely.referencedBy),
    JSON.stringify([{ file: 'docs/notes.md', line: 1, kind: 'name' }]),
    'name only',
  );
  assertEq(lonely.verdict, 'cannot tell', 'name only is not enough to say');
  const md = report(dir, ['--only', 'cleanup', '--remove', 'src/lonely-widget.ts']);
  assertIncludes(md, '- Mentioned by name only: `docs/notes.md:1`', 'name line');
  assertIncludes(md, '- Cannot tell from references alone', 'cannot tell line');
  assertEq(removalOf(dir, 'src/utils.ts').referencedBy.length, 0, 'excluded base name');
  assertEq(removalOf(dir, 'src/ab.ts').referencedBy.length, 0, 'short base name');
  const helper = removalOf(dir, 'src/old/helper.ts').referencedBy;
  assertEq(helper.filter((x) => x.file === 'README.md').length, 1, 'one entry per file');
  assertEq(
    helper.find((x) => x.file === 'docs/notes.md').kind,
    'name',
    'a bare file name is a name reference',
  );
});

check('file target: conventions for each category and the glob case', () => {
  const dir = makeRepo(path.join(tempDir('rm-conv'), 'repo'), FILE_REPO);
  const expect = (target, part) => {
    const r = removalOf(dir, target);
    assert(
      r.conventions.some((c) => c.includes(part)),
      `${target}: ${JSON.stringify(r.conventions)}`,
    );
    assertEq(r.verdict, 'cannot tell', `${target} verdict`);
  };
  expect('tests/legacy.test.ts', 'test file');
  expect('vite.config.ts', 'configuration');
  expect('.oxlintrc.json', 'configuration');
  expect('src/pages/about.tsx', '`pages`');
  expect('types/global.d.ts', 'type declaration');
  expect('src/mods/auto.ts', '`src/loader.ts`');
  const dead = removalOf(dir, 'src/dead/thing.ts');
  assertEq(dead.verdict, 'no reference found', 'verdict');
  assertEq(dead.conventions.length, 0, 'no conventions');
  const md = report(dir, [
    '--only',
    'cleanup',
    '--remove',
    'src/dead/thing.ts',
    '--remove',
    'tests/legacy.test.ts',
  ]);
  assertIncludes(
    md,
    '- No reference found in tracked files. That is not proof: check dynamic loading, then remove on a branch and run the verify command.',
    'no reference line',
  );
  assertIncludes(md, '- May be loaded without a reference: it is a test file', 'conventions line');
});

check('directory target: imports from inside are not counted, imports from outside are', () => {
  const dir = makeRepo(path.join(tempDir('rm-dir'), 'repo'), FILE_REPO);
  const r = removalsOf(dir, ['src/old/'])[0];
  assertEq(r.target, 'src/old', 'trailing slash dropped');
  assertEq(r.kind, 'directory', 'kind');
  assertEq(r.files, 2, 'files covered');
  assertEq(
    r.importedBy
      .map((i) => i.file)
      .sort()
      .join(','),
    'src/a.ts,src/b.ts,src/main.js,tests/helper.test.ts',
    'outside importers only',
  );
  assert(!r.importedBy.some((i) => i.file === 'src/old/other.ts'), 'inside importer excluded');
  const lonely = removalOf(
    makeRepo(path.join(tempDir('rm-dir2'), 'repo'), {
      ...FILE_REPO,
      'src/loose/x.ts': 'export const x = 1;\n',
    }),
    'src/loose',
  );
  assertEq(lonely.verdict, 'no reference found', 'nothing outside uses it');
  assertEq(lonely.files, 1, 'one file');
  assertIncludes(
    report(dir, ['--only', 'cleanup', '--remove', 'src/old']),
    '- Covers 2 files',
    'covers line',
  );
});

console.log('\nC. --remove: packages');

function packageRepo(extra = {}) {
  const pkg = {
    name: 'pk',
    scripts: { 'build:css': 'tailwindcss -i a.css -o b.css', lint: 'fancy-cli --fix' },
    devDependencies: {
      tailwindcss: '^4.1.0',
      '@tailwindcss/vite': '^4.1.0',
      '@tailwindcss/typography': '^0.5.0',
      'tw-dep': '1.0.0',
      'fancy-pkg': '1.0.0',
      '@types/lodash': '1',
      lodash: '^4',
      'eslint-plugin-lodash': '1',
      orphan: '1',
      'react-ish': '1',
      'host-pkg': '1',
    },
    dependencies: { 'only-in-config': '1' },
  };
  const files = {
    'package.json': JSON.stringify(pkg, null, 2),
    'tailwind.config.ts': 'export default {};\n',
    'vite.config.ts':
      "import tailwindcss from 'tailwindcss';\nexport default { plugins: [ tailwindcss() ] };\n",
    'src/a.ts':
      "import plugin from 'tailwindcss/plugin';\nimport _ from 'lodash';\nexport { plugin, _ };\n",
    'src/b.test.ts': "import tw from 'tailwindcss';\n",
    'README.md': 'We use tailwindcss for styling. Also orphan is mentioned here.\n',
    '.github/workflows/ci.yml': 'steps:\n  - run: echo only-in-config\n',
    'config/thing.json': '{ "plugins": ["only-in-config"] }\n',
    ...extra,
  };
  const dir = makeRepo(path.join(tempDir('rm-pkg'), 'repo'), files);
  const nm = (name, data) =>
    write(dir, `node_modules/${name}/package.json`, JSON.stringify({ name, ...data }));
  nm('tailwindcss', { version: '4.1.3', bin: { tailwindcss: './bin.js' } });
  nm('@tailwindcss/vite', { version: '4.1.3', peerDependencies: { tailwindcss: '^4' } });
  nm('tw-dep', { version: '1.0.0', dependencies: { tailwindcss: '^4' } });
  nm('fancy-pkg', { version: '1.0.0', bin: { 'fancy-cli': 'bin.js' } });
  nm('lodash', { version: '4.17.21' });
  nm('orphan', { version: '1.0.0' });
  nm('react-ish', {
    version: '1.0.0',
    peerDependencies: { orphan: '*' },
    peerDependenciesMeta: { orphan: { optional: true } },
  });
  nm('host-pkg', { version: '2.0.0', peerDependencies: { lodash: '*' } });
  nm('only-in-config', { version: '1.0.0' });
  return dir;
}

check(
  'package target: declaration, installed version, imports, scripts, config files, references',
  () => {
    const dir = packageRepo();
    const r = removalOf(dir, 'tailwindcss');
    assertEq(r.kind, 'package', 'kind');
    assertEq(
      JSON.stringify(r.declaredIn),
      JSON.stringify([{ manifest: 'package.json', section: 'devDependencies', range: '^4.1.0' }]),
      'declaredIn',
    );
    assertEq(r.installed, '4.1.3', 'installed');
    assertEq(r.importedBy.files, 3, 'importing files');
    assertEq(r.importedBy.tests, 1, 'importing tests');
    assertEq(r.importedBy.examples.join(','), 'src/a.ts,src/b.test.ts,vite.config.ts', 'examples');
    assertEq(
      JSON.stringify(r.usedInScripts),
      JSON.stringify([{ manifest: 'package.json', script: 'build:css', command: 'tailwindcss' }]),
      'scripts',
    );
    assertEq(r.configFiles.join(','), 'tailwind.config.ts', 'config files (short form)');
    assertEq(r.verdict, 'referenced', 'verdict');
    assertEq(
      r.referencedBy.map((x) => `${x.file}:${x.line}`).join(','),
      'vite.config.ts:2',
      'named outside an import',
    );
    assertEq(r.documents.map((x) => `${x.file}:${x.line}`).join(','), 'README.md:1', 'documents');
    const md = report(dir, ['--only', 'cleanup', '--remove', 'tailwindcss']);
    assertIncludes(
      md,
      '- Declared in: `package.json` (devDependencies, ^4.1.0), installed 4.1.3',
      'declared line',
    );
    assertIncludes(
      md,
      '- Imported by 3 files (1 test): `src/a.ts`, `src/b.test.ts`, `vite.config.ts`',
      'imported line',
    );
    assertIncludes(
      md,
      '- Used in scripts: `package.json` `build:css` (`tailwindcss`)',
      'scripts line',
    );
    assertIncludes(md, '- Config files: `tailwind.config.ts`', 'config line');
    assertIncludes(md, '- Named in: `vite.config.ts:2`', 'named line');
    assertIncludes(md, '- Documents that mention it: `README.md:1`', 'documents line');
  },
);

check('package target: needed by (peer and dependency) and related packages', () => {
  const dir = packageRepo();
  const r = removalOf(dir, 'tailwindcss');
  assertEq(
    JSON.stringify(r.neededBy),
    JSON.stringify([
      { name: '@tailwindcss/vite', version: '4.1.3', as: 'peer' },
      { name: 'tw-dep', version: '1.0.0', as: 'dependency' },
    ]),
    'neededBy',
  );
  const reasons = Object.fromEntries(r.related.map((x) => [x.name, x.reason]));
  assertEq(
    reasons['@tailwindcss/vite'],
    'needs it as a peer, so it would stop working',
    'peer reason',
  );
  assertEq(reasons['@tailwindcss/typography'], 'named after it', 'scope reason');
  assert(!('tailwindcss' in reasons), 'never itself');
  const lodash = removalOf(dir, 'lodash');
  const lr = Object.fromEntries(lodash.related.map((x) => [x.name, x.reason]));
  assertEq(lr['@types/lodash'], 'types for it', 'types reason');
  assertEq(lr['eslint-plugin-lodash'], 'named after it', 'token reason');
  assertEq(
    lr['host-pkg'],
    'needs it as a peer, so it would stop working',
    'peer reason for lodash',
  );
  assertEq(
    lodash.neededBy.map((n) => `${n.name}:${n.as}`).join(','),
    'host-pkg:peer',
    'lodash needed by host-pkg',
  );
  assertIncludes(
    report(dir, ['--only', 'cleanup', '--remove', 'tailwindcss']),
    '- Needed by: `@tailwindcss/vite@4.1.3` (peer), `tw-dep@1.0.0` (dependency)',
    'needed line',
  );
  assertIncludes(
    report(dir, ['--only', 'cleanup', '--remove', 'tailwindcss']),
    '- Would probably go with it: ',
    'related line',
  );
});

check(
  'package target: scripts through an installed bin name, references in config, verdicts',
  () => {
    const dir = packageRepo();
    const fancy = removalOf(dir, 'fancy-pkg');
    assertEq(
      JSON.stringify(fancy.usedInScripts),
      JSON.stringify([{ manifest: 'package.json', script: 'lint', command: 'fancy-cli' }]),
      'bin name from node_modules',
    );
    assertEq(fancy.verdict, 'referenced', 'used in scripts');
    const config = removalOf(dir, 'only-in-config');
    assertEq(
      config.referencedBy
        .map((x) => x.file)
        .sort()
        .join(','),
      '.github/workflows/ci.yml,config/thing.json',
      'named in config and workflow',
    );
    assertEq(config.documents.length, 0, 'no documents');
    assertEq(config.verdict, 'referenced', 'referenced by config');
    const orphan = removalOf(dir, 'orphan');
    assertEq(orphan.documents.length, 1, 'only a document names it');
    assertEq(orphan.neededBy.length, 0, 'optional peer is not a need');
    assertEq(orphan.verdict, 'no reference found', 'installed, unreferenced');
    assertIncludes(
      report(dir, ['--only', 'cleanup', '--remove', 'orphan']),
      '- No reference found in tracked files. That is not proof',
      'no reference line',
    );
  },
);

check(
  'package target: not installed gives cannot tell with a note; a peer need makes it referenced',
  () => {
    const dir = makeRepo(path.join(tempDir('rm-noinst'), 'repo'), {
      'package.json': JSON.stringify({ name: 'x', devDependencies: { ghost: '1' } }),
      'src/a.ts': 'export {};\n',
    });
    const ghost = removalOf(dir, 'ghost');
    assertEq(ghost.installed, null, 'not installed');
    assertEq(ghost.verdict, 'cannot tell', 'verdict');
    assertIncludes(ghost.note, 'not installed', 'note');
    assertIncludes(
      report(dir, ['--only', 'cleanup', '--remove', 'ghost']),
      '- Cannot tell from references alone',
      'rendered',
    );
    const peer = packageRepo();
    // lodash is only needed as a peer by host-pkg once its import is gone.
    const withoutImport = makeRepo(path.join(tempDir('rm-peer'), 'repo'), {
      'package.json': JSON.stringify({ name: 'x', devDependencies: { host: '1', lib: '1' } }),
    });
    write(
      withoutImport,
      'node_modules/host/package.json',
      JSON.stringify({ name: 'host', version: '1.0.0', peerDependencies: { lib: '*' } }),
    );
    write(
      withoutImport,
      'node_modules/lib/package.json',
      JSON.stringify({ name: 'lib', version: '1.0.0' }),
    );
    assertEq(removalOf(withoutImport, 'lib').verdict, 'referenced', 'peer need');
    assert(peer, 'fixture');
  },
);

check('unknown target in a single repository, kinds, and file-before-package order', () => {
  const dir = packageRepo();
  const r = removalOf(dir, 'does/not/exist.ts');
  assertEq(
    JSON.stringify(r),
    JSON.stringify({
      target: 'does/not/exist.ts',
      kind: 'unknown',
      note: 'not a file in this repository and not a declared package',
    }),
    'unknown',
  );
  const md = report(dir, ['--only', 'cleanup', '--remove', 'nothing-here']);
  assertIncludes(md, '**Remove `nothing-here`?** unknown', 'rendered unknown');
  assertEq(
    removalsOf(dir, ['lodash', 'src/a.ts', 'lodash']).length,
    2,
    'repeated target answered once',
  );
});

console.log('\nD. --remove: options, rendering and workspaces');

check('--remove needs the cleanup column and a value; --remove=value works', () => {
  const dir = packageRepo();
  const bad = runKit(['check', dir, '--only', 'work', '--remove', 'lodash']);
  assert(bad.status !== 0, 'non-zero exit');
  assertIncludes(bad.stderr, '--remove needs the cleanup column', 'message');
  const missing = runKit(['check', dir, '--remove']);
  assert(missing.status !== 0, 'missing value');
  assertIncludes(missing.stderr, '--remove needs a value', 'message');
  const eq = reportJson(dir, ['--only', 'cleanup', '--remove=lodash']).repositories[0].cleanup
    .removals;
  assertEq(eq.length, 1, 'equals form');
});

check('a removal renders with no other candidates and is not counted as a candidate', () => {
  const dir = makeRepo(path.join(tempDir('rm-render'), 'repo'), {
    'package.json': '{"name":"x"}',
    'src/a.ts': 'export {};\n',
  });
  const md = report(dir, ['--only', 'cleanup', '--remove', 'src/a.ts']);
  assertIncludes(md, '### Cleanup\n', 'plain heading');
  assertNotIncludes(md, '### Cleanup (', 'no count');
  assertIncludes(md, '**Remove `src/a.ts`?**', 'block');
  const json = reportJson(dir, ['--only', 'cleanup', '--remove', 'src/a.ts']).repositories[0];
  assertEq(json.findings, false, 'not a finding');
  git(dir, 'branch', 'feat/merged');
  const withBranch = report(dir, ['--only', 'cleanup', '--remove', 'src/a.ts']);
  assertIncludes(withBranch, '### Cleanup (1 candidate)', 'count unchanged by removals');
  assertEq(
    report(dir, ['--only', 'cleanup']).includes('Remove'),
    false,
    'nothing without --remove',
  );
});

check('a long list is capped at 10 with a count of the rest', () => {
  const files = { 'package.json': '{"name":"x"}', 'src/shared.ts': 'export const s = 1;\n' };
  for (let i = 0; i < 13; i++)
    files[`src/u${String(i).padStart(2, '0')}.ts`] = "import { s } from './shared';\n";
  const dir = makeRepo(path.join(tempDir('rm-cap'), 'repo'), files);
  const md = report(dir, ['--only', 'cleanup', '--remove', 'src/shared.ts']);
  assertIncludes(md, '- Imported by 13 files: ', 'count');
  assertIncludes(md, ', … and 3 more', 'cap');
});

check(
  'workspace: a path target is reported only by the repository where it resolves; absolute paths pin one repository',
  () => {
    const root = tempDir('rm-ws');
    const a = makeRepo(path.join(root, 'alpha'), {
      'package.json': '{"name":"a"}',
      'src/only-here.ts': 'export {};\n',
      'src/shared.ts': 'export {};\n',
    });
    const b = makeRepo(path.join(root, 'beta'), {
      'package.json': '{"name":"b"}',
      'src/shared.ts': 'export {};\n',
    });
    const json = reportJson(root, ['--only', 'cleanup', '--remove', 'src/only-here.ts']);
    const by = Object.fromEntries(json.repositories.map((r) => [r.name, r.cleanup.removals]));
    assertEq(by.alpha.length, 1, 'alpha answers');
    assertEq(by.beta.length, 0, 'beta does not');
    const md = report(root, ['--only', 'cleanup', '--remove', 'src/only-here.ts']);
    assertIncludes(md, '## alpha', 'alpha shown');
    assertNotIncludes(md, '## beta', 'beta not shown');
    assertIncludes(md, 'Clean: beta', 'beta clean');
    const both = reportJson(root, ['--only', 'cleanup', '--remove', 'src/shared.ts']).repositories;
    assertEq(both.map((r) => r.cleanup.removals.length).join(','), '1,1', 'resolves in both');
    const pinned = reportJson(root, [
      '--only',
      'cleanup',
      '--remove',
      path.join(b, 'src/shared.ts'),
    ]).repositories;
    assertEq(
      pinned.map((r) => r.cleanup.removals.length).join(','),
      '0,1',
      'absolute path pins beta',
    );
    const none = report(root, ['--only', 'cleanup', '--remove', 'nope.ts']);
    assertNotIncludes(none, 'Remove', 'unknown is silent in a workspace');
    assert(a, 'fixture');
  },
);

check('--remove leaves the repository byte-identical', () => {
  const dir = packageRepo();
  write(dir, 'src/uncommitted.ts', 'export {};\n');
  const tree = (d) => {
    const out = [];
    const walk = (p) => {
      for (const e of fs.readdirSync(p, { withFileTypes: true })) {
        const full = path.join(p, e.name);
        if (e.isDirectory()) walk(full);
        else
          out.push(
            `${path.relative(d, full)}:${fs.statSync(full).mtimeMs}:${fs.statSync(full).size}`,
          );
      }
    };
    walk(d);
    return out.sort().join('\n');
  };
  const before = tree(dir);
  report(dir, ['--remove', 'tailwindcss', '--remove', 'src', '--remove', 'src/a.ts']);
  report(dir, ['--json', '--remove', 'lodash']);
  assertEq(tree(dir), before, 'same size and mtime everywhere including .git');
});

check('JSON keys of the cleanup column', () => {
  const dir = makeRepo(path.join(tempDir('rm-json'), 'repo'), FILE_REPO);
  const cleanup = reportJson(dir, ['--only', 'cleanup', '--remove', 'src/old/helper.ts'])
    .repositories[0].cleanup;
  assertEq(
    Object.keys(cleanup).sort().join(','),
    'mergedBranches,notes,removals,unimportedFiles,unlinkedDocuments,unusedDependencies,worktrees',
    'cleanup keys',
  );
  assertEq(
    Object.keys(cleanup.removals[0]).sort().join(','),
    'conventions,files,importedBy,kind,lastCommit,referencedBy,target,verdict',
    'file keys',
  );
  const pkg = removalOf(packageRepo(), 'lodash');
  assertEq(
    Object.keys(pkg).sort().join(','),
    'configFiles,declaredIn,documents,importedBy,installed,kind,neededBy,referencedBy,related,target,usedInScripts,verdict',
    'package keys',
  );
});

console.log('\nE. Source files nothing imports');

function chain(count, extra = {}) {
  const files = { 'package.json': '{"name":"x"}', 'src/index.ts': '' };
  const names = [];
  for (let i = 1; i <= count; i++) names.push(`m${i}`);
  files['src/index.ts'] = names.map((n) => `import './${n}';`).join('\n') + '\n';
  for (const n of names) files[`src/${n}.ts`] = 'export {};\n';
  return { ...files, ...extra };
}

check(
  'a truly orphaned file is listed with its last commit; imported and excluded files are not',
  () => {
    const dir = makeRepo(
      path.join(tempDir('un-main'), 'repo'),
      chain(10, { 'src/orphan.ts': 'export {};\n', 'src/lib/deep/orphan2.ts': 'export {};\n' }),
    );
    const cleanup = unimportedOf(dir);
    assertEq(
      cleanup.unimportedFiles.map((f) => f.file).join(','),
      'src/lib/deep/orphan2.ts,src/orphan.ts',
      'listed',
    );
    assert(/^\d{4}-\d{2}-\d{2}$/.test(cleanup.unimportedFiles[0].lastCommit), 'last commit');
    const md = report(dir, ['--only', 'cleanup']);
    assertIncludes(md, '### Cleanup (2 candidates)', 'counted as candidates');
    assertIncludes(md, '**Source files nothing imports**', 'label');
    assertIncludes(md, '- `src/orphan.ts` (last commit ', 'line');
  },
);

check('unimported files: every exclusion rule', () => {
  const excluded = {
    'root-script.ts': 'export {};\n',
    'packages/p/package.json': '{"name":"p"}',
    'packages/p/tool.ts': 'export {};\n',
    'scripts/run.ts': 'export {};\n',
    'src/examples/e.ts': 'export {};\n',
    'src/vendor/v.ts': 'export {};\n',
    'src/dist/d.ts': 'export {};\n',
    'src/server.ts': 'export {};\n',
    'src/cli.ts': 'export {};\n',
    'src/setup-tests.ts': 'export {};\n',
    'src/entry-client.ts': 'export {};\n',
    'src/types.d.ts': 'export {};\n',
    'src/a.test.ts': 'export {};\n',
    'src/a.stories.tsx': 'export {};\n',
    'src/pages/p.tsx': 'export {};\n',
    'src/db/migrations/001.ts': 'export {};\n',
    'src/mods/m1.ts': 'export {};\n',
    'src/loader.ts': "const x = import.meta.glob('./mods/*.ts');\nexport { x };\n",
    'src/by-doc.ts': 'export {};\n',
    'src/by-html.ts': 'export {};\n',
    'src/by-config.ts': 'export {};\n',
    'README.md': 'Entry: src/by-doc.ts\n',
    'index.html': '<script type="module" src="/src/by-html.ts"></script>\n',
    'tool.config.json': '{ "setup": "./src/by-config.ts" }\n',
    'src/spawn.ts': 'new Worker(new URL("./w-job.ts", import.meta.url));\n',
    'src/w-job.ts': 'export {};\n',
    'src/m1.ts': "import './spawn';\n",
  };
  const dir = makeRepo(
    path.join(tempDir('un-excl'), 'repo'),
    chain(40, { ...excluded, 'src/real-orphan.ts': 'export {};\n' }),
  );
  const found = unimportedOf(dir).unimportedFiles.map((f) => f.file);
  assertEq(
    found.join(','),
    'src/loader.ts,src/real-orphan.ts',
    'only the orphan and the glob loader are left',
  );
});

check('unimported files: the safety valve withholds the list with a note', () => {
  const orphans = {};
  for (let i = 0; i < 5; i++) orphans[`src/o${i}.ts`] = 'export {};\n';
  const dir = makeRepo(path.join(tempDir('un-valve'), 'repo'), chain(10, orphans));
  const cleanup = unimportedOf(dir);
  assertEq(cleanup.unimportedFiles.length, 0, 'withheld');
  assert(
    cleanup.notes.some(
      (n) =>
        n ===
        'source files nothing imports: withheld, import resolution looks incomplete (5 of 16 files, 0 unresolved imports)',
    ),
    `notes: ${cleanup.notes}`,
  );
  const bad = {};
  for (let i = 0; i < 3; i++)
    bad[`src/bad${i}.ts`] = "import './gone-a';\nimport './gone-b';\nexport {};\n";
  const unresolved = makeRepo(
    path.join(tempDir('un-valve2'), 'repo'),
    chain(30, { ...bad, 'src/lonely.ts': 'export {};\n' }),
  );
  const c2 = unimportedOf(unresolved);
  assertEq(c2.unimportedFiles.length, 0, 'too many unresolved imports');
  assert(
    c2.notes.some((n) => /withheld.*\(\d+ of \d+ files, 6 unresolved imports\)/.test(n)),
    `notes: ${c2.notes}`,
  );
  assertNotIncludes(report(unresolved, ['--only', 'cleanup']), '### Cleanup (', 'no candidates');
  assertIncludes(report(unresolved, ['--only', 'cleanup']), 'withheld', 'note rendered');
});

check('unimported files: a small repository is skipped silently', () => {
  const dir = makeRepo(path.join(tempDir('un-small'), 'repo'), {
    'package.json': '{"name":"x"}',
    'src/index.ts': "import './a';\n",
    'src/a.ts': '',
    'src/b.ts': '',
    'src/c.ts': '',
  });
  const cleanup = unimportedOf(dir);
  assertEq(cleanup.unimportedFiles.length, 0, 'no list');
  assertEq(cleanup.notes.length, 0, 'no note');
});

check('unimported files: more than thirty get no last commit beyond the first thirty', () => {
  const orphans = {};
  for (let i = 0; i < 32; i++) orphans[`src/o${String(i).padStart(2, '0')}.ts`] = 'export {};\n';
  const dir = makeRepo(path.join(tempDir('un-dates'), 'repo'), chain(120, orphans));
  const list = unimportedOf(dir).unimportedFiles;
  assertEq(list.length, 32, 'all listed');
  assert(list[0].lastCommit && list[29].lastCommit, 'first thirty have dates');
  assertEq(list[30].lastCommit, null, 'rest have none');
  const md = report(dir, ['--only', 'cleanup']);
  assertIncludes(md, '### Cleanup (32 candidates)', 'count');
  assertIncludes(md, '- … and 2 more', 'capped like the other lists');
});

check(
  'unimported files: dot-folder files and files a manifest names by bare name are left out',
  () => {
    const dir = makeRepo(
      path.join(tempDir('un-named'), 'repo'),
      chain(40, {
        'package.json': JSON.stringify({ name: 'x', commands: [{ name: 'start-capture' }] }),
        'src/commands/start-capture.tsx': 'export default 1;\n',
        'src/commands/not-registered.tsx': 'export default 1;\n',
        'src/.storybook/preview.ts': 'export {};\n',
      }),
    );
    const found = unimportedOf(dir).unimportedFiles.map((f) => f.file);
    assertEq(found.join(','), 'src/commands/not-registered.tsx', 'only the unregistered file');
  },
);

for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });

console.log(`\nRemove tests: ${passed} passed, ${failed} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  ✗ ${f.name}\n      ${f.message}`);
  process.exit(1);
}
