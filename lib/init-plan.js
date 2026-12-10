const fs = require('node:fs');
const path = require('node:path');
const { readJson } = require('./catalog');

function planInitialization(catalog, modules, projectRoot) {
  const manifestPath = path.join(projectRoot, 'package.json');
  const packageJson = fs.existsSync(manifestPath)
    ? readJson(manifestPath)
    : { name: path.basename(projectRoot), private: true };
  const files = new Set();
  const fields = new Set();
  // A module marked filesOnly leaves package.json, the lockfile and the
  // project's scripts alone. The plan changes the package unless every module is one.
  const changesPackage = !modules.every((name) => catalog.modules.get(name).filesOnly);
  function collectFiles(directory, keep, relative = '') {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const name = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        collectFiles(path.join(directory, entry.name), keep, name);
        continue;
      }
      const file = name.split(path.sep).join('/');
      // A kept file that already exists is the project's and is left alone.
      if (keep.includes(file) && fs.existsSync(path.join(projectRoot, file))) continue;
      files.add(file);
    }
  }
  for (const name of modules) {
    const { directory, keep } = catalog.modules.get(name);
    collectFiles(path.join(directory, 'files'), keep);
    const snippetPath = path.join(directory, 'package.json.snippet');
    if (!fs.existsSync(snippetPath)) continue;
    const snippet = readJson(snippetPath);
    for (const section of ['scripts', 'devDependencies', 'dependencies']) {
      if (section === 'dependencies' && !snippet.dependencies) continue;
      packageJson[section] = { ...packageJson[section], ...snippet[section] };
      for (const key of Object.keys(snippet[section] ?? {})) fields.add(`${section}.${key}`);
    }
    if (snippet.packageManager) {
      packageJson.packageManager = snippet.packageManager;
      fields.add('packageManager');
    }
    if (snippet.engines) {
      packageJson.engines = snippet.engines;
      fields.add('engines');
    }
  }
  if (changesPackage && (fields.size || !fs.existsSync(manifestPath))) files.add('package.json');
  return { files: [...files].sort(), fields: [...fields].sort(), packageJson, changesPackage };
}

module.exports = { planInitialization };
