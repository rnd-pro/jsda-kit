import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import { once } from 'events';
import CFG from '../../cfg/CFG.js';
import { createPreviewServer } from '../../server/previewServer.js';

const REQUEST_TIMEOUT_MS = 2000;
const SCRIPT_TAG = /<script type="module" src="(\/\.jsda\/live-reload\.js\?build=(\d+))"><\/script>$/;

let tmpRoot;
let root;
let baseUrl;
let originalLog;
/** @type {ReturnType<typeof createPreviewServer>} */
let preview;

/**
 * @param {String} name
 * @param {String | Buffer} content
 */
function writeOutput(name, content) {
  let filePath = path.join(root, name);
  fs.mkdirSync(path.dirname(filePath), {
    recursive: true,
  });
  fs.writeFileSync(filePath, content);
}

/**
 * @param {String} urlPath
 * @param {RequestInit} [options]
 * @returns {Promise<Response>}
 */
function request(urlPath, options = {}) {
  return fetch(baseUrl + urlPath, {
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ...options,
    headers: {
      'Sec-Fetch-Dest': 'document',
      ...options.headers,
    },
  });
}

/**
 * `fetch` resolves `..` segments before the request and sets its own Sec-Fetch headers.
 * @param {String} rawPath
 * @param {http.OutgoingHttpHeaders} [headers]
 * @returns {Promise<{ status: Number, body: String }>}
 */
