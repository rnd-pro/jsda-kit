import CFG, { assertConfig } from '../cfg/CFG.js';
import { Log } from '../node/Log.js';
import { createServer } from './JSDAServer.js';

assertConfig();

createServer().on('error', (/** @type {NodeJS.ErrnoException} */ err) => {
  Log.err(err.code === 'EADDRINUSE'
    ? `Port ${CFG.dynamic.port} is already in use. Choose another one: jsda serve --port ${CFG.dynamic.port + 1}`
    : err.message);
  process.exit(1);
});
