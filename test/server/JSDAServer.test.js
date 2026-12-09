import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { once } from 'events';
import CFG from '../../cfg/CFG.js';
import { createServer } from '../../server/JSDAServer.js';

let tmpRoot;
let srcDir;
let originalCfg;
/** @type {import('http').Server} */
let server;
let baseUrl;

/**
 * @param {String} filePath
 * @param {String | Buffer} content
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

async function startServer() {
  server = createServer({ port: 0 });
  await once(server, 'listening');
  let address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Expected server to listen on a TCP port');
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
}

describe('JSDA server responses', () => {
  beforeEach(() => {
    originalCfg = {
      dynamic: {
        ...CFG.dynamic,
        cache: {
          ...CFG.dynamic.cache,
          exclude: [...CFG.dynamic.cache.exclude],
        },
      },
      log: CFG.log,
    };
    tmpRoot = fs.mkdtempSync(path.join(process.cwd(), 'tmp-jsda-server-'));
    srcDir = path.join(tmpRoot, 'src');
    CFG.log = false;
    CFG.dynamic.baseDir = relPath(srcDir) + '/';
    CFG.dynamic.cache.inMemory = true;
  });

  afterEach(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
    CFG.dynamic = originalCfg.dynamic;
    CFG.log = originalCfg.log;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('does not cache failed responses', async () => {
    writeFixture(path.join(srcDir, 'flaky.html.js'), `export default '{[msg]}';\n`);
    let calls = 0;
    CFG.dynamic.getDataFn = async () => {
      calls++;
      if (calls === 1) {
        throw new Error('Temporary data source failure');
      }
      return {
        msg: 'ok',
      };
    };
    await startServer();

    let failed = await fetch(`${baseUrl}/flaky.html.js`);
    assert.equal(failed.status, 500);
    await failed.text();

    let recovered = await fetch(`${baseUrl}/flaky.html.js`);
    assert.equal(recovered.status, 200);
    assert.equal(await recovered.text(), 'ok');
  });

  it('does not cache not found responses', async () => {
    await startServer();

    let missing = await fetch(`${baseUrl}/late.css`);
    assert.equal(missing.status, 404);
    await missing.text();

    writeFixture(path.join(srcDir, 'late.css'), 'p{color:red}');
    let created = await fetch(`${baseUrl}/late.css`);
    assert.equal(created.status, 200);
  });

  it('calls function exports on every request without re-importing unchanged modules', async () => {
    writeFixture(path.join(srcDir, 'counter.json.js'), `
      let count = 0;
      export default () => JSON.stringify({ count: ++count });
    `);
    CFG.dynamic.cache.inMemory = false;
    await startServer();

    assert.deepEqual(await (await fetch(`${baseUrl}/counter.json.js`)).json(), { count: 1 });
    assert.deepEqual(await (await fetch(`${baseUrl}/counter.json.js`)).json(), { count: 2 });
  });

  it('re-imports modules after their file changes when the cache is off', async () => {
    let filePath = path.join(srcDir, 'page.html.js');
    writeFixture(filePath, `export default async () => 'first';\n`);
    CFG.dynamic.cache.inMemory = false;
    await startServer();

    assert.equal(await (await fetch(`${baseUrl}/page.html.js`)).text(), 'first');

    writeFixture(filePath, `export default async () => 'second';\n`);
    let later = new Date(Date.now() + 5000);
    fs.utimesSync(filePath, later, later);
    assert.equal(await (await fetch(`${baseUrl}/page.html.js`)).text(), 'second');
  });

  it('serves binary static files unchanged', async () => {
    let bytes = Buffer.from([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      0xff,
      0x00,
      0xc3,
    ]);
    writeFixture(path.join(srcDir, 'pixel.png'), bytes);
    await startServer();

    let res = await fetch(`${baseUrl}/pixel.png`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
  });
});
