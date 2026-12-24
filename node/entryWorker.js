import { parentPort, workerData } from 'node:worker_threads';
import CFG from '../cfg/CFG.js';
import { buildEntries } from './build.js';

Object.assign(CFG, workerData.cfg);

parentPort.postMessage(await buildEntries(workerData.entryPaths));
