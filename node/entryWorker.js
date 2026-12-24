import { parentPort, workerData } from 'node:worker_threads';
import CFG from '../cfg/CFG.js';
import { buildEntries } from './build.js';

Object.assign(CFG, workerData.cfg);

let result = await buildEntries(workerData.entryPaths, () => {
  parentPort.postMessage({
    entryDone: true,
  });
});

parentPort.postMessage({
  result,
});
