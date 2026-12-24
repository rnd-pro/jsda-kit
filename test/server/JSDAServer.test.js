import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import { once } from 'events';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import CFG from '../../cfg/CFG.js';
import { createServer } from '../../server/JSDAServer.js';

let tmpRoot;
let srcDir;
let originalCfg;
/** @type {import('http').Server} */
let server;
let baseUrl;

const REQUEST_TIMEOUT_MS = 2000;
const SERVER_ENTRY = fileURLToPath(new URL('../../server/start.js', import.meta.url));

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

/**
 * Sends the path as is. `fetch` resolves `..` segments before the request.
 * @param {String} rawPath
 * @returns {Promise<{ status: Number, body: String }>}
 */
async function requestRawPath(rawPath) {
  let { port } = new URL(baseUrl);
  let req = http.get({
    host: '127.0.0.1',
    port,
    path: rawPath,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  let [res] = await once(req, 'response');
  let body = '';
  for await (let chunk of res) {
    body += chunk;
  }
  return {
    status: res.statusCode,
    body,
  };
}

/**
 * @param {Object} [options]
 */
async function startServer(options = {}) {
  server = createServer({
    port: 0,
    ...options,
  });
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
      server.closeAllConnections();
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

  it('does not serve or run files outside baseDir', async () => {
    writeFixture(path.join(tmpRoot, 'package.json'), '{"private":"outside"}');
    writeFixture(path.join(tmpRoot, '.env'), 'SECRET=outside');
    writeFixture(path.join(tmpRoot, 'src-other/data.json'), '{"private":"outside"}');
    writeFixture(path.join(tmpRoot, 'page.html.js'), `export default 'outside';\n`);
    writeFixture(path.join(tmpRoot, 'index.js'), `console.log('outside');\n`);
    writeFixture(path.join(tmpRoot, 'index.css'), '.outside{color:red}');
    writeFixture(path.join(srcDir, 'inside.json'), '{}');
    await startServer();

    for (let rawPath of [
      '/../package.json',
      '/../.env?x=.js',
      '/%2e%2e/package.json',
      '/..%2fpackage.json',
      '/../src-other/data.json',
      '/../page.html.js',
      '/../index.js',
      '/../index.css',
      path.join(tmpRoot, 'package.json'),
    ]) {
      let { status, body } = await requestRawPath(rawPath);
      assert.equal(status, 404, rawPath);
      assert.ok(!body.includes('outside'), rawPath);
    }
    assert.equal((await requestRawPath('/inside.json')).status, 200);
  });

  it('does not serve dotfiles except .well-known', async () => {
    writeFixture(path.join(srcDir, '.env.json'), '{"secret":true}');
    writeFixture(path.join(srcDir, '.private/data.json'), '{"secret":true}');
    writeFixture(path.join(srcDir, '.well-known/data.json'), '{}');
    await startServer();

    assert.equal((await requestRawPath('/.env.json')).status, 404);
    assert.equal((await requestRawPath('/.private/data.json')).status, 404);
    assert.equal((await requestRawPath('/.well-known/data.json')).status, 200);
  });

  it('keeps running after requests for folders, missing routes, and malformed paths', async () => {
    writeFixture(path.join(srcDir, 'components/item.js'), 'export default 1;\n');
    writeFixture(path.join(srcDir, 'lib.js/item.js'), 'export default 1;\n');
    writeFixture(path.join(srcDir, 'ok.json'), '{}');
    CFG.dynamic.routes = relPath(path.join(srcDir, 'missing-routes.js'));
    await startServer();

    assert.equal((await requestRawPath('/components?x=.js')).status, 404);
    assert.equal((await requestRawPath('/lib.js')).status, 404);
    assert.equal((await requestRawPath('/')).status, 404);
    assert.equal((await requestRawPath('/%E0%A4%A.json')).status, 400);
    assert.equal((await requestRawPath('/ok.json')).status, 200);
  });

  it('answers with an error when the routes file is broken', async () => {
    writeFixture(path.join(srcDir, 'routes.js'), `throw new Error('Broken routes');\n`);
    CFG.dynamic.routes = relPath(path.join(srcDir, 'routes.js'));
    await startServer();

    assert.equal((await requestRawPath('/')).status, 500);
    assert.equal((await requestRawPath('/')).status, 500);
  });

  it('serves files with spaces and non-Latin names', async () => {
    writeFixture(path.join(srcDir, 'my icon.svg'), '<svg/>');
    writeFixture(path.join(srcDir, 'страница #1.html.js'), `export default 'page';\n`);
    await startServer();

    assert.equal(await (await fetch(`${baseUrl}/my%20icon.svg`)).text(), '<svg/>');
    assert.equal(await (await fetch(`${baseUrl}/${encodeURIComponent('страница #1.html.js')}`)).text(), 'page');
  });

  it('supports HEAD and rejects other methods, also for cached URLs', async () => {
    writeFixture(path.join(srcDir, 'data.json'), '{"a":1}');
    await startServer();

    let head = await fetch(`${baseUrl}/data.json`, {
      method: 'HEAD',
    });
    assert.equal(head.status, 200);
    assert.match(head.headers.get('content-type'), /^application\/json/);
    assert.equal(await head.text(), '');
    assert.equal(await (await fetch(`${baseUrl}/data.json`)).text(), '{"a":1}');

    let post = await fetch(`${baseUrl}/data.json`, {
      method: 'POST',
    });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, HEAD, OPTIONS');
  });

  it('turns the cache off through createServer options', async () => {
    await startServer({
      cache: false,
    });

    assert.equal(CFG.dynamic.cache.inMemory, false);
  });

  it('listens on the loopback address unless a host is set', async () => {
    await startServer();
    assert.equal(/** @type {net.AddressInfo} */ (server.address()).address, '127.0.0.1');
    await new Promise((resolve) => server.close(resolve));

    await startServer({
      host: '0.0.0.0',
    });
    assert.equal(/** @type {net.AddressInfo} */ (server.address()).address, '0.0.0.0');
  });

  it('accepts listen options as the port and an absolute baseDir', async () => {
    writeFixture(path.join(srcDir, 'data.json'), '{}');
    CFG.dynamic.baseDir = srcDir + '/';
    await startServer({
      port: {
        host: '127.0.0.1',
        port: 0,
      },
    });

    assert.equal((await requestRawPath('/data.json')).status, 200);
    assert.equal((await requestRawPath('/../package.json')).status, 404);
  });

  it('serves fonts, text, and feeds, and keeps routes with such names', async () => {
    writeFixture(path.join(srcDir, 'robots.txt'), 'User-agent: *');
    writeFixture(path.join(srcDir, 'fonts/a.woff2'), Buffer.from([0, 255]));
    writeFixture(path.join(srcDir, 'llms.txt.js'), `export default 'generated';\n`);
    writeFixture(path.join(srcDir, 'feed.html.js'), `export default '<h1>feed</h1>';\n`);
    writeFixture(path.join(srcDir, 'routes.js'), `export default { '/feed.xml/': '${relPath(srcDir)}/feed.html.js' };\n`);
    CFG.dynamic.routes = relPath(path.join(srcDir, 'routes.js'));
    await startServer();

    for (let [urlPath, status, type, body] of [
      ['/robots.txt', 200, 'text/plain; charset=utf-8', 'User-agent: *'],
      ['/llms.txt.js', 200, 'text/plain; charset=utf-8', 'generated'],
      ['/fonts/a.woff2', 200, 'font/woff2', null],
      ['/feed.xml', 200, 'text/html; charset=utf-8', '<h1>feed</h1>'],
      ['/missing.xml', 404, 'text/plain; charset=utf-8', '404'],
    ]) {
      let response = await fetch(baseUrl + urlPath);
      assert.equal(response.status, status, String(urlPath));
      assert.equal(response.headers.get('content-type'), type);
      let text = await response.text();
      if (body) assert.equal(text, body);
    }
  });

  it('shows the 404 page of the project with the 404 status', async () => {
    writeFixture(path.join(srcDir, 'home.html.js'), `export default '<h1>home</h1>';\n`);
    writeFixture(path.join(srcDir, '404.html.js'), `export default '<h1>not found: {[route]}</h1>';\n`);
    writeFixture(path.join(srcDir, 'routes.js'), `export default {
      '/': '${relPath(srcDir)}/home.html.js',
      '/closed/': '${relPath(srcDir)}/home.html.js',
      '/404/': '${relPath(srcDir)}/404.html.js',
    };\n`);
    CFG.dynamic.routes = relPath(path.join(srcDir, 'routes.js'));
    CFG.dynamic.getRouteFn = async (url) => url.startsWith('/closed') ? '/404/' : '';
    CFG.dynamic.getDataFn = async (route) => ({
      route,
    });
    await startServer();

    let page = '<h1>not found: /404/</h1>';
    for (let [urlPath, status, type, body] of [
      ['/', 200, 'text/html; charset=utf-8', '<h1>home</h1>'],
      ['/unknown', 404, 'text/html; charset=utf-8', page],
      ['/unknown/page/?a=1', 404, 'text/html; charset=utf-8', page],
      ['/closed/', 404, 'text/html; charset=utf-8', page],
      ['/closed/', 404, 'text/html; charset=utf-8', page],
      ['/404/', 404, 'text/html; charset=utf-8', page],
      ['/missing.js', 404, 'text/plain; charset=utf-8', '404'],
    ]) {
      let response = await fetch(baseUrl + urlPath);
      assert.equal(response.status, status, String(urlPath));
      assert.equal(response.headers.get('content-type'), type, String(urlPath));
      assert.equal(await response.text(), body, String(urlPath));
    }
  });

  it('keeps excluded addresses out of the cache in every spelling', async () => {
    writeFixture(path.join(srcDir, 'private.html.js'), `export default '{[user]}';\n`);
    writeFixture(path.join(srcDir, 'routes.js'), `export default {
      '/private/': '${relPath(srcDir)}/private.html.js',
      '/public/': '${relPath(srcDir)}/private.html.js',
    };\n`);
    CFG.dynamic.routes = relPath(path.join(srcDir, 'routes.js'));
    CFG.dynamic.cache.exclude = [
      '/private/',
      '/private.html.js',
    ];
    CFG.dynamic.getDataFn = async (route, url, headers) => ({
      user: String(headers['x-user']),
    });
    await startServer();

    let getUser = async (urlPath, user) => {
      let response = await fetch(baseUrl + urlPath, {
        headers: {
          'x-user': user,
        },
      });
      assert.equal(response.status, 200, urlPath);
      return response.text();
    };
    for (let urlPath of [
      '/private/',
      '/private',
      '/private/?a=1',
      '/private?a=1',
      '/private.html.js?a=1',
      '/%70rivate.html.js',
      '//private.html.js',
    ]) {
      assert.equal(await getUser(urlPath, 'first'), 'first', urlPath);
      assert.equal(await getUser(urlPath, 'second'), 'second', urlPath);
    }
    assert.equal(await getUser('/public/?a=1', 'first'), 'first');
    assert.equal(await getUser('/public/?a=1', 'second'), 'first');
  });

  it('reports a busy port in one message, also when it is busy on another address', async () => {
    for (let blockerHost of [
      '127.0.0.1',
      undefined,
    ]) {
      let blocker = net.createServer().listen(0, blockerHost);
      await once(blocker, 'listening');
      let { port } = /** @type {net.AddressInfo} */ (blocker.address());
      writeFixture(path.join(tmpRoot, 'project.cfg.js'), `export default { dynamic: { port: ${port} } };\n`);

      let child = spawn(process.execPath, [SERVER_ENTRY], {
        cwd: tmpRoot,
        timeout: 5000,
      });
      let stderr = '';
      child.stderr.on('data', (data) => {
        stderr += data;
      });
      let [code] = await once(child, 'close');
      blocker.close();

      assert.equal(code, 1);
      assert.match(stderr, new RegExp(`Port ${port} is already in use`));
      assert.doesNotMatch(stderr, /\n\s+at /);
    }
  });
});
