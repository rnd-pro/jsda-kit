import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getImportMap } from '../../node/importmap.js';

const SCHEMA = 'https://cdn.test/{pkg-name}/+esm';

let tmpDir;
let originalCwd;

/**
 * @param {String[]} packages
 * @returns {String[]} URLs
 */
function getUrls(packages) {
  let [, json] = getImportMap(packages, true, SCHEMA).match(/<script type="importmap">([\s\S]*?)<\/script>/);
  let { imports } = JSON.parse(json);
  return packages.map((name) => imports[name]);
}

describe('getImportMap', () => {
  before(() => {
    originalCwd = process.cwd();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jsda-importmap-'));
    process.chdir(tmpDir);
  });

  after(() => {
    process.chdir(originalCwd);
    fs.rmSync(tmpDir, {
      recursive: true,
      force: true,
    });
  });

  it('works without a package.json', () => {
    assert.deepEqual(getUrls(['lit']), ['https://cdn.test/lit/+esm']);
  });

  it('takes the version of the same package only', () => {
    fs.writeFileSync('package.json', JSON.stringify({
      dependencies: {
        'lit': '^3.0.0',
        'lit-html': '~3.1.0',
        '@scope/ui': '2.0.0',
        'local': 'file:../local',
      },
    }));
    assert.deepEqual(getUrls([
      'lit',
      'lit-html',
      'lit-element',
      'lit/decorators.js',
      '@scope/ui/button.js',
      'local',
    ]), [
      'https://cdn.test/lit@3.0.0/+esm',
      'https://cdn.test/lit-html@~3.1.0/+esm',
      'https://cdn.test/lit-element/+esm',
      'https://cdn.test/lit@3.0.0/decorators.js/+esm',
      'https://cdn.test/@scope/ui@2.0.0/button.js/+esm',
      'https://cdn.test/local/+esm',
    ]);
  });
});
