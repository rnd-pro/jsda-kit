/**
 * @param {String} mimeType
 * @returns {Boolean}
 */
export function isTextMime(mimeType) {
  return mimeType.startsWith('text/') || mimeType === 'application/json' || mimeType === 'image/svg+xml';
}

/**
 * @param {String} mimeType
 * @returns {String} Header value, with the charset for text
 */
export function getContentType(mimeType) {
  return isTextMime(mimeType) ? mimeType + '; charset=utf-8' : mimeType;
}
