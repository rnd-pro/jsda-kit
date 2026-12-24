import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import CFG, { assertConfig, getSsrEnabled, getSsrImports, getSsrNonce, isMinifyEnabled } from '../cfg/CFG.js';
import { checkDirExists } from './checkDirExists.js';
import { findFiles } from './findFiles.js';
import esbuild from 'esbuild';
import { minifyTemplates } from 'esbuild-minify-templates';
import { Log } from '../node/Log.js';
import { htmlMin } from './htmlMin.js';
import { cssMin } from './cssMin.js';
import { wcSsr, closeSsrSession } from './wcSsr.js';
import { withProjectStructureCache } from './getProjectStructure.js';
import { getJsdaOutput } from './getJsdaOutput.js';
import { getExternalDeps } from '../server/getExternalDeps.js';
import { generateSitemap } from './sitemap.js';
import { htmlToPdf, closePdfBrowser } from './htmlToPdf.js';
import { buildEntriesInWorkers } from './entryWorkers.js';
import { BuildError } from './BuildError.js';
import { fmtPath, fileNameFromPath, globToRegExp, relativeSourcePath, isStaticExcluded, isInsideCopyFolder } from './staticPaths.js';

/**
 * @typedef {Object} BuildResult
 * @property {Set<String>} writtenPaths
 * @property {import('./BuildError.js').BuildFailure[]} failures
 */

/** @returns {BuildResult} */
function createBuildResult() {
  return {
    writtenPaths: new Set(),
    failures: [],
  };
}

/**
 * Records a failure of the task, so the rest of the build can continue.
 * @param {String} source
 * @param {BuildResult} result
 * @param {() => void | Promise<void>} task
 */
async function collectFailure(source, result, task) {
  try {
    await task();
  } catch (e) {
    result.failures.push({
      source,
      message: String(e?.message || e),
    });
  }
}

/**
 * @returns {String[]}
 */
function getEntryPatterns() {
  return CFG.static.entryPatterns || ['index.js', 'index.*.js'];
}

/**
 * @param {String} filePath
 * @param {String} pattern
 * @returns {Boolean}
 */
function matchesEntryPattern(filePath, pattern) {
  let normalizedPattern = pattern.split(path.sep).join('/');
  let target = normalizedPattern.includes('/')
    ? relativeSourcePath(filePath)
    : fileNameFromPath(filePath);
  return globToRegExp(normalizedPattern).test(target);
}

/**
 * @param {String} filePath
 * @returns {Boolean}
 */
function isStaticEntry(filePath) {
  if (isInsideCopyFolder(filePath)) return false;
  if (!fileNameFromPath(filePath).endsWith('.js')) return false;
  return getEntryPatterns().some((pattern) => matchesEntryPattern(filePath, pattern));
}

/**
 * @param {String} filePath
 * @returns {Boolean}
 */
function isIndexJsBundle(filePath) {
  return fileNameFromPath(filePath) === 'index.js';
}

/**
 * @param {String} filePath
 * @returns {Boolean}
 */
function isPdfEntry(filePath) {
  return getOutputPath(filePath, { pdf: true }).endsWith('.pdf');
}

/**
 * @param {String} filePath
 * @param {{ pdf?: Boolean }} [options]
 * @returns {String}
 */
function getOutputPath(filePath, options = {}) {
  let relPath = relativeSourcePath(filePath);
  let outPath = relPath;
  if (!isIndexJsBundle(filePath) && outPath.endsWith('.js')) {
    outPath = outPath.slice(0, -'.js'.length);
  }
  let outputDir = options.pdf && CFG.static.pdf?.outputDir
    ? String(CFG.static.pdf.outputDir)
    : String(CFG.static.outputDir);
  return fmtPath(path.join(outputDir, outPath).split(path.sep).join('/'));
}

/**
 * @param {String} outPath
 * @returns {String}
 */
function outputType(outPath) {
  return outPath.split('.').pop() || '';
}

/**
 * @returns {String[]}
 */
function getStaticEntries() {
  return (findFiles(CFG.static.sourceDir, ['.js'], []) || [])
    .filter((filePath) => !isStaticExcluded(filePath))
    .filter(isStaticEntry);
}

/**
 * @param {String} filePath
 * @returns {Promise<String | { content: String, ssrImports: String[], pdfOptions?: Object }>}
 */
