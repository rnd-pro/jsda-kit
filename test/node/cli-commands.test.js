import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { once } from 'events';
import { fileURLToPath } from 'url';

const KIT_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(KIT_ROOT, 'cli/index.js');
const CHILD_ENV = {
  ...process.env,
  NO_COLOR: '1',
  FORCE_COLOR: undefined,
  NODE_TEST_CONTEXT: undefined,
};

let tmpRoot;

/**
 * @param {Object<string, string>} files
 * @returns {String} Project folder
 */
function createProject(files) {
  let dir = fs.mkdtempSync(path.join(tmpRoot, 'project-'));
  for (let [name, content] of Object.entries({
    'package.json': '{"type":"module"}',
    ...files,
  })) {
    let filePath = path.join(dir, name);
    fs.mkdirSync(path.dirname(filePath), {
      recursive: true,
    });
    fs.writeFileSync(filePath, content);
  }
  return dir;
}

/**
 * @param {String} cwd
 * @param {String[]} args
 * @param {Object<string, string>} [env]
 * @returns {Promise<{ code: Number, stdout: String, stderr: String }>}
 */
function runCli(cwd, args, env = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], {
      cwd,
      env: {
        ...CHILD_ENV,
        ...env,
      },
      timeout: 15000,
    }, (error, stdout, stderr) => {
      resolve({
        code: error ? Number(error.code) : 0,
        stdout,
        stderr,
      });
    });
  });
}

/**
 * @param {String} cwd
 * @param {String[]} [args]
 * @param {Object<string, string>} [env]
 */
function startWatcher(cwd, args = [], env = {}) {
  let child = spawn(process.execPath, [CLI, 'ssg', ...args], {
    cwd,
    env: {
      ...CHILD_ENV,
      ...env,
    },
    timeout: 10000,
  });
  let watcher = {
    stdout: '',
    stderr: '',

    /**
     * @param {RegExp} pattern
     * @returns {Promise<RegExpMatchArray>}
     */
    async waitFor(pattern) {
      while (!pattern.test(watcher.stdout)) {
        await once(child.stdout, 'data', {
          signal: AbortSignal.timeout(5000),
        }).catch(() => assert.fail(`No ${pattern} in:\n${watcher.stdout}${watcher.stderr}`));
      }
      return watcher.stdout.match(pattern);
    },

    async stop() {
      let closed = once(child, 'close');
      child.kill();
      await closed;
    },
  };
  child.stdout.on('data', (data) => {
    watcher.stdout += data;
  });
  child.stderr.on('data', (data) => {
    watcher.stderr += data;
  });
  return watcher;
}

/**
 * Puts a replacement for `npx` first in PATH, so commands do not use the network.
 * @param {String} dir
 * @param {String} script
 * @returns {{ PATH: String }}
 */
function createFakeNpx(dir, script) {
  let binDir = path.join(dir, 'bin');
  fs.mkdirSync(binDir);
  fs.writeFileSync(path.join(binDir, 'npx'), `#!/bin/sh\n${script}\n`, {
    mode: 0o755,
  });
  return {
    PATH: binDir + path.delimiter + process.env.PATH,
  };
}

/** @returns {Promise<Number>} */
async function getFreePort() {
  let server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  let { port } = /** @type {net.AddressInfo} */ (server.address());
  server.close();
  await once(server, 'close');
  return port;
}

const PAGE = `export default '<h1>ok</h1>';\n`;

