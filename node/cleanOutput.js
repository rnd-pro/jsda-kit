import fs from 'fs';
import path from 'path';
import CFG from '../cfg/CFG.js';

/**
 * @param {String} dirPath
 * @param {String} innerPath
 * @returns {Boolean} true also for the same folder
 */
function contains(dirPath, innerPath) {
  let [firstSegment] = path.relative(path.resolve(dirPath), path.resolve(innerPath)).split(path.sep);
  return firstSegment !== '..' && !path.isAbsolute(firstSegment);
}

/**
 * Stops the build before it starts when cleaning could delete project files.
 */
function assertCleanable() {
  let { outputDir, sourceDir } = CFG.static;
  if (contains(outputDir, '.') || contains(outputDir, sourceDir) || contains(sourceDir, outputDir)) {
    throw new Error(`static.clean needs an output folder that is separate from the project sources. Now it is ${outputDir}`);
  }
}

/**
 * @param {String} dirPath
 * @param {Map<String, Number>} changeTimes
 */
function readChangeTimes(dirPath, changeTimes) {
  for (let entry of fs.readdirSync(dirPath, {
    withFileTypes: true,
  })) {
    // An output folder can be a Git checkout.
    if (entry.name.startsWith('.')) continue;
    let entryPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      readChangeTimes(entryPath, changeTimes);
    } else {
      changeTimes.set(entryPath, fs.lstatSync(entryPath).ctimeMs);
    }
  }
}

/**
 * Remembers the files of earlier builds. Call it before the build writes anything.
 * @returns {Map<String, Number>} Change times by absolute path, empty when `static.clean` is off
 */
export function readEarlierFiles() {
  /** @type {Map<String, Number>} */
  let changeTimes = new Map();
  if (!CFG.static.clean) return changeTimes;
  assertCleanable();
  let outputDir = path.resolve(CFG.static.outputDir);
  if (fs.existsSync(outputDir)) {
    readChangeTimes(outputDir, changeTimes);
  }
  return changeTimes;
}

/**
 * Deletes earlier files that nothing has written again. Files that project code writes itself stay this way too.
 * @param {Map<String, Number>} earlierFiles
 * @param {String[]} keptPaths
 * @returns {Number} Count of deleted files
 */
export function deleteStaleFiles(earlierFiles, keptPaths) {
  let kept = new Set(keptPaths.map((filePath) => path.resolve(filePath)));
  let outputDir = path.resolve(CFG.static.outputDir);
  let deletedCount = 0;
  for (let [filePath, changeTime] of earlierFiles) {
    let stats = fs.lstatSync(filePath, {
      throwIfNoEntry: false,
    });
    if (kept.has(filePath) || stats?.ctimeMs !== changeTime) continue;
    fs.rmSync(filePath);
    deletedCount++;
    let dirPath = path.dirname(filePath);
    while (dirPath !== outputDir && !fs.readdirSync(dirPath).length) {
      fs.rmdirSync(dirPath);
      dirPath = path.dirname(dirPath);
    }
  }
  return deletedCount;
}
