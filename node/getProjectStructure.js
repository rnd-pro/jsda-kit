import fs from 'fs';
import path from 'path';

/** @type {Map<string, Object<string, *>> | null} */
let scanCache = null;

/**
 * Reuses structure scans while the task runs, for tasks such as a build where sources do not change.
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export async function withProjectStructureCache(task) {
  scanCache = new Map();
  try {
    return await task();
  } finally {
    scanCache = null;
  }
}

/**
 * Folders come first in each level, then index files and Markdown files with their text length.
 * @param {String} fPath
 * @param {Object<string, *>} level
 */
function processFolder(fPath, level) {
  let entries = fs.readdirSync(fPath, {
    withFileTypes: true,
  });
  for (let entry of entries) {
    if (entry.isDirectory()) {
      level[entry.name] = {};
      processFolder(path.join(fPath, entry.name), level[entry.name]);
    }
  }
  for (let entry of entries) {
    if (entry.isDirectory()) continue;
    let filePath = path.join(fPath, entry.name);
    let lowerPath = filePath.toLowerCase();
    if (lowerPath.includes('/index.') || lowerPath.endsWith('.md')) {
      level[entry.name] = fs.readFileSync(filePath, 'utf8').length;
    }
  }
}

/**
 *
 * @param {String} [startPath]
 */
export default function getProjectStructure(startPath = './') {
  let cacheKey = path.resolve(startPath);
  let cached = scanCache?.get(cacheKey);
  if (cached) {
    return structuredClone(cached);
  }
  let result = {};
  processFolder(startPath, result);
  if (scanCache) {
    scanCache.set(cacheKey, result);
    return structuredClone(result);
  }
  return result;
}

export { getProjectStructure }
