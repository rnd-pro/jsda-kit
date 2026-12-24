import CFG, { assertConfig } from '../cfg/CFG.js';
import { createServer } from './JSDAServer.js';

assertConfig();

createServer().on('error', (/** @type {NodeJS.ErrnoException} */ err) => {
  console.error(err.code === 'EADDRINUSE'
    ? `JSDA server: Port ${CFG.dynamic.port} is already in use. Choose another one: jsda serve --port ${CFG.dynamic.port + 1}`
    : `JSDA server: ${err.message}`);
  process.exit(1);
});
