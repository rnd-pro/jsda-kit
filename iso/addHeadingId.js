// Letters and digits of any language stay in IDs.
const NOT_ID_CHARS = /[^\p{L}\p{Mn}\p{Mc}\p{Nd}_-]/gu;

// Latin letters with accents, combining accents, and emoji variation selectors were always dropped. IDs of existing
// headings are part of published links, so they have to stay the same.
const DROPPED_CHARS = /(?![a-z])\p{Script=Latin}|[\u0300-\u036F\uFE00-\uFE0F]/gu;

/**
 * @param {String} content Heading HTML
 * @returns {String} Empty when the heading has no letters or digits
 */
function getHeadingId(content) {
  return content
    .replace(/<[^>]*>/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(NOT_ID_CHARS, '')
    .replace(DROPPED_CHARS, '')
    .replace(/^-/, '');
}

/**
 * Adds IDs to headings without attributes. The first heading with some text gets the plain ID, repeated ones get
 * a number that no other heading uses.
 * @param {String} html
 * @returns {String}
 */
export default function addHeadingId(html) {
  let headingPattern = /<h([1-6])>(.*?)<\/h\1>/g;
  let plainIds = new Set([...html.matchAll(headingPattern)].map(([, , content]) => getHeadingId(content)));
  let usedIds = new Set();
  return html.replace(headingPattern, (heading, level, content) => {
    let plainId = getHeadingId(content);
    if (!plainId) return heading;
    let id = plainId;
    for (let i = 1; usedIds.has(id) || (id !== plainId && plainIds.has(id)); i++) {
      id = `${plainId}-${i}`;
    }
    usedIds.add(id);
    return `<h${level} id="${id}">${content}</h${level}>`;
  });
}

export { addHeadingId };
