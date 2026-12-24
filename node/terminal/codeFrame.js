import fs from 'fs';
import { hasStyle, paint } from './theme.js';

const MAX_LINE_LENGTH = 100;
const LINES_BEFORE = 1;

/**
 * Shows the source line of an error with the failed part marked.
 * @param {import('../buildFailures.js').SourceLocation} location
 * @param {NodeJS.WriteStream} stream
 * @returns {String[]}
 */
export function codeFrame({ file, line, column, length }, stream) {
  let sourceLines = fs.readFileSync(file, 'utf8').replaceAll('\t', ' ').split(/\r?\n/);
  let errorText = sourceLines[line - 1];
  if (!errorText) return [];

  let numberWidth = String(line).length;
  let frame = sourceLines.slice(Math.max(0, line - 1 - LINES_BEFORE), line - 1).map((text, index, { length: count }) => {
    let lineNumber = String(line - count + index).padStart(numberWidth);
    return `   ${paint('dim', lineNumber, stream)}  ${text.slice(0, MAX_LINE_LENGTH)}`;
  });

  let lineNumber = paint('redBright', String(line), stream);
  if (!column) {
    return [
      ...frame,
      `   ${lineNumber}  ${errorText.slice(0, MAX_LINE_LENGTH)}`,
    ];
  }

  let offset = column > MAX_LINE_LENGTH ? column - MAX_LINE_LENGTH / 2 : 0;
  let start = column - 1 - offset;
  let visibleText = errorText.slice(offset, offset + MAX_LINE_LENGTH);
  let markLength = length || visibleText.slice(start).match(/^[\w$]+|^./)?.[0].length || 1;
  let marked = visibleText.slice(start, start + markLength);
  frame.push(`   ${lineNumber}  ${visibleText.slice(0, start)}${paint(['redBright', 'underline'], marked, stream)}${visibleText.slice(start + markLength)}`);
  if (!hasStyle(stream)) {
    frame.push(' '.repeat(3 + numberWidth + 2 + start) + '^'.repeat(Math.max(1, marked.length)));
  }
  return frame;
}
