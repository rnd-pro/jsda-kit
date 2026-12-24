import fs from 'fs';
import path from 'path';
import CFG from '../cfg/CFG.js';
import { checkDirExists } from './checkDirExists.js';
import { fmtPath, relativeSourcePath, isStaticExcluded } from './staticPaths.js';

/** @typedef {import('./build.js').OutputFiles} OutputFiles */

/**
 * @param {String} dirPath
 * @param {String[]} collection
 * @param {(filePath: String) => Boolean} [exclude]
 * @returns {String[]}
 */
function collectFiles(dirPath, collection = [], exclude = () => false) {
  if (!fs.existsSync(dirPath)) return collection;
  if (exclude(dirPath)) return collection;
  let stat = fs.lstatSync(dirPath);
  if (stat.isFile()) {
    collection.push(dirPath);
    return collection;
  }
  for (let name of fs.readdirSync(dirPath)) {
    collectFiles(path.join(dirPath, name), collection, exclude);
  }
  return collection;
}

/**
 * @param {String} dirPath
 * @param {String[]} collection
 * @returns {String[]}
 */
function collectCopyDirs(dirPath, collection = []) {
  if (!fs.existsSync(dirPath)) return collection;
  for (let name of fs.readdirSync(dirPath)) {
    let filePath = path.join(dirPath, name);
    if (!fs.lstatSync(filePath).isDirectory()) continue;
    if (isStaticExcluded(filePath)) continue;
    if (name.startsWith('copy-')) {
      collection.push(filePath);
    } else {
      collectCopyDirs(filePath, collection);
    }
  }
  return collection;
}

/**
 * @param {String} copyDir
 * @returns {String}
 */
export function copyDirOutputBase(copyDir) {
  let relPath = relativeSourcePath(copyDir)
    .split('/')
    .map((segment) => segment.startsWith('copy-') ? segment.slice('copy-'.length) : segment)
    .join('/');
  return path.join(CFG.static.outputDir, relPath);
}

/**
 * @param {String} srcPath
 * @param {String} outPath
 * @param {OutputFiles} outputs
 */
function copyFileToOutput(srcPath, outPath, outputs) {
  let normalizedOut = fmtPath(outPath.split(path.sep).join('/'));
  if (outputs.has(normalizedOut)) {
    throw new Error('Output path conflict: ' + normalizedOut);
  }
  checkDirExists(normalizedOut);
  fs.copyFileSync(srcPath, normalizedOut);
  outputs.set(normalizedOut, {
    size: fs.statSync(normalizedOut).size,
    isCopy: true,
  });
}

/**
 * @param {String} from
 * @param {String} to
 * @param {OutputFiles} outputs
 * @param {Boolean} [toDir]
 */
function copyPath(from, to, outputs, toDir = false) {
  if (!fs.existsSync(from)) {
    throw new Error('Static copy source not found: ' + from);
  }
  let stat = fs.lstatSync(from);
  if (stat.isFile()) {
    let outPath = toDir || (fs.existsSync(to) && fs.lstatSync(to).isDirectory())
      ? path.join(to, path.basename(from))
      : to;
    copyFileToOutput(from, outPath, outputs);
    return;
  }
  for (let filePath of collectFiles(from)) {
    let relPath = path.relative(from, filePath);
    copyFileToOutput(filePath, path.join(to, relPath), outputs);
  }
}

/**
 * @param {OutputFiles} outputs
 */
function copyConfiguredStaticFiles(outputs) {
  for (let rule of CFG.static.copy || []) {
    let from = String(rule.from);
    let ruleTo = String(rule.to || './');
    let to = path.join(String(CFG.static.outputDir), ruleTo);
    let toDir = ruleTo === '.' || ruleTo === './' || ruleTo.endsWith('/');
    copyPath(from, to, outputs, toDir);
  }
}

/**
 * @param {OutputFiles} outputs
 */
function copyConventionStaticFiles(outputs) {
  let copyDirs = collectCopyDirs(String(CFG.static.sourceDir));
  for (let copyDir of copyDirs) {
    let outputBase = copyDirOutputBase(copyDir);
    for (let filePath of collectFiles(copyDir, [], isStaticExcluded)) {
      let relPath = path.relative(copyDir, filePath);
      copyFileToOutput(filePath, path.join(outputBase, relPath), outputs);
    }
  }
}

/**
 * @param {OutputFiles} outputs
 */
export function copyStaticFiles(outputs) {
  copyConfiguredStaticFiles(outputs);
  copyConventionStaticFiles(outputs);
}
