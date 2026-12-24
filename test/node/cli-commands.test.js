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
      assert.ok(!stdout.includes('successful'));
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
      assert.match(stderr, /project\.cfg\.js/, command);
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
      assert.equal(stdout.match(/GET \/data\.json 200/g)?.length, 2);
    } finally {
      child.kill();
    }
  });

  it('previews the folder from --output in the watcher', async () => {
    let dir = createProject({
      'src/static/index.html.js': PAGE,
    });
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.symlinkSync(KIT_ROOT, path.join(dir, 'node_modules/jsda-kit'), 'dir');
    let child = spawn(process.execPath, [CLI, 'ssg', '--output', './public'], {
      cwd: dir,
      env: {
        ...CHILD_ENV,
        ...createFakeNpx(dir, 'echo "preview: $*"'),
      },
      timeout: 10000,
    });
    let stdout = '';
    for await (let data of child.stdout) {
      stdout += data;
      if (/preview: .*\n/.test(stdout)) {
        break;
      }
    }
    child.kill();

    assert.match(stdout, /preview: .*serve \.\/public /);
    assert.ok(fs.existsSync(path.join(dir, 'public/index.html')));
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
