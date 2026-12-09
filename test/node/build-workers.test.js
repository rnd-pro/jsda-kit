import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import CFG from '../../cfg/CFG.js';
import { build } from '../../node/build.js';

let tmpRoot;
let srcDir;
let distDir;
let originalCfg;

/**
 * @param {String} filePath
 * @param {String} content
 */
function writeFixture(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

/**
 * @param {String} filePath
 * @returns {String}
 */
function relPath(filePath) {
  return './' + path.relative(process.cwd(), filePath).split(path.sep).join('/');
}

/**
 * @param {String} dir
 * @returns {Object<string, string>}
 */
function readTree(dir) {
  /** @type {Object<string, string>} */
  let tree = {};
  for (let entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      let filePath = path.join(entry.parentPath, entry.name);
      tree[path.relative(dir, filePath)] = fs.readFileSync(filePath, 'utf8');
    }
  }
  return tree;
}

describe('SSG build with entry workers', () => {
  beforeEach(() => {
    originalCfg = {
      static: {
        ...CFG.static,
        copy: [...CFG.static.copy],
      },
      sitemap: CFG.sitemap,
      log: CFG.log,
    };
    tmpRoot = fs.mkdtempSync(path.join(process.cwd(), 'tmp-jsda-workers-'));
    srcDir = path.join(tmpRoot, 'src/static');
    distDir = path.join(tmpRoot, 'dist');
    CFG.log = false;
    CFG.sitemap = { enabled: false };
    CFG.static.sourceDir = relPath(srcDir);
    CFG.static.entryPatterns = ['index.js', 'index.*.js'];
  });

  afterEach(() => {
    CFG.static = originalCfg.static;
    CFG.sitemap = originalCfg.sitemap;
    CFG.log = originalCfg.log;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('writes the same output as a main-thread build', async () => {
    for (let name of ['a', 'b', 'c', 'd', 'e']) {
      writeFixture(path.join(srcDir, name, 'index.html.js'), `export default async () => '<main>${name}</main>';\n`);
    }
    writeFixture(path.join(srcDir, 'css/index.css.js'), `export default 'main {  color: red; }';\n`);
    writeFixture(path.join(srcDir, 'js/index.js'), `console.log('bundle');\n`);

    CFG.static.outputDir = relPath(path.join(tmpRoot, 'dist-main'));
    CFG.static.workers = 0;
    await build();

    CFG.static.outputDir = relPath(distDir);
    CFG.static.workers = 3;
    await build();

    let mainTree = readTree(path.join(tmpRoot, 'dist-main'));
    assert.equal(Object.keys(mainTree).length, 7);
    assert.deepEqual(readTree(distDir), mainTree);
  });

  it('fails when entries in workers produce the same output path', async () => {
    writeFixture(path.join(srcDir, 'app/index.js'), `console.log('bundle');\n`);
    writeFixture(path.join(srcDir, 'app/index.js.js'), `export default 'generated';\n`);
    writeFixture(path.join(srcDir, 'other/index.html.js'), `export default '<main>other</main>';\n`);

    CFG.static.outputDir = relPath(distDir);
    CFG.static.workers = 2;

    await assert.rejects(build(), /Output path conflict:/);
  });

  it('fails when copied files conflict with worker output', async () => {
    let publicDir = path.join(tmpRoot, 'public-files');
    writeFixture(path.join(srcDir, 'about/index.html.js'), `export default '<main>About</main>';\n`);
    writeFixture(path.join(srcDir, 'contact/index.html.js'), `export default '<main>Contact</main>';\n`);
    writeFixture(path.join(publicDir, 'index.html'), 'copied about');

    CFG.static.outputDir = relPath(distDir);
    CFG.static.workers = 2;
    CFG.static.copy = [
      {
        from: path.join(publicDir, 'index.html'),
        to: './about/index.html',
      },
    ];

    await assert.rejects(build(), /Output path conflict:/);
  });
});
