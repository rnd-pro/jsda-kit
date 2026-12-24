import CFG from '../cfg/CFG.js';
import { tagLine } from './terminal/theme.js';

export class Log {

  /**
   * @param {String} tag
   * @param {import('./terminal/theme.js').TileColor} color
   * @param {any[]} args
   */
  static print(tag, color, args) {
    if (CFG.log) {
      console.log(tagLine(tag, color, args.join(' ')));
    }
  }

  /**
   * @param {[String, ...any]} args
   */
  static info(...args) {
    this.print('INFO', 'blue', args);
  }

  /**
   * Errors go to stderr, also when logging is off.
   * @param {[String, ...any]} args
   */
  static err(...args) {
    console.error(tagLine('FAIL', 'red', args.join(' '), process.stderr));
  }

  /**
   * @param {[String, ...any]} args
   */
  static warn(...args) {
    this.print('WARN', 'yellow', args);
  }

  /**
   * @param {[String, ...any]} args
   */
  static success(...args) {
    this.print('DONE', 'green', args);
  }

}