async function impWa(filePath) {
  let result = null;
  if (isIndexJsBundle(filePath)) {
    let minify = isMinifyEnabled(CFG, 'js', filePath);
    let buildResult = await esbuild.build({
      entryPoints: [filePath],
      outfile: fileNameFromPath(filePath),
      format: 'esm',
      bundle: true,
      minify,
      sourcemap: false,
      external: getExternalDeps(),
      target: 'esnext',
      write: false,
      plugins: minify ? [minifyTemplates({ taggedOnly: true })] : [],
    });
    result = buildResult.outputFiles[0].text;
  } else {
    let processRoot = process.cwd();
    let mdlUrl = pathToFileURL(path.resolve(processRoot, filePath)).href;
    let mdl = await import(mdlUrl);
    let content = await getJsdaOutput(mdl);
    if (typeof content !== 'string' && !ArrayBuffer.isView(content)) {
      throw new Error('Default export must be a string or a function that returns a string. Type: ' + typeof content);
    }
    result = {
      content,
      ssrImports: mdl.ssrImports || [],
      pdfOptions: mdl.pdfOptions || {},
    };
  }
  return result;
}

/**
 * @param {String} entryPath
 * @param {Set<String>} writtenPaths
 * @param {{ pdf?: Boolean }} [options]
 */
async function processEntry(entryPath, writtenPaths, options = {}) {
  let imported = await impWa(entryPath);
  if (!imported) {
    return;
  }

  /** @type {String | Buffer} */
  let indexSrc;
  /** @type {String[]} */
  let endpointSsrImports = [];
  /** @type {Object} */
  let endpointPdfOptions = {};

  if (typeof imported === 'object' && imported.content !== undefined) {
    indexSrc = imported.content;
    endpointSsrImports = imported.ssrImports || [];
    endpointPdfOptions = imported.pdfOptions || {};
  } else {
    indexSrc = /** @type {string} */ (imported);
  }

  let outPath = getOutputPath(entryPath, options);
  let type = outputType(outPath);

  if (type === 'html' || type === 'pdf') {
    if (getSsrEnabled(CFG)) {
      let imports = [...getSsrImports(CFG), ...endpointSsrImports];
      let nonce = getSsrNonce(CFG);
      let ssrOptions = nonce ? { nonce } : {};
      indexSrc = await wcSsr(String(indexSrc), {
        imports,
        ssrOptions,
        strict: true,
      });
    }
    if (type === 'html' && isMinifyEnabled(CFG, 'html', [entryPath, outPath])) {
      indexSrc = htmlMin(String(indexSrc)).toString();
    }
  }

  if (type === 'css' && isMinifyEnabled(CFG, 'css', [entryPath, outPath])) {
    indexSrc = cssMin(String(indexSrc));
  }

  if (type === 'pdf') {
    indexSrc = await htmlToPdf(String(indexSrc), endpointPdfOptions);
  }

  if (writtenPaths.has(outPath)) {
    throw new Error('Output path conflict: ' + outPath);
  }

  checkDirExists(outPath);
  fs.writeFileSync(outPath, indexSrc);
  writtenPaths.add(outPath);
  Log.info('Output file created:', outPath);
}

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
function copyDirOutputBase(copyDir) {
  let relPath = relativeSourcePath(copyDir)
    .split('/')
    .map((segment) => segment.startsWith('copy-') ? segment.slice('copy-'.length) : segment)
    .join('/');
  return path.join(CFG.static.outputDir, relPath);
}

/**
 * @param {String} srcPath
 * @param {String} outPath
 * @param {Set<String>} writtenPaths
 */
function copyFileToOutput(srcPath, outPath, writtenPaths) {
  let normalizedOut = fmtPath(outPath.split(path.sep).join('/'));
  if (writtenPaths.has(normalizedOut)) {
    throw new Error('Output path conflict: ' + normalizedOut);
  }
  checkDirExists(normalizedOut);
  fs.copyFileSync(srcPath, normalizedOut);
  writtenPaths.add(normalizedOut);
  Log.info('Static file copied:', normalizedOut);
}

/**
 * @param {String} from
 * @param {String} to
 * @param {Set<String>} writtenPaths
 * @param {Boolean} [toDir]
 */
function copyPath(from, to, writtenPaths, toDir = false) {
  if (!fs.existsSync(from)) {
    throw new Error('Static copy source not found: ' + from);
  }
  let stat = fs.lstatSync(from);
  if (stat.isFile()) {
    let outPath = toDir || (fs.existsSync(to) && fs.lstatSync(to).isDirectory())
      ? path.join(to, path.basename(from))
      : to;
    copyFileToOutput(from, outPath, writtenPaths);
    return;
  }
  for (let filePath of collectFiles(from)) {
    let relPath = path.relative(from, filePath);
    copyFileToOutput(filePath, path.join(to, relPath), writtenPaths);
  }
}

