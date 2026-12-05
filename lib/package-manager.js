const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

// Version named by the project's own packageManager field ("pnpm@<version>[+hash]"), or null.
function pinnedPnpmVersion(cwd) {
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
  const match = /^pnpm@(\d+\.\d+\.\d+[^+\s]*)(\+.*)?$/.exec(String(manifest.packageManager ?? ''));
  return match ? match[1] : null;
}

// Use the project's pinned pnpm when it names one, otherwise the pnpm on PATH.
function selectPackageManager(cwd) {
  const version = pinnedPnpmVersion(cwd);
  if (!version) return { command: 'pnpm', prefix: [], env: process.env };
  const probe = spawnSync('pnpm', ['--version'], {
    cwd,
    env: process.env,
    encoding: 'utf8',
    timeout: 10000,
  });
  if (!probe.error && probe.status === 0 && probe.stdout.trim() === version)
    return { command: 'pnpm', prefix: [], env: process.env };
  // npm exec adds the pinned pnpm bin directory to PATH for nested package scripts.
  return {
    command: 'npm',
    prefix: ['exec', '--yes', `--package=pnpm@${version}`, '--', 'pnpm'],
    env: process.env,
  };
}

function runPackageCommand(manager, args, cwd) {
  const argv = [...manager.prefix, ...args];
  console.log(`$ ${manager.command} ${argv.join(' ')}`);
  const result = spawnSync(manager.command, argv, {
    cwd,
    env: manager.env ?? process.env,
    stdio: 'inherit',
  });
  if (result.error || result.status !== 0)
    throw new Error(
      `Command failed: ${manager.command} ${argv.join(' ')}${result.error ? ` (${result.error.message})` : ''}`,
    );
}

module.exports = { pinnedPnpmVersion, selectPackageManager, runPackageCommand };
