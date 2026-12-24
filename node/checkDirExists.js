import fs from 'fs';
import path from 'path';

/**
 * Creates the parent directory of an output file path when it is missing.
 * @param {String} filePath
 */
export function checkDirExists(filePath) {
  let dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, {
      recursive: true,
    });
  }
}
