import CFG, { isMinifyEnabled } from '../cfg/CFG.js';
import { cssMin } from './cssMin.js';
import { htmlMin } from './htmlMin.js';
import { svgMin } from './svgMin.js';

/** @type {Object<string, { option: 'html' | 'css' | 'svg', minify: (content: string) => string }>} */
const MINIFIERS = {
  'text/html': {
    option: 'html',
    minify: htmlMin,
  },
  'text/css': {
    option: 'css',
    minify: cssMin,
  },
  'image/svg+xml': {
    option: 'svg',
    minify: svgMin,
  },
};

/**
 * @template {String | ArrayBufferView} T
 * @param {T} content
 * @param {String} mimeType
 * @param {String[]} filePaths Checked against `minify.exclude`
 * @returns {T | String} The same content when its type has no minifier or minification is off
 */
export function minifyAsset(content, mimeType, filePaths) {
  let minifier = MINIFIERS[mimeType];
  if (!minifier || !isMinifyEnabled(CFG, minifier.option, filePaths)) return content;
  return minifier.minify(String(content));
}
