import { parseArgs as parseNodeArgs } from 'node:util';

/** @type {Record<keyof cli_commands, String[]>} */
const COMMAND_OPTIONS = {
  serve: ['port'],
  build: ['output'],
  'build-pdf': ['output'],
  ssg: ['output'],
  'ssg-pdf': ['output'],
  scaffold: [],
};

/** @type {import('node:util').ParseArgsOptionsConfig} */
const OPTIONS = {
  help: {
    type: 'boolean',
    short: 'h',
  },
  version: {
    type: 'boolean',
    short: 'v',
  },
  port: {
    type: 'string',
  },
  output: {
    type: 'string',
  },
};

const MAX_TYPO_DISTANCE = 2;

/**
 * Levenshtein distance between two words.
 * @param {String} a
 * @param {String} b
 * @returns {Number}
 */
function getEditDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      let above = row[j];
      row[j] = Math.min(above + 1, row[j - 1] + 1, diagonal + Number(a[i - 1] !== b[j - 1]));
      diagonal = above;
    }
  }
  return row[b.length];
}

/**
 * @param {String} word
 * @param {String[]} candidates
 * @param {String} [prefix]
 * @returns {String}
 */
function getSuggestion(word, candidates, prefix = '') {
  let [closest] = candidates
    .map((candidate) => ({
      candidate,
      distance: getEditDistance(word, candidate),
    }))
    .filter(({ distance }) => distance <= MAX_TYPO_DISTANCE)
    .sort((a, b) => a.distance - b.distance);
  return closest ? ` Did you mean "${prefix}${closest.candidate}"?` : '';
}

/**
 * @param {String} message
 */
function throwUsageError(message) {
  throw new Error(message + '\nRun "jsda --help" to see commands and options.');
}

/**
 * @param {String} name
 * @param {String | Boolean} value
 */
function checkOptionValue(name, value) {
  if (OPTIONS[name].type === 'string' && (typeof value !== 'string' || !value || value.startsWith('-'))) {
    throwUsageError(`Option "--${name}" needs a value.`);
  }
  if (name === 'port' && !(/^\d+$/.test(String(value)) && Number(value) <= 65535)) {
    throwUsageError(`Option "--port" needs a number from 0 to 65535, got "${value}".`);
  }
}

/**
 * Throws an error with a readable message for wrong usage.
 * @param {String[]} argv
 * @returns {{ command: String, flags: Object<string, string | boolean> }}
 */
export function parseArgs(argv) {
  let { values, positionals } = parseNodeArgs({
    args: argv,
    options: OPTIONS,
    allowPositionals: true,
    strict: false,
  });
  let flags = /** @type {Object<string, string | boolean>} */ ({ ...values });
  let [command = '', ...extra] = positionals;

  for (let [name, value] of Object.entries(flags)) {
    if (!OPTIONS[name]) {
      let prefix = name.length === 1 ? '-' : '--';
      throwUsageError(`Unknown option "${prefix}${name}".` + getSuggestion(name, Object.keys(OPTIONS), '--'));
    }
    checkOptionValue(name, value);
  }

  if (!command || flags.help || flags.version) {
    return {
      command,
      flags,
    };
  }

  if (!Object.hasOwn(COMMAND_OPTIONS, command)) {
    throwUsageError(`Unknown command "${command}".` + getSuggestion(command, Object.keys(COMMAND_OPTIONS)));
  }
  if (extra.length) {
    throwUsageError(`Unexpected argument "${extra[0]}".`);
  }
  for (let name of Object.keys(flags)) {
    if (!COMMAND_OPTIONS[command].includes(name)) {
      throwUsageError(`Command "${command}" does not support "--${name}".`);
    }
  }
  return {
    command,
    flags,
  };
}