/**
 * @param {Set<String>} writtenPaths
 */
function copyConfiguredStaticFiles(writtenPaths) {
  for (let rule of CFG.static.copy || []) {
    let from = String(rule.from);
    let ruleTo = String(rule.to || './');
    let to = path.join(String(CFG.static.outputDir), ruleTo);
    let toDir = ruleTo === '.' || ruleTo === './' || ruleTo.endsWith('/');
    copyPath(from, to, writtenPaths, toDir);
  }
}

/**
 * @param {Set<String>} writtenPaths
 */
function copyConventionStaticFiles(writtenPaths) {
  let copyDirs = collectCopyDirs(String(CFG.static.sourceDir));
  for (let copyDir of copyDirs) {
    let outputBase = copyDirOutputBase(copyDir);
    for (let filePath of collectFiles(copyDir, [], isStaticExcluded)) {
      let relPath = path.relative(copyDir, filePath);
      copyFileToOutput(filePath, path.join(outputBase, relPath), writtenPaths);
    }
  }
}

/**
 * @param {Set<String>} writtenPaths
 */
function copyStaticFiles(writtenPaths) {
  copyConfiguredStaticFiles(writtenPaths);
  copyConventionStaticFiles(writtenPaths);
}

/**
 * @param {String[]} entryPaths
 * @returns {String[][]}
 */
function groupEntriesByOutput(entryPaths) {
  /** @type {Map<String, String[]>} */
  let groups = new Map();
  for (let entryPath of entryPaths) {
    let outPath = getOutputPath(entryPath);
    groups.set(outPath, [
      ...(groups.get(outPath) || []),
      entryPath,
    ]);
  }
  return [...groups.values()];
}

/**
 * @param {String[]} entryPaths
 * @param {BuildResult} result
 */
async function processEntries(entryPaths, result) {
  await Promise.all(entryPaths.map((entryPath) => {
    return collectFailure(entryPath, result, () => processEntry(entryPath, result.writtenPaths));
  }));
}

/**
 * Builds regular entries in the current thread. Entry workers call this for their share.
 * @param {String[]} entryPaths
 * @returns {Promise<BuildResult>}
 */
export async function buildEntries(entryPaths) {
  let result = createBuildResult();
  try {
    await withProjectStructureCache(() => processEntries(entryPaths, result));
  } finally {
    await closeSsrSession();
  }
  return result;
}

/**
 * @param {{ pdf?: Boolean }} options
 */
async function runBuild(options) {
  let result = createBuildResult();
  let entryArr = getStaticEntries();
  let regularEntries = entryArr.filter((entryPath) => !isPdfEntry(entryPath));
  let pdfEntries = options.pdf ? entryArr.filter(isPdfEntry) : [];
  Log.info('Processing JSDA entries:', regularEntries);
  let entryGroups = groupEntriesByOutput(regularEntries);
  let workerCount = Math.min(Math.floor(Number(CFG.static.workers) || 0), entryGroups.length);
  if (workerCount > 1) {
    for (let { writtenPaths, failures } of await buildEntriesInWorkers(entryGroups, workerCount)) {
      writtenPaths.forEach((outPath) => result.writtenPaths.add(outPath));
      result.failures.push(...failures);
    }
  } else {
    await processEntries(regularEntries, result);
  }
  if (options.pdf) {
    Log.info('Processing JSDA PDF entries:', pdfEntries);
    try {
      for (let pdfEntry of pdfEntries) {
        await collectFailure(pdfEntry, result, () => processEntry(pdfEntry, result.writtenPaths, { pdf: true }));
      }
    } finally {
      await closePdfBrowser();
    }
  }
  await collectFailure('static files', result, () => copyStaticFiles(result.writtenPaths));
  await collectFailure('sitemap', result, generateSitemap);
  if (result.failures.length) {
    throw new BuildError(result.failures);
  }
}

/**
 * Builds everything it can, then throws a BuildError that lists the sources that failed.
 * @param {{ pdf?: Boolean }} [options]
 */
export async function build(options = {}) {
  assertConfig();
  try {
    await withProjectStructureCache(() => runBuild(options));
  } finally {
    await closeSsrSession();
  }
}

export {
  copyDirOutputBase,
  getOutputPath,
  globToRegExp,
  isInsideCopyFolder,
  isStaticExcluded,
  isPdfEntry,
  isStaticEntry,
};
