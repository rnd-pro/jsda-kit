import CFG from '../cfg/CFG.js';
import { formatTime, paint, tagLine } from '../node/terminal/theme.js';

const URL_WIDTH = 40;
const NOTE_WIDTH = 8;

/**
 * Server errors go to stderr, also when logging is off.
 * @param {import('http').IncomingMessage} req
 * @param {Number} code
 * @param {String} note How the response was made
 * @param {Number} duration
 */
export function logRequest(req, code, note, duration) {
  let isServerError = code >= 500;
  if (!CFG.log && !isServerError) return;
  let stream = isServerError ? process.stderr : process.stdout;
  let method = req.method === 'GET' ? '' : req.method + ' ';
  let line = tagLine(String(code), code < 400 ? 'green' : 'red', [
    (method + req.url).padEnd(URL_WIDTH),
    paint('dim', note.padEnd(NOTE_WIDTH), stream),
    formatTime(duration),
  ].join('  '), stream);
  isServerError ? console.error(line) : console.log(line);
}
