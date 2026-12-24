import { Worker } from 'node:worker_threads';
import CFG from '../cfg/CFG.js';

const WORKER_URL = new URL('./entryWorker.js', import.meta.url);

/**
 * Workers inherit Node flags by default. --input-type applies only to inline main code and
 * makes worker startup fail, so it is dropped; otherwise the default inheritance is kept,
 * because it also skips process-wide flags that an explicit list would reject.
 * @returns {String[] | undefined}
 */
function getWorkerExecArgv() {
  let isInputType = (/** @type {String} */ arg) => arg.startsWith('--input-type');
  return process.execArgv.some(isInputType)
    ? process.execArgv.filter((arg) => !isInputType(arg))
    : undefined;
}

/**
 * @param {String[]} entryPaths
 * @param {Object} cfg
 * @param {Worker[]} workers
 * @param {() => void} onEntryDone
 * @returns {Promise<import('./build.js').BuildResult>}
 */
function runWorker(entryPaths, cfg, workers, onEntryDone) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(WORKER_URL, {
        execArgv: getWorkerExecArgv(),
        workerData: {
          entryPaths,
          cfg,
        },
      });
    } catch (e) {
      reject(e?.name === 'DataCloneError'
        ? new Error('static.workers needs configuration values that can be copied to worker threads (functions are allowed only in "dynamic"): ' + e.message)
        : e);
      return;
    }
    workers.push(worker);
    worker.on('message', ({ result }) => {
      result ? resolve(result) : onEntryDone();
    });
    worker.once('error', reject);
    worker.once('exit', (code) => {
      reject(new Error('JSDA entry worker stopped before finishing, exit code ' + code));
    });
  });
}

/**
 * Builds entries in worker threads. Each worker gets the current configuration, including
 * programmatic changes, except `dynamic`, which it loads from project.cfg.js.
 * Entries of one group stay in one worker, so groups that share an output path
 * report their conflict as a single-thread build does.
 *
 * @param {String[][]} entryGroups
 * @param {Number} workerCount
 * @param {() => void} onEntryDone
 * @returns {Promise<import('./build.js').BuildResult[]>} One result per worker
 */
export async function buildEntriesInWorkers(entryGroups, workerCount, onEntryDone) {
  /** @type {String[][]} */
  let chunks = Array.from({ length: workerCount }, () => []);
  entryGroups.forEach((group, index) => {
    chunks[index % workerCount].push(...group);
  });
  let { dynamic, ...cfg } = CFG;
  /** @type {Worker[]} */
  let workers = [];
  try {
    return await Promise.all(chunks
      .filter((entryPaths) => entryPaths.length)
      .map((entryPaths) => runWorker(entryPaths, cfg, workers, onEntryDone)));
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
}
