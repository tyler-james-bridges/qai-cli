const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { isFullSha, isPlainObject, sha256 } = require('../verify/utils');
const { VerificationInputError } = require('../verify/errors');

function requireInput(condition, message) {
  if (!condition) throw new VerificationInputError(message);
}

function fileName(name) {
  requireInput(typeof name === 'string' && /^[a-zA-Z0-9_][\w./-]*$/.test(name) &&
    name.split('/').every((part) => part && !part.startsWith('.')),
  'Use plain, repository-relative paths.');
  return name;
}

function readBlob(revision, name) {
  requireInput(isFullSha(revision), 'Use a full Git commit SHA for replay.');
  try {
    return execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', `${revision}:${name}`],
      { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4 * 1024 * 1024 });
  } catch {
    throw new VerificationInputError(`Missing ${name} at ${revision}. Fetch the required history.`);
  }
}

function compile(name, bytes) {
  if (!name.endsWith('.ts')) return bytes;
  const ts = require(require.resolve('typescript', { paths: [process.cwd()] }));
  const output = ts.transpileModule(bytes.toString('utf8'), {
    fileName: name, reportDiagnostics: true, compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
    },
  });
  requireInput(!output.diagnostics?.length, `Cannot transpile ${name}.`);
  return Buffer.from(output.outputText);
}

function prepare(raw) {
  const config = JSON.parse(raw);
  requireInput(config.version === 1 && isPlainObject(config.files) &&
    Array.isArray(config.cases) && config.cases.length > 0, 'Invalid guard configuration.');
  const { reference, suite, module: source } = config;
  fileName(suite);
  fileName(source);
  const target = config.files[source];
  requireInput(typeof target === 'string', 'The frozen files must include the target module.');
  const files = new Map();
  const used = new Set([suite.toLowerCase()]);
  let healthy;
  for (const [name, dest] of Object.entries(config.files)) {
    fileName(dest);
    requireInput(!used.has(dest.toLowerCase()), 'Repeated output path in guard configuration.');
    used.add(dest.toLowerCase());
    const bytes = readBlob(reference, fileName(name));
    if (name === source) healthy = bytes.toString('utf8');
    files.set(dest, compile(name, bytes));
  }
  function edit(replace, id) {
    const unique = typeof replace?.from === 'string' && replace.from &&
      typeof replace.to === 'string' && healthy.split(replace.from).length === 2;
    requireInput(unique, `The edit for ${id} must match exactly once.`);
    return Buffer.from(healthy.replace(replace.from, () => replace.to));
  }
  const equivalent = compile(source, edit(config.equivalent, 'the healthy control'));
  requireInput(!equivalent.equals(files.get(target)), 'The healthy control must differ in bytes.');
  const ids = new Set();
  const cases = config.cases.map((entry) => {
    const { id, behavior, revision, replace, witness } = entry;
    requireInput(typeof id === 'string' && /^[a-z][a-z0-9-]*$/.test(id) && !ids.has(id) &&
      typeof behavior === 'string' && behavior.trim() && (!('witness' in entry) ||
      (typeof witness === 'string' && witness.trim())), 'Invalid case or duplicate ID.');
    ids.add(id);
    requireInput(('revision' in entry) !== ('replace' in entry), `Choose one source for ${id}.`);
    const changed = 'revision' in entry ? readBlob(revision, source) : edit(replace, id);
    const bytes = compile(source, changed);
    requireInput(!bytes.equals(files.get(target)), `No executable change for ${id}.`);
    return { id, behavior, revision, witness, bytes };
  });
  requireInput(fs.lstatSync(suite).isFile() &&
    fs.realpathSync(suite) === path.join(fs.realpathSync('.'), suite), 'Use a regular test file.');
  const testBytes = fs.readFileSync(suite);
  const runner = ['index.js', 'runner.js', 'inputs.js', 'reporter.cjs'].map((file) =>
    sha256(fs.readFileSync(path.join(__dirname, file))));
  const fingerprint = sha256(JSON.stringify({ config, node: process.version, runner,
    lock: fs.existsSync('package-lock.json') ? sha256(fs.readFileSync('package-lock.json')) : null,
    files: [...files].map(([name, bytes]) => [name, sha256(bytes)]),
    equivalent: sha256(equivalent), variants: cases.map((c) => sha256(c.bytes)),
  }));
  return { reference, suite, source, files, target, equivalent, cases, testBytes, fingerprint };
}

module.exports = { prepare, requireInput, readBlob };
