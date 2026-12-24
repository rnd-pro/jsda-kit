import { test, expect } from '@playwright/test';
import fs from 'fs';

test('IDB returns stored falsy values, and null only for missing keys', async ({ page }) => {
  let files = {
    '/': ['text/html', '<h1>page</h1>'],
    '/IDB.js': ['text/javascript', fs.readFileSync(new URL('../../browser/IDB.js', import.meta.url), 'utf8')],
  };
  await page.route('http://localhost/**', (route) => {
    let [contentType, body] = files[new URL(route.request().url()).pathname];
    return route.fulfill({
      contentType,
      body,
    });
  });
  await page.goto('http://localhost/');
  let result = await page.evaluate(async () => {
    let modulePath = '/IDB.js';
    let { IDB } = await import(modulePath);
    let db = IDB.open('falsy-values');
    let stored = [];
    for (let value of [0, false, '', 'text']) {
      await db.write('key', value);
      stored.push(await db.read('key'));
    }
    let notified = new Promise((resolve) => {
      db.subscribe('key', resolve);
    });
    await db.write('key', 0);
    return {
      stored,
      notified: await notified,
      missing: await db.read('missing'),
    };
  });
  expect(result).toEqual({
    stored: [0, false, '', 'text'],
    notified: 0,
    missing: null,
  });
});
