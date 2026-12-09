import fs from 'fs';
import path from 'path';
import CFG from '../cfg/CFG.js';

/**
 * @param {String} filePath
 */
export function fmtPath(filePath) {
  if (filePath && !filePath.startsWith('.') && !path.isAbsolute(filePath)) {
    filePath = './' + filePath;
  }
  return filePath;
}

/**
 * @param {String} filePath
 * @returns {String}
 */
export function fileNameFromPath(filePath) {
  return filePath.split(/[\\/]/).pop() || '';
}

/**
 * @param {String} pattern
 * @returns {RegExp}
 */
export function globToRegExp(pattern) {
  let result = '';
  for (let i = 0; i < pattern.length; i++) {
    let char = pattern[i];
    if (char === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          result += '(?:.*/)?';
          i += 2;
        } else {
          result += '.*';
          i++;
        }
      } else {
        result += '[^/]*';
      }
    } else if (char === '?') {
      result += '[^/]';
    } else if ('\\^$+?.()|{}[]'.includes(char)) {
      result += '\\' + char;
    } else {
      result += char;
    }
  }
  return new RegExp('^' + result + '$');
}

/**
 * @param {String} filePath
 * @returns {String}
 */
export function relativeSourcePath(filePath) {
  return path.relative(
    path.resolve(String(CFG.static.sourceDir)),
    path.resolve(String(filePath)),
  ).split(path.sep).join('/');
}

/**
 * @param {String} pattern
 * @returns {String}
 */
function normalizeStaticPattern(pattern) {
  return String(pattern)
    .replaceAll('\\', '/')
    .replace(/^\.\//, '')
    .replace(/^\/+|\/+$/g, '');
}

/**
 * @param {String} relPath
 * @param {String} pattern
 * @returns {Boolean}
 */
function matchesStaticExcludePattern(relPath, pattern) {
  let normalizedPattern = normalizeStaticPattern(pattern);
  if (!normalizedPattern) return false;

  let pathParts = relPath.split('/');
  let patternRegex = globToRegExp(normalizedPattern);
  if (!normalizedPattern.includes('/')) {
    return pathParts.some((part) => patternRegex.test(part));
  }

  for (let i = 1; i <= pathParts.length; i++) {
    let candidate = pathParts.slice(0, i).join('/');
    if (patternRegex.test(candidate) || patternRegex.test(candidate + '/')) return true;
  }
  return false;
}

/**
 * @param {String} filePath
 * @returns {Boolean}
 */
function isInsideExcludeFolder(filePath) {
  let relPath = relativeSourcePath(filePath);
  let parts = relPath.split('/');
  let isDirectory = fs.existsSync(filePath) && fs.lstatSync(filePath).isDirectory();
  let directoryParts = isDirectory ? parts : parts.slice(0, -1);
  return directoryParts.some((segment) => segment.startsWith('exclude-'));
}

/**
 * @param {String} filePath
 * @returns {Boolean}
 */
export function isStaticExcluded(filePath) {
  if (isInsideExcludeFolder(filePath)) return true;
  let relPath = relativeSourcePath(filePath);
  return (CFG.static.exclude || []).some((pattern) => matchesStaticExcludePattern(relPath, pattern));
}

/**
 * @param {String} relPath
 * @returns {Boolean}
 */
function hasCopyPathSegment(relPath) {
  return relPath.split('/').some((segment) => segment.startsWith('copy-'));
}

/**
 * @param {String} filePath
 * @returns {Boolean}
 */
export function isInsideCopyFolder(filePath) {
  return hasCopyPathSegment(relativeSourcePath(filePath));
}
