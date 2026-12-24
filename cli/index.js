#!/usr/bin/env node

import { readFileSync } from 'fs';
import { parseArgs } from './parseArgs.js';

let pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8'));

const HELP_TEXT = `
JSDA-Kit v${pkg.version} — JSDA Toolkit for modern Web

Usage: jsda <command> [options]

Commands:
  serve            Start the development server
  build            Build static assets for production
  build-pdf        Build static assets and PDF files for production
  ssg              Start SSG watcher (dev mode)
  ssg-pdf          Start SSG watcher with PDF generation enabled
  scaffold         Scaffold a new JSDA project

Options:
  -h, --help       Show this help message
  -v, --version    Show version number
  --port <number>  Port for the dev server (default: 3000)
  --output <dir>   Output directory for build (default: ./dist)

Examples:
  jsda serve --port 8080
  jsda build --output ./public
  jsda build-pdf --output ./public
  jsda scaffold
`.trim();

/** @type {Object<string, string>} */
const OPTION_ENV = {
  port: 'JSDA_PORT',
  output: 'JSDA_OUTPUT',
};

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
    await import('../server/index.js');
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
    console.log(HELP_TEXT);
    return;
  }
  for (let [name, value] of Object.entries(flags)) {
    process.env[OPTION_ENV[name]] = String(value);
  }
  await CMD_MAP[command]();
}

try {
  let { command, flags } = parseArgs(process.argv.slice(2));
  await run(command, flags);
} catch (e) {
  console.error('JSDA CLI: ' + e.message);
  process.exit(1);
}
