import { parentPort, workerData } from 'node:worker_threads';
import CFG from '../cfg/CFG.js';
import { buildEntries } from './build.js';

Object.assign(CFG, workerData.cfg);

try {
  parentPort.postMessage({
    writtenPaths: await buildEntries(workerData.entryPaths),
  });
} catch (e) {
  parentPort.postMessage({
    error: e.message,
  });
}