async function requestRaw(rawPath, headers = {}) {
  let req = http.get({
    host: '127.0.0.1',
    port: new URL(baseUrl).port,
    path: rawPath,
    headers,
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
 * @param {ReturnType<typeof createPreviewServer>} target
 * @returns {Promise<Number>}
 */
async function getPort({ server }) {
  if (!server.listening) await once(server, 'listening');
  return /** @type {net.AddressInfo} */ (server.address()).port;
}

describe('Preview server', () => {
  before(async () => {
    originalLog = CFG.log;
    CFG.log = false;
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jsda-preview-'));
    root = path.join(tmpRoot, 'dist');
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(tmpRoot, 'private.txt'), 'private');
    writeOutput('index.html', '<h1>home</h1>');
    writeOutput('about/index.html', '<h1>about</h1>');
    writeOutput('contacts.html', '<h1>contacts</h1>');
    writeOutput('страница один.html', '<h1>one</h1>');
    writeOutput('.env', 'private');
    writeOutput('robots.txt', 'User-agent: *');
    writeOutput('sitemap.xml', '<urlset/>');
    writeOutput('fonts/a.woff2', Buffer.from([0, 255, 1, 254]));
    writeOutput('video.mp4', '0123456789');
    preview = createPreviewServer({
      root,
      host: '127.0.0.1',
      port: 0,
    });
    baseUrl = `http://127.0.0.1:${await getPort(preview)}`;
  });

  after(() => {
    preview.server.close();
    preview.server.closeAllConnections();
    CFG.log = originalLog;
    fs.rmSync(tmpRoot, {
      recursive: true,
      force: true,
    });
  });

  it('finds pages the way static hostings do', async () => {
    assert.match(await (await request('/')).text(), /^<h1>home<\/h1>/);
    assert.match(await (await request('/about/?a=1')).text(), /^<h1>about<\/h1>/);
    assert.match(await (await request('/contacts')).text(), /^<h1>contacts<\/h1>/);
    assert.match(await (await request(encodeURI('/страница один.html'))).text(), /^<h1>one<\/h1>/);

    let folder = await request('/about?a=1');
    assert.equal(folder.status, 301);
    assert.equal(new URL(folder.headers.get('location'), folder.url).href, baseUrl + '/about/?a=1');
  });

  it('sends content types for files that sites publish', async () => {
    for (let [urlPath, type] of Object.entries({
      '/': 'text/html; charset=utf-8',
      '/robots.txt': 'text/plain; charset=utf-8',
      '/sitemap.xml': 'application/xml',
      '/fonts/a.woff2': 'font/woff2',
      '/video.mp4': 'video/mp4',
    })) {
      let response = await request(urlPath);
      assert.equal(response.status, 200, urlPath);
      assert.equal(response.headers.get('content-type'), type);
    }
    let font = await request('/fonts/a.woff2');
    assert.deepEqual([...Buffer.from(await font.arrayBuffer())], [0, 255, 1, 254]);
  });

  it('does not serve dotfiles and files outside the output', async () => {
    for (let rawPath of [
      '/../private.txt',
      '/%2e%2e/private.txt',
      '/about/../../private.txt',
      '/.env',
      '/%00',
      '/%',
    ]) {
      let { status, body } = await requestRaw(rawPath);
      assert.equal(status, 404, rawPath);
      assert.doesNotMatch(body, /private/);
    }
  });

  it('sends byte ranges', async () => {
    for (let [range, status, body, contentRange] of [
      ['bytes=2-4', 206, '234', 'bytes 2-4/10'],
      ['bytes=7-', 206, '789', 'bytes 7-9/10'],
      ['bytes=-3', 206, '789', 'bytes 7-9/10'],
      ['bytes=5-99', 206, '56789', 'bytes 5-9/10'],
      ['bytes=10-', 416, '', 'bytes */10'],
      ['bytes=0-1,4-5', 200, '0123456789', null],
    ]) {
      let response = await request('/video.mp4', {
        headers: {
          Range: String(range),
        },
      });
      assert.equal(response.status, status, String(range));
      assert.equal(await response.text(), body);
      assert.equal(response.headers.get('content-range'), contentRange);
    }
  });

  it('supports HEAD and rejects other methods', async () => {
    let head = await request('/video.mp4', {
      method: 'HEAD',
    });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-length'), '10');
    let post = await request('/', {
      method: 'POST',
    });
    assert.equal(post.status, 405);
  });

  it('shows the 404 page of the site when there is one', async () => {
    let plain = await request('/missing/');
    assert.equal(plain.status, 404);
    assert.equal(await plain.text(), '404');

    writeOutput('404.html', '<h1>not found</h1>');
    let page = await request('/missing/');
    assert.equal(page.status, 404);
    assert.match(await page.text(), /^<h1>not found<\/h1>/);
    fs.rmSync(path.join(root, '404.html'));
  });

  it('adds the live reload script only to pages and never to files', async () => {
    let { body } = await requestRaw('/', {
      'Sec-Fetch-Dest': 'document',
    });
    let [, scriptUrl] = body.match(SCRIPT_TAG);
    let script = await request(scriptUrl);
    assert.equal(script.headers.get('content-type'), 'text/javascript');
    assert.match(await script.text(), /EventSource/);

    for (let destination of [
      'empty',
      'iframe',
    ]) {
      let fragment = await requestRaw('/', {
        'Sec-Fetch-Dest': destination,
      });
      assert.equal(fragment.body, '<h1>home</h1>');
    }
    assert.equal(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), '<h1>home</h1>');
  });

  it('sends the build ID on connection and after a reload', async () => {
    let getPageBuildId = async () => (await requestRaw('/')).body.match(SCRIPT_TAG)[2];
    let firstId = await getPageBuildId();
    let response = await fetch(baseUrl + '/.jsda/events', {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    let received = '';
    for await (let chunk of response.body.pipeThrough(new TextDecoderStream())) {
      let isFirst = !received;
      received += chunk;
      if (!isFirst) break;
      preview.reload();
    }
    let nextId = await getPageBuildId();
    assert.notEqual(nextId, firstId);
    assert.equal(received, `data: ${firstId}\n\ndata: ${nextId}\n\n`);
  });

  it('uses the next free port when the port is busy, also on another address', async () => {
    for (let blockerHost of [
      '127.0.0.1',
      undefined,
    ]) {
      let blocker = net.createServer().listen(0, blockerHost);
      await once(blocker, 'listening');
      let { port } = /** @type {net.AddressInfo} */ (blocker.address());
      let other = createPreviewServer({
        root,
        host: '127.0.0.1',
        port,
      });
      try {
        assert.ok(await getPort(other) > port);
      } finally {
        other.server.close();
        blocker.close();
      }
    }
  });
});
