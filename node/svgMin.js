// Spaces between tags are visible inside text, and CDATA can contain anything.
const SPACE_SENSITIVE = /<(text|foreignObject|script)\b|xml:space|<!\[CDATA\[/;

/**
 * Removes comments and spaces between tags. SVG is case-sensitive XML, so HTML minifiers would break it.
 * @param {String} svg
 * @returns {String}
 */
export function svgMin(svg) {
  if (SPACE_SENSITIVE.test(svg)) return svg;
  return svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><')
    .trim();
}
