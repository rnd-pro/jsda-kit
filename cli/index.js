#!/usr/bin/env node

import { readFileSync } from 'fs';
import { tagLine } from '../node/terminal/theme.js';
import { OPTIONS } from './commands.js';
import { getHelp } from './help.js';
import { parseArgs } from './parseArgs.js';

let pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8'));

// Command modules read the configuration when they load, so they are imported only after the options are applied.
/** @type {Record<keyof cli_commands, () => Promise<void>>} */
const CMD_MAP = {

  ssg: async () => {
    await import('../node/watch.js');
  },

  'ssg-pdf': async () => {
    process.env.JSDA_PDF = '1';
    await import('../node/watch.js');
  },

  serve: async () => {
    await import('../server/start.js');
  },

  build: async () => {
    await import('../node/ci.js');
  },

  'build-pdf': async () => {
    process.env.JSDA_PDF = '1';
    await import('../node/ci.js');
  },

  scaffold: async () => {
    let { scaffold } = await import('./scaffold.js');
    scaffold();
  },

};

/**
 * @param {String} command
 * @param {Object<string, string | boolean>} flags
 */
async function run(command, flags) {
  if (flags.version) {
    console.log(pkg.version);
    return;
  }
  if (flags.help || !command) {
    console.log(getHelp(pkg.version));
    return;
  }
  for (let [name, value] of Object.entries(flags)) {
    process.env[OPTIONS[name].env] = String(value);
  }
  await CMD_MAP[command]();
}

/**
 * @param {String[]} argv
 */
function readArgs(argv) {
  try {
    return parseArgs(argv);
  } catch (e) {
    console.error(tagLine('FAIL', 'red', e.message.replaceAll('\n', '\n   '), process.stderr));
    process.exit(1);
  }
}

let { command, flags } = readArgs(process.argv.slice(2));

try {
  await run(command, flags);
} catch (e) {
  let { printError } = await import('../node/terminal/printError.js');
  await printError(e);
  process.exit(1);
}
