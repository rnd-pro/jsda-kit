import { styleText } from 'node:util';
import CFG from '../cfg/CFG.js';

export class Log {

  /**
   * @param {String} msg
   */
  static print(msg) {
    if (CFG.log) {
      console.log(msg);
    }
  }

  /**
   * @param {[String, ...any]} args
   */
  static info(...args) {
    this.print(styleText(['white', 'bgBlue'], '> ' + args[0]) + ' ' + args.slice(1).join(' '));
  }

  /**
   * Errors go to stderr, also when logging is off.
   * @param {[String, ...any]} args
   */
  static err(...args) {
    let label = styleText(['white', 'bgRed', 'bold'], '❌ ' + args[0], {
      stream: process.stderr,
    });
    console.error(label + ' ' + args.slice(1).join(' '));
  }

  /**
   * @param {[String, ...any]} args
   */
  static warn(...args) {
    this.print(styleText(['black', 'bgYellow'], '⚠️ ' + args[0]) + ' ' + args.slice(1).join(' '));
  }

  /**
   * @param {[String, ...any]} args
   */
  static success(...args) {
    this.print(styleText(['black', 'bgGreen'], '> ' + args[0]) + ' ' + args.slice(1).join(' '));
  }

}
