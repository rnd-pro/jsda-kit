import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { getProjectStructure, withProjectStructureCache } from '../../node/getProjectStructure.js';

let tmpRoot;

/**
 * @param {String} filePath
 * @param {String} content
 */
function writeFixture(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

describe('getProjectStructure', () => {
  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(process.cwd(), 'tmp-jsda-structure-'));
    writeFixture(path.join(tmpRoot, 'README.md'), 'readme');
    writeFixture(path.join(tmpRoot, 'notes.txt'), 'ignored');
    writeFixture(path.join(tmpRoot, 'blog/index.html.js'), 'index');
    writeFixture(path.join(tmpRoot, 'blog/post-1/index.html.js'), 'post');
    writeFixture(path.join(tmpRoot, 'blog/post-1/text.md'), 'Привет');
    writeFixture(path.join(tmpRoot, 'blog/post-1/helper.js'), 'ignored');
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('lists folders first, then index and Markdown files with their text length', () => {
    let structure = getProjectStructure(tmpRoot + '/');
    assert.deepEqual(structure, {
      blog: {
        'post-1': {
          'index.html.js': 4,
          'text.md': 6,
        },
        'index.html.js': 5,
      },
      'README.md': 6,
    });
    assert.deepEqual(Object.keys(structure.blog), [
      'post-1',
      'index.html.js',
    ]);
  });

  it('reuses scans only while the cache task runs', async () => {
    let startPath = tmpRoot + '/';
    await withProjectStructureCache(async () => {
      let first = getProjectStructure(startPath);
      first.blog = {};
      writeFixture(path.join(tmpRoot, 'blog/post-2/index.html.js'), 'new');
      assert.deepEqual(Object.keys(getProjectStructure(startPath).blog), [
        'post-1',
        'index.html.js',
      ]);
    });
    assert.ok(getProjectStructure(startPath).blog['post-2']);
  });
});
