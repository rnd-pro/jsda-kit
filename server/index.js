import CFG from '../cfg/CFG.js';
import { createServer } from './JSDAServer.js';

createServer().on('error', (/** @type {NodeJS.ErrnoException} */ err) => {
  console.error(err.code === 'EADDRINUSE'
    ? `JSDA server: Port ${CFG.dynamic.port} is already in use. Set another "dynamic.port" in project.cfg.js.`
    : `JSDA server: ${err.message}`);
  process.exit(1);
});
