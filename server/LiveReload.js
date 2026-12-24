import { readFileSync } from 'fs';

const SCRIPT_PATH = '/.jsda/live-reload.js';
const EVENTS_PATH = '/.jsda/events';
const CLIENT_SCRIPT = readFileSync(new URL('./liveReloadClient.js', import.meta.url));

/**
 * Tells open preview pages to reload after a build. The paths start with a dot folder, which the preview never serves
 * from the output, so they cannot hide a file of the site.
 */
export class LiveReload {

  /** @type {Set<import('http').ServerResponse>} */
  #pages = new Set();
  #buildId = Date.now();

  /**
   * A separate file, because inline scripts do not run on pages with a strict Content Security Policy.
   */
  get scriptTag() {
    return `<script type="module" src="${SCRIPT_PATH}?build=${this.#buildId}"></script>`;
  }

  /**
   * @param {import('http').ServerResponse} res
   */
  #sendBuildId(res) {
    res.write(`data: ${this.#buildId}\n\n`);
  }

  /**
   * @param {String} urlPath
   * @param {import('http').ServerResponse} res
   * @returns {Boolean} true when the request was for live reload
   */
  handle(urlPath, res) {
    if (urlPath === SCRIPT_PATH) {
      res.setHeader('Content-Type', 'text/javascript');
      res.end(CLIENT_SCRIPT);
      return true;
    }
    if (urlPath === EVENTS_PATH) {
      res.setHeader('Content-Type', 'text/event-stream');
      this.#pages.add(res);
      res.on('close', () => this.#pages.delete(res));
      this.#sendBuildId(res);
      return true;
    }
    return false;
  }

  reload() {
    this.#buildId = Date.now();
    this.#pages.forEach((res) => this.#sendBuildId(res));
  }

}
