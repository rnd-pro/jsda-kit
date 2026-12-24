import { LOGO_COLORS, brightColor, header, paint } from '../node/terminal/theme.js';
import { COMMANDS, OPTIONS } from './commands.js';

const NAME_WIDTH = 20;

const EXAMPLES = [
  'jsda serve --port 8080',
  'jsda build --output ./public',
];

/**
 * @param {String} version
 * @returns {String}
 */
export function getHelp(version) {
  let commands = Object.entries(COMMANDS).map(([name, { summary }], index) => {
    let color = brightColor(LOGO_COLORS[index % LOGO_COLORS.length]);
    return ` ${paint(color, '■')} ${paint('bold', name.padEnd(NAME_WIDTH))}${summary}`;
  });
  let options = Object.entries(OPTIONS).map(([name, { short, value, summary }]) => {
    let label = (short ? `-${short}, ` : '') + `--${name}` + (value ? ` <${value}>` : '');
    return `   ${label.padEnd(NAME_WIDTH)}${summary}`;
  });
  return [
    header(`Kit ${version}`, 'jsda <command> [options]'),
    ...commands,
    '',
    ...options,
    '',
    ...EXAMPLES.map((example) => `   ${paint('dim', example)}`),
    '',
  ].join('\n');
}
