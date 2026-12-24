const ERASE_LINE = '\r\x1b[2K';
const MIN_REDRAW_MS = 40;

/**
 * One status line at the bottom of an interactive terminal. While it is shown, other output erases it first,
 * so messages from project code stay readable.
 */
export class LiveLine {

  #isShown = false;
  #lastDrawTime = 0;
  /** @type {(() => void) | null} */
  #restoreStreams = null;
  #stopOnExit = () => this.stop();

  start() {
    let streams = [
      process.stdout,
      process.stderr,
    ];
    let originalWrites = streams.map((stream) => stream.write);
    streams.forEach((stream, index) => {
      stream.write = /** @type {typeof stream.write} */ ((...args) => {
        this.#erase(originalWrites[0]);
        return Reflect.apply(originalWrites[index], stream, args);
      });
    });
    this.#restoreStreams = () => {
      this.#erase(originalWrites[0]);
      streams.forEach((stream, index) => {
        stream.write = originalWrites[index];
      });
    };
    process.once('exit', this.#stopOnExit);
  }

  /**
   * @param {typeof process.stdout.write} write
   */
  #erase(write) {
    if (!this.#isShown) return;
    this.#isShown = false;
    Reflect.apply(write, process.stdout, [ERASE_LINE]);
  }

  /**
   * @param {() => String} getText Called only when the line is drawn
   */
  update(getText) {
    if (!this.#restoreStreams || performance.now() - this.#lastDrawTime < MIN_REDRAW_MS) return;
    this.#lastDrawTime = performance.now();
    process.stdout.write(getText());
    this.#isShown = true;
  }

  stop() {
    this.#restoreStreams?.();
    this.#restoreStreams = null;
    process.off('exit', this.#stopOnExit);
  }

}
