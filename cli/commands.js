/**
 * @typedef {Object} Command
 * @property {String} summary
 * @property {String[]} options
 */

/** @type {Record<keyof cli_commands, Command>} */
export const COMMANDS = {
  serve: {
    summary: 'Start the server for dynamic pages',
    options: ['port'],
  },
  build: {
    summary: 'Build static files',
    options: ['output', 'verbose'],
  },
  'build-pdf': {
    summary: 'Build static files and PDFs',
    options: ['output', 'verbose'],
  },
  ssg: {
    summary: 'Rebuild static files on changes and preview them',
    options: ['output', 'verbose'],
  },
  'ssg-pdf': {
    summary: 'The same, with PDFs',
    options: ['output', 'verbose'],
  },
  scaffold: {
    summary: 'Create a project from the template',
    options: [],
  },
};

/**
 * @typedef {Object} Option
 * @property {'string' | 'boolean'} type
 * @property {String} summary
 * @property {String} [short]
 * @property {String} [value] Value name for the help
 * @property {String} [env] Variable that passes the value to the command
 */

/** @type {Record<string, Option>} */
export const OPTIONS = {
  port: {
    type: 'string',
    value: 'number',
    summary: 'Server port, 3000 by default',
    env: 'JSDA_PORT',
  },
  output: {
    type: 'string',
    value: 'folder',
    summary: 'Output folder, ./dist by default',
    env: 'JSDA_OUTPUT',
  },
  verbose: {
    type: 'boolean',
    summary: 'List every file of a large build',
    env: 'JSDA_VERBOSE',
  },
  help: {
    type: 'boolean',
    short: 'h',
    summary: 'Show this help',
  },
  version: {
    type: 'boolean',
    short: 'v',
    summary: 'Show the version number',
  },
};
