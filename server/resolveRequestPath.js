import fs from 'fs';
import path from 'path';

/**
 * @param {String} urlPath
 * @returns {String | null} null when the path is not valid percent-encoding
 */
export function decodePath(urlPath) {
  try {
    return decodeURIComponent(urlPath);
  } catch {
    return null;
  }
}

/**
 * @param {String} filePath
 * @returns {fs.Stats | null} null when the path does not exist or is not valid
 */
function getStats(filePath) {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
}

/**
 * @param {String} filePath
 * @returns {Boolean}
 */
export function isFile(filePath) {
  return Boolean(getStats(filePath)?.isFile());
}

/**
 * @param {String} filePath
 * @returns {Boolean}
 */
export function isDirectory(filePath) {
  return Boolean(getStats(filePath)?.isDirectory());
}

/**
 * Dotfiles stay private, except the public folder defined by RFC 8615.
 * @param {String} segment
 * @returns {Boolean}
 */
function isPrivateSegment(segment) {
  return segment.startsWith('.') && segment !== '.well-known';
}

/**
 * Maps a decoded URL path to a file path inside the base directory.
 * @param {String} urlPath
 * @param {String} baseDir
 * @returns {String | null} null when the path leaves the base directory or points to a dotfile
 */
export function resolveRequestPath(urlPath, baseDir) {
  let root = path.resolve(baseDir);
  let relPath = path.relative(root, path.join(root, urlPath));
  if (path.isAbsolute(relPath)) return null;
  let segments = relPath.split(path.sep);
  if (segments.some(isPrivateSegment)) return null;
  return (baseDir.endsWith('/') ? baseDir : baseDir + '/') + segments.join('/');
}
