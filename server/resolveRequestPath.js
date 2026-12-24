import path from 'path';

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
