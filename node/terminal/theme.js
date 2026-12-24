import { styleText } from 'node:util';

/**
 * Terminal look of JSDA tools: the logo mark, solid tags, and bars. Colors are the standard terminal ones that match
 * the JSDA logo, so they follow the user's theme.
 * @typedef {'blue' | 'red' | 'green' | 'magenta' | 'yellow' | 'cyan' | 'white'} TileColor
 */

/** @type {TileColor[]} */
export const LOGO_COLORS = [
  'blue',
  'red',
  'green',
  'magenta',
];

const TAG_WIDTH = 4;

/**
 * @param {Parameters<typeof styleText>[0]} style
 * @param {String} text
 * @param {NodeJS.WriteStream} [stream]
 * @returns {String} Plain text when the stream or the environment does not support styles
 */
export function paint(style, text, stream = process.stdout) {
  return styleText(style, text, {
    stream,
  });
}

/**
 * @param {TileColor} color
 * @returns {Parameters<typeof styleText>[0]}
 */
export function brightColor(color) {
  return color === 'white' ? 'white' : `${color}Bright`;
}

/**
 * @param {NodeJS.WriteStream} [stream]
 * @returns {Boolean}
 */
export function hasStyle(stream = process.stdout) {
  return paint('bold', 'x', stream) !== 'x';
}

/**
 * A line that starts with a solid tag. Without styles the tag is plain text.
 * @param {String} tag
 * @param {TileColor} color
 * @param {String} text
 * @param {NodeJS.WriteStream} [stream]
 * @returns {String}
 */
export function tagLine(tag, color, text, stream = process.stdout) {
  let label = tag.padEnd(TAG_WIDTH);
  if (!hasStyle(stream)) return `${label}  ${text}`;
  /** @type {any} */
  let background = color === 'white' ? 'bgWhite' : `bg${color[0].toUpperCase()}${color.slice(1)}Bright`;
  return ` ${paint(['black', background], ` ${label} `, stream)} ${text}`;
}

/**
 * @param {String} title
 * @param {String} note
 * @returns {String}
 */
export function header(title, note) {
  if (!hasStyle()) return `JSDA ${title}  ${note}`;
  let [blue, red, green, magenta] = LOGO_COLORS.map(brightColor);
  return [
    '',
    ` ${paint(blue, '▟█')}${paint(red, '█▙')}  ${paint('bold', 'JSDA')} ${title}`,
    ` ${paint(green, '▜█')}${paint(magenta, '█▛')}  ${paint('dim', note)}`,
    '',
  ].join('\n');
}

/**
 * @param {Number} count
 * @returns {String}
 */
export function countFiles(count) {
  return `${count} ${count === 1 ? 'file' : 'files'}`;
}

/**
 * @param {Number} bytes
 * @returns {String}
 */
export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

/**
 * @param {Number} ms
 * @returns {String}
 */
export function formatTime(ms) {
  if (ms < 10) return `${ms.toFixed(1)} ms`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}
