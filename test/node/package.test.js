import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

let pkg = JSON.parse(readFileSync(ROOT + 'package.json', 'utf-8'));

/** @returns {Set<String>} Paths of the files that `npm publish` would send */
function getPackedFiles() {
  let output = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: ROOT,
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'ignore'],
    shell: process.platform === 'win32',
  });
  // npm returns an array or an object keyed by package name, depending on its version.
  let [pack] = Object.values(JSON.parse(output));
  return new Set(pack.files.map((file) => file.path));
}

/** @returns {Array<[String, String[]]>} Entry names with the exports documented for them */
function getDocumentedExports() {
  let reference = readFileSync(ROOT + 'docs/api-reference.md', 'utf-8');
  return reference.split(/^## /m).slice(1)
    .filter((section) => section.startsWith('`jsda-kit'))
    .map((section) => [
      section.match(/`(.+?)`/)[1],
      [...section.matchAll(/^\| (`.+?) \|/gm)].flatMap(([, cell]) => cell.match(/\w+/g)),
    ]);
}

describe('npm package', () => {
  it('exports everything listed in the API reference', async () => {
    let documented = getDocumentedExports();
    assert.ok(documented.length);
    for (let [entry, names] of documented) {
      let module = await import(entry);
      assert.ok(names.length, `${entry} has no documented exports`);
      assert.deepEqual(names.filter((name) => !(name in module)), [], `${entry} lacks documented exports`);
    }
  });

  it('contains the modules that its entries load, and no tests', async () => {
    let packed = getPackedFiles();
    let entries = Object.values(pkg.exports)
      .map((target) => target.default ?? target)
      .filter((target) => !target.includes('*'))
      .concat(Object.values(pkg.bin));
    let { metafile } = await esbuild.build({
      absWorkingDir: ROOT,
      entryPoints: entries,
      bundle: true,
      format: 'esm',
      platform: 'node',
      packages: 'external',
      outdir: 'unused',
      metafile: true,
      write: false,
    });
    assert.deepEqual(Object.keys(metafile.inputs).filter((file) => !packed.has(file)), []);
    assert.deepEqual([...packed].filter((file) => file.startsWith('test/')), []);
  });
});
