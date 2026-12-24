import { test, expect } from '@playwright/test';
import fs from 'fs';

test('b64Src from jsda-kit/browser returns a valid data URL', async ({ page }) => {
  let files = {
    '/': ['text/html', '<h1>page</h1>'],
    '/b64Src.js': ['text/javascript', fs.readFileSync(new URL('../../browser/b64Src.js', import.meta.url), 'utf8')],
    '/a.svg': ['image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="7" height="5"/>'],
  };
  await page.route('http://kit.test/**', (route) => {
    let [contentType, body] = files[new URL(route.request().url()).pathname];
    return route.fulfill({
      contentType,
      body,
    });
  });
  await page.goto('http://kit.test/');
  let result = await page.evaluate(async () => {
    let modulePath = '/b64Src.js';
    let { b64Src } = await import(modulePath);
    let image = new Image();
    image.src = await b64Src('/a.svg', 'image/svg+xml');
    await image.decode();
    return {
      src: image.src,
      width: image.naturalWidth,
    };
  });
  expect(result.src).toMatch(/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/);
  expect(result.width).toBe(7);
});