describe('jsda commands', {
  concurrency: 4,
}, () => {
  before(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jsda-cli-'));
  });

  after(() => {
    fs.rmSync(tmpRoot, {
      recursive: true,
      force: true,
    });
  });

  for (let args of [
    ['--output=./public'],
    ['--output', './public'],
  ]) {
    it(`builds into the folder from ${args.join(' ')}`, async () => {
      let dir = createProject({
        'src/static/index.html.js': PAGE,
      });
      let { code } = await runCli(dir, ['build', ...args]);

      assert.equal(code, 0);
      assert.ok(fs.existsSync(path.join(dir, 'public/index.html')));
      assert.ok(!fs.existsSync(path.join(dir, 'dist')));
    });
  }

  for (let workers of [0, 2]) {
    it(`fails the build and lists every broken entry with ${workers} workers`, async () => {
      let dir = createProject({
        'project.cfg.js': `export default { static: { workers: ${workers} } };\n`,
        'src/static/index.html.js': PAGE,
        'src/static/throws/index.html.js': `throw new Error('page boom');\n`,
        'src/static/missing/index.html.js': `import './gone.js';\nexport default '';\n`,
        'src/static/no-output/index.html.js': 'export let title = 1;\n',
        'src/static/script/index.js': `import './gone.js';\n`,
      });
      let { code, stdout, stderr } = await runCli(dir, ['build']);

      assert.equal(code, 1);
      assert.match(stderr, /page boom/);
      for (let source of ['throws/index.html.js', 'missing/index.html.js', 'no-output/index.html.js', 'script/index.js']) {
        assert.ok(stderr.includes('src/static/' + source), source);
      }
      assert.ok(!stdout.includes('DONE'));
      assert.ok(fs.existsSync(path.join(dir, 'dist/index.html')));
      assert.ok(!fs.existsSync(path.join(dir, 'dist/no-output/index.html')));
    });
  }

  it('fails the build when a component cannot be loaded for SSR', async () => {
    let dir = createProject({
      'project.cfg.js': `export default { ssr: { enabled: true, imports: ['./src/card.js', './src/gone.js'] } };\n`,
      'src/card.js': `throw new Error('card boom');\n`,
      'src/static/index.html.js': `export default '<x-card></x-card>';\n`,
      'src/static/other/index.html.js': `export default '<x-card></x-card>';\n`,
      'src/static/plain/index.html.js': PAGE,
    });
    let { code, stderr } = await runCli(dir, ['build']);

    assert.equal(code, 1);
    assert.match(stderr, /card boom/);
    assert.match(stderr, /gone\.js/);
    assert.ok(stderr.includes('src/static/index.html.js'));
    assert.ok(stderr.includes('src/static/other/index.html.js'));
    assert.ok(!stderr.includes('src/static/plain/index.html.js'));
  });

  it('stops every command when project.cfg.js is broken, but still shows help', async () => {
    let dir = createProject({
      'project.cfg.js': 'export default { static: { outputDir: "./custom" }, oops oops };\n',
      'src/static/index.html.js': PAGE,
    });
    for (let command of ['build', 'serve', 'ssg']) {
      let { code, stderr } = await runCli(dir, [command]);
      assert.equal(code, 1, command);
      assert.match(stderr, /FAIL {2}project\.cfg\.js:1:58\n/, command);
    }
    assert.ok(!fs.existsSync(path.join(dir, 'dist')));
    assert.equal((await runCli(dir, ['--help'])).code, 0);
  });

  it('reports a missing dependency of project.cfg.js', async () => {
    let dir = createProject({
      'project.cfg.js': `import './gone.js';\nexport default {};\n`,
      'src/static/index.html.js': PAGE,
    });
    let { code, stderr } = await runCli(dir, ['build']);

    assert.equal(code, 1);
    assert.match(stderr, /gone\.js/);
  });

  it('prints errors to stderr when logging is off', async () => {
    let dir = createProject({
      'project.cfg.js': 'export default { log: false };\n',
      'src/static/index.html.js': `throw new Error('page boom');\n`,
    });
    let { code, stdout, stderr } = await runCli(dir, ['build']);

    assert.equal(code, 1);
    assert.equal(stdout, '');
    assert.match(stderr, /page boom/);
  });

  it('lists failed entries when nothing was written for the sitemap', async () => {
    let dir = createProject({
      'project.cfg.js': `export default { sitemap: { enabled: true, baseUrl: 'https://example.com' } };\n`,
      'src/static/index.html.js': `throw new Error('page boom');\n`,
    });
    let { code, stderr } = await runCli(dir, ['build']);

    assert.equal(code, 1);
    assert.match(stderr, /page boom/);
  });

  it('shows where an entry failed', async () => {
    let dir = createProject({
      'project.cfg.js': `export default { ssr: { enabled: true, imports: ['./src/card.js'] } };\n`,
      'src/syntax.js': `export let a = 1;\nexport let привет = 'мир', b c;\n`,
      'src/runtime.js': `let menu;\nexport default menu.items.length;\n`,
      'src/card.js': `\n\nthrow new Error('card boom');\n`,
      'src/static/a/index.html.js': `import '../../syntax.js';\nexport default '';\n`,
      'src/static/b/index.html.js': `import '../../syntax.js';\nexport default '';\n`,
      'src/static/c/index.html.js': `import size from '../../runtime.js';\nexport default String(size);\n`,
      'src/static/d/index.html.js': `import './gone.js';\nexport default '';\n`,
      'src/static/e/index.html.js': `export default '<x-card></x-card>';\n`,
      'src/static/f/index.js': `import './gone.js';\n`,
    });
    let { stderr } = await runCli(dir, ['build']);

    for (let location of [
      'src/syntax.js:2:30',
      'src/runtime.js:2:21',
      'src/static/d/index.html.js:1:8',
      'src/card.js:3:7',
      'src/static/f/index.js:1:8',
    ]) {
      assert.equal(stderr.split(`FAIL  ${location}\n`).length, 2, location + '\n' + stderr);
    }
    assert.match(stderr, /export let привет = 'мир', b c;\n {35}\^\n/);
    assert.match(stderr, /Failed because of it:\n +src\/static\/a\/index\.html\.js\n +src\/static\/b\/index\.html\.js\n/);
    assert.match(stderr, /6 sources failed/);
  });

  it('prints plain text without a terminal and never moves the cursor there', async () => {
    let dir = createProject({
      'src/static/index.html.js': PAGE,
    });
    let plain = await runCli(dir, ['build']);
    assert.ok(!plain.stdout.includes('\x1b'));
    assert.match(plain.stdout, /^HTML {2}index\.html +11 B$/m);
    assert.match(plain.stdout, /^DONE {2}1 file, 11 B in /m);

    let colored = await runCli(dir, ['build'], {
      NO_COLOR: undefined,
      FORCE_COLOR: '1',
    });
    assert.ok(colored.stdout.includes('\x1b['));
    assert.ok(!colored.stdout.includes('\x1b[2K'));
  });

  it('lists every file of a large build only with --verbose', async () => {
    let dir = createProject(Object.fromEntries(Array.from({ length: 31 }, (_, index) => [
      `src/static/page-${index}/index.html.js`,
      PAGE,
    ])));
    let short = await runCli(dir, ['build']);
    assert.match(short.stdout, /^HTML {2}31 files /m);
    assert.equal(short.stdout.match(/page-\d+/g).length, 5);

    let verbose = await runCli(dir, ['build', '--verbose']);
    assert.equal(verbose.stdout.match(/page-\d+/g).length, 31);
  });

  for (let workers of [0, 2]) {
    it(`prints repeated warnings once with ${workers} workers`, async () => {
      let page = `console.warn('Old API');\nexport default '';\n`;
      let dir = createProject({
        'project.cfg.js': `export default { static: { workers: ${workers} } };\n`,
        'src/static/a/index.html.js': page,
        'src/static/b/index.html.js': page,
        'src/static/c/index.html.js': page,
      });
      let { stdout, stderr } = await runCli(dir, ['build']);

      assert.match(stdout, /^WARN {2}Old API {2}3 times$/m);
      assert.equal(stderr, '');
    });
  }

  it('serves on the port from --port and logs repeated requests', async () => {
    let port = await getFreePort();
    let dir = createProject({
      'project.cfg.js': `export default { dynamic: { port: ${await getFreePort()} } };\n`,
      'src/data.json': '{}',
    });
    let child = spawn(process.execPath, [CLI, 'serve', '--port', String(port)], {
      cwd: dir,
      env: CHILD_ENV,
      timeout: 10000,
    });
    try {
      let stdout = '';
      child.stdout.on('data', (data) => {
        stdout += data;
      });
      await once(child.stdout, 'data');
      assert.ok(stdout.includes(`http://localhost:${port}`), stdout);

      for (let i = 0; i < 2; i++) {
        await (await fetch(`http://127.0.0.1:${port}/data.json`)).text();
      }
      let closed = once(child, 'close');
      child.kill();
      await closed;
      assert.match(stdout, /^200 +\/data\.json +file .*\n200 +\/data\.json +cached /m);
    } finally {
      child.kill();
    }
  });

  it('rebuilds on changes, reports it in one line, and reloads the preview without other packages', async () => {
    let dir = createProject({
      'src/static/index.html.js': PAGE,
    });
    let watcher = startWatcher(dir, ['--output', './public site'], {
      PATH: '',
    });
    try {
      let [, url] = await watcher.waitFor(/Preview: (http:\/\/localhost:\d+)\n/);
      let page = await (await fetch(url)).text();
      assert.match(page, /live-reload\.js/);
      let events = await fetch(url + '/.jsda/events');
      let reader = events.body.pipeThrough(new TextDecoderStream()).getReader();
      let firstBuild = await reader.read();

      fs.writeFileSync(path.join(dir, 'src/static/index.html.js'), `export default '<h1>changed</h1>';\n`);
      await watcher.waitFor(/^DONE {2}src\/static\/index\.html\.js > 1 file, 16 B in /m);
      let secondBuild = await reader.read();
      assert.notEqual(secondBuild.value, firstBuild.value);
      assert.match(await (await fetch(url)).text(), /^<h1>changed<\/h1><script/);
      assert.equal(fs.readFileSync(path.join(dir, 'public site/index.html'), 'utf8'), '<h1>changed</h1>');
      await reader.cancel();
    } finally {
      await watcher.stop();
    }
  });

  it('replaces a running build without reporting it as failed', async () => {
    for (let slowPage of [
      // Puppeteer handles the signal the same way: the build goes on and fails.
      `process.on('SIGTERM', () => fail(new Error('Connection closed.')));
       let fail;
       export default () => new Promise((resolve, reject) => {
         fail = reject;
         console.log('started');
         setTimeout(resolve, 9000);
       });`,
      `export default () => {
         console.log('started');
         while (true) {}
       };`,
    ]) {
      let dir = createProject({
        'src/static/index.html.js': slowPage,
      });
      let watcher = startWatcher(dir);
      try {
        await watcher.waitFor(/started/);
        fs.writeFileSync(path.join(dir, 'src/static/index.html.js'), `export default '<h1>changed</h1>';\n`);
        await watcher.waitFor(/^DONE .*index\.html\.js > 1 file/m);
        await watcher.waitFor(/Preview:/);
        assert.equal(watcher.stderr, '');
      } finally {
        await watcher.stop();
      }
    }
  });

  it('exits with an error for wrong usage', async () => {
    let dir = createProject({});
    let unknownCommand = await runCli(dir, ['biuld']);
    assert.equal(unknownCommand.code, 1);
    assert.match(unknownCommand.stderr, /biuld.*build/s);

    let unknownOption = await runCli(dir, ['build', '--outptu=./public']);
    assert.equal(unknownOption.code, 1);
    assert.match(unknownOption.stderr, /--outptu.*--output/s);
  });

  it('exits with an error when the template cannot be fetched', async () => {
    let dir = createProject({});
    let { code, stderr } = await runCli(dir, ['scaffold'], createFakeNpx(dir, 'exit 1'));

    assert.equal(code, 1);
    assert.match(stderr, /Failed to scaffold/);
    assert.ok(!fs.existsSync(path.join(dir, 'secrets')));
  });
});
