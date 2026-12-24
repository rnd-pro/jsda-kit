import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { once } from 'events';
import CFG from '../../cfg/CFG.js';
import { createServer } from '../../server/JSDAServer.js';

let tmpRoot;
let originalCfg;
/** @type {import('http').Server} */
let server;
let port;

/**
 * @param {(request: Request) => any} getResponseFn
 */
async function startServer(getResponseFn) {
  CFG.dynamic.getResponseFn = getResponseFn;
  server = createServer({
    port: 0,
  });
  await once(server, 'listening');
  ({ port } = /** @type {import('net').AddressInfo} */ (server.address()));
}

/**
 * Unlike `fetch`, sends the path, the Host header and any method as is.
 * @param {String} rawPath
 * @param {import('http').RequestOptions} [options]
 * @param {String[]} [chunks]
 */
async function send(rawPath, options = {}, chunks = []) {
  let req = http.request({
    host: '127.0.0.1',
    port,
    path: rawPath,
    signal: AbortSignal.timeout(2000),
    ...options,
  });
  chunks.forEach((chunk) => req.write(chunk));
  req.end();
  let [res] = await once(req, 'response');
  let body = '';
  for await (let chunk of res) {
    body += chunk;
  }
  return {
    status: res.statusCode,
    headers: res.headers,
    body,
  };
}

describe('dynamic.getResponseFn', () => {
  beforeEach(() => {
    originalCfg = {
      dynamic: CFG.dynamic,
      log: CFG.log,
    };
    tmpRoot = fs.mkdtempSync(path.join(process.cwd(), 'tmp-jsda-response-'));
    fs.writeFileSync(path.join(tmpRoot, 'page.html.js'), `export default 'Page';\n`);
    CFG.log = false;
    CFG.dynamic = {
      ...CFG.dynamic,
      baseDir: './' + path.basename(tmpRoot) + '/',
      maxBodySize: 16,
    };
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    CFG.dynamic = originalCfg.dynamic;
    CFG.log = originalCfg.log;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('receives the request and sends the returned response', async () => {
    await startServer(async (request) => {
      let { id } = await request.json();
      return Response.json({
        id,
        method: request.method,
        url: request.url,
        cookie: request.headers.get('cookie'),
      }, {
        status: 201,
      });
    });
    let { status, headers, body } = await send('/api/tasks/?page=2', {
      method: 'PUT',
      headers: {
        Host: 'app.test',
        Cookie: 'session=1',
      },
    }, ['{"id":7}']);

    assert.equal(status, 201);
    assert.equal(headers['content-type'], 'application/json');
    assert.deepEqual(JSON.parse(body), {
      id: 7,
      method: 'PUT',
      url: 'http://app.test/api/tasks/?page=2',
      cookie: 'session=1',
    });
  });

  it('continues as usual when nothing is returned', async () => {
    await startServer(() => {});

    assert.equal((await send('/page.html.js')).body, 'Page');
    assert.equal((await send('/page.html.js', { method: 'POST' }, ['a=1'])).status, 405);
    assert.equal((await send('/page.html.js', { method: 'OPTIONS' })).headers['access-control-allow-origin'], '*');
    assert.equal((await send('*', { method: 'OPTIONS' })).status, 200);
    assert.equal((await send('/page.html.js', { method: 'TRACE' })).status, 405);
  });

  it('runs before the cache and the OPTIONS answer, and its responses are not cached', async () => {
    let count = 0;
    await startServer(({ method }) => {
      count++;
      return count === 1 ? undefined : new Response(method + count);
    });

    assert.equal((await send('/page.html.js')).body, 'Page');
    assert.equal((await send('/page.html.js')).body, 'GET2');
    assert.equal((await send('/page.html.js')).body, 'GET3');
    assert.equal((await send('/page.html.js', { method: 'OPTIONS' })).body, 'OPTIONS4');
  });

  it('keeps every cookie and sends no body for HEAD', async () => {
    await startServer(() => {
      let response = new Response('content');
      response.headers.append('Set-Cookie', 'a=1');
      response.headers.append('Set-Cookie', 'b=2');
      return response;
    });
    let { headers, body } = await send('/', { method: 'HEAD' });

    assert.deepEqual(headers['set-cookie'], ['a=1', 'b=2']);
    assert.notEqual(headers['content-length'], '0');
    assert.equal(body, '');
  });

  it('rejects a body over the limit without calling the hook', async () => {
    let calls = 0;
    await startServer(async (request) => {
      calls++;
      return new Response(await request.text());
    });
    let atLimit = 'x'.repeat(16);

    assert.equal((await send('/', { method: 'POST' }, [atLimit])).body, atLimit);
    // Chunked:
    assert.equal((await send('/', { method: 'POST' }, [atLimit, 'x'])).status, 413);
    assert.equal((await send('/', {
      method: 'POST',
      headers: {
        'Content-Length': 17,
      },
    }, [atLimit, 'x'])).status, 413);
    assert.equal(calls, 1);
  });

  it('takes the host only from the Host header', async () => {
    await startServer(({ url }) => new Response(new URL(url).host));

    assert.equal((await send('//evil.test/api/', { headers: { Host: 'app.test' } })).body, 'app.test');
    assert.equal((await send('/', { headers: { Host: 'not a host' } })).status, 400);
  });

  it('answers 500 when the hook fails or returns something else', async (t) => {
    let errors = [];
    t.mock.method(console, 'error', (...args) => errors.push(args.join(' ')));
    await startServer(({ url }) => {
      if (url.endsWith('/throw')) throw new Error('No storage');
      return 'text';
    });

    assert.equal((await send('/throw')).status, 500);
    assert.equal((await send('/text')).status, 500);
    assert.match(errors.join('\n'), /No storage[^]*must return a Response/);
  });
});
