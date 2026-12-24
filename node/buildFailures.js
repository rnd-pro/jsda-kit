import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import esbuild from 'esbuild';

/**
 * @typedef {Object} SourceLocation
 * @property {String} file Path relative to the project root
 * @property {Number} line Starts from 1
 * @property {Number} [column] Starts from 1
 * @property {Number} [length]
 */

/**
 * @typedef {Object} BuildFailure
 * @property {String} source Entry path, or the build step that failed
 * @property {String} message
 * @property {SourceLocation} [location]
 */

const STACK_LOCATION = /(file:\/\/\S+?):(\d+)(?::(\d+))?(?=[\s)]|$)/g;

/**
 * esbuild counts columns in UTF-8 bytes.
 * @param {import('esbuild').Message} message
 * @returns {SourceLocation | undefined}
 */
export function getBundlerLocation({ location }) {
  if (!location) return undefined;
  let { file, line, column, length, lineText } = location;
  let lineBytes = Buffer.from(lineText);
  return {
    file,
    line,
    column: lineBytes.subarray(0, column).toString().length + 1,
    length: lineBytes.subarray(column, column + length).toString().length,
  };
}

/**
 * Finds the first project file in the stack.
 * @param {String} [stack]
 * @returns {SourceLocation | undefined}
 */
function getStackLocation(stack = '') {
  for (let [, url, line, column] of stack.matchAll(STACK_LOCATION)) {
    let file = path.relative(process.cwd(), fileURLToPath(url));
    let isProjectFile = !file.startsWith('..') && !file.split(path.sep).includes('node_modules');
    if (isProjectFile && fs.existsSync(file)) {
      return {
        file,
        line: Number(line),
        ...(column && {
          column: Number(column),
        }),
      };
    }
  }
  return undefined;
}

/**
 * Node reports syntax errors and missing imports of nested modules without their location, esbuild reports it.
 * @param {String} filePath
 * @returns {Promise<import('esbuild').Message | undefined>}
 */
async function findModuleError(filePath) {
  try {
    await esbuild.build({
      entryPoints: [filePath],
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      packages: 'external',
      logLevel: 'silent',
    });
  } catch (e) {
    return e.errors?.find((/** @type {import('esbuild').Message} */ message) => message.location);
  }
  return undefined;
}

/**
 * @param {any} error
 * @returns {Boolean}
 */
function isModuleError(error) {
  return error instanceof SyntaxError || error?.code === 'ERR_MODULE_NOT_FOUND';
}

/**
 * @param {String} source
 * @param {any} error
 * @returns {Promise<BuildFailure>}
 */
async function describeError(source, error) {
  if (error?.text) {
    return {
      source,
      message: error.text,
      location: getBundlerLocation(error),
    };
  }
  let origin = error?.cause ?? error;
  let moduleError = isModuleError(origin) ? await findModuleError(error.modulePath || source) : undefined;
  if (moduleError) {
    return {
      source,
      message: moduleError.text,
      location: getBundlerLocation(moduleError),
    };
  }
  return {
    source,
    message: String(error?.message || error).replaceAll(process.cwd() + path.sep, ''),
    location: getStackLocation(origin?.stack),
  };
}

/**
 * Bundler errors and strict SSR errors contain several errors, each becomes a failure.
 * @param {String} source
 * @param {any} error
 * @returns {Promise<BuildFailure[]>}
 */
export function describeFailures(source, error) {
  let errors = error?.errors?.length ? error.errors : [error];
  return Promise.all(errors.map((/** @type {any} */ item) => describeError(source, item)));
}
