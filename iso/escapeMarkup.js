/**
 * Escapes text for HTML and XML content and attribute values in double quotes.
 * @param {String} value
 * @returns {String}
 */
export function escapeMarkup(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
