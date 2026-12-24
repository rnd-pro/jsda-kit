/**
 * Helpers for tests that run the CLI as a child process in temporary projects.
 */
import assert from 'node:assert/strict';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { once } from 'events';
import { fileURLToPath } from 'url';

const KIT_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const CLI = path.join(KIT_ROOT, 'cli/index.js');
export const CHILD_ENV = {
  ...process.env,
  NO_COLOR: '1',
  FORCE_COLOR: undefined,
  NODE_TEST_CONTEXT: undefined,
};

let tmpRoot;

export function createTmpRoot() {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jsda-cli-'));
}

export function removeTmpRoot() {
  fs.rmSync(tmpRoot, {
    recursive: true,
    force: true,
  });
}

/**
 * @param {Object<string, string>} files
 * @returns {String} Project folder
 */
export function createProject(files) {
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
export function runCli(cwd, args, env = {}) {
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
export function startWatcher(cwd, args = [], env = {}) {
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
export function createFakeNpx(dir, script) {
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
export async function getFreePort() {
  let server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  let { port } = /** @type {net.AddressInfo} */ (server.address());
  server.close();
  await once(server, 'close');
  return port;
}

export const PAGE = `export default '<h1>ok</h1>';\n`;
