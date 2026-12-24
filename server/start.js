import CFG, { assertConfig } from '../cfg/CFG.js';
import { Log } from '../node/Log.js';
import { createServer } from './JSDAServer.js';
import { isPortBusy } from './isPortBusy.js';

assertConfig();

let { port } = CFG.dynamic;

/**
 * @param {String} message
 */
function stop(message) {
  Log.err(message);
  process.exit(1);
}

/** Stops the command, because another program uses the port. */
function reportBusyPort() {
  stop(`Port ${port} is already in use. Choose another one: jsda serve --port ${port + 1}`);
}

if (await isPortBusy(port)) {
  reportBusyPort();
}

createServer().on('error', (/** @type {NodeJS.ErrnoException} */ err) => {
  err.code === 'EADDRINUSE' ? reportBusyPort() : stop(err.message);
});
