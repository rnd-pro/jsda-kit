import { test, expect } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { once } from 'events';
import { createPreviewServer } from '../../server/previewServer.js';

const CSP = '<meta http-equiv="Content-Security-Policy" content="script-src \'self\'">';

let root;
let url;
/** @type {ReturnType<typeof createPreviewServer>} */
let preview;

/**
 * @param {String} text
 */
function writePage(text) {
  fs.writeFileSync(path.join(root, 'index.html'), `<!doctype html>${CSP}<h1>${text}</h1>`);
}

test.beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'jsda-live-reload-'));
  writePage('first');
  preview = createPreviewServer({
    root,
    host: '127.0.0.1',
    port: 0,
  });
  await once(preview.server, 'listening');
  url = `http://127.0.0.1:${/** @type {import('net').AddressInfo} */ (preview.server.address()).port}/`;
});

test.afterEach(() => {
  preview.server.close();
  preview.server.closeAllConnections();
  fs.rmSync(root, {
    recursive: true,
    force: true,
  });
});

test('reloads an open page after every build', async ({ page }) => {
  await page.goto(url);
  for (let text of [
    'second',
    'third',
  ]) {
    let connected = page.waitForResponse(/\/\.jsda\/events$/);
    writePage(text);
    preview.reload();
    await expect(page.locator('h1')).toHaveText(text);
    await connected;
  }
});

test('does not loop when a page of an older build comes from a cache', async ({ page }) => {
  let loads = 0;
  let oldPage = '<h1>old</h1><script type="module" src="/.jsda/live-reload.js?build=1"></script>';
  await page.route(url, (route) => {
    loads++;
    return route.fulfill({
      contentType: 'text/html',
      body: oldPage,
    });
  });
  await page.goto(url);
  await expect.poll(() => loads).toBe(2);
  await page.waitForTimeout(500);
  expect(loads).toBe(2);
});
