import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { format } from 'util';
import CFG, { assertConfig, getSsrEnabled, getSsrImports, getSsrNonce, isMinifyEnabled } from '../cfg/CFG.js';
import { checkDirExists } from './checkDirExists.js';
import { findFiles } from './findFiles.js';
import esbuild from 'esbuild';
import { minifyTemplates } from 'esbuild-minify-templates';
import MIME_MAP from '../iso/MIME.js';
import { minifyAsset } from './minifyAsset.js';
import { deleteStaleFiles, readEarlierFiles } from './cleanOutput.js';
import { wcSsr, closeSsrSession } from './wcSsr.js';
import { withProjectStructureCache } from './getProjectStructure.js';
import { getJsdaOutput } from './getJsdaOutput.js';
import { getExternalDeps } from '../server/getExternalDeps.js';
import { generateSitemap } from './sitemap.js';
import { htmlToPdf, closePdfBrowser } from './htmlToPdf.js';
import { buildEntriesInWorkers } from './entryWorkers.js';
import { BuildError, formatLocation } from './BuildError.js';
import { describeFailures, getBundlerLocation } from './buildFailures.js';
import { BuildReport } from './terminal/BuildReport.js';
import { copyDirOutputBase, copyStaticFiles } from './staticCopy.js';
import { fmtPath, fileNameFromPath, globToRegExp, relativeSourcePath, isStaticExcluded, isInsideCopyFolder } from './staticPaths.js';

/** @typedef {Map<String, import('./terminal/BuildReport.js').OutputFile>} OutputFiles */

/**
 * @typedef {Object} BuildResult
 * @property {OutputFiles} outputs Written files by their path
 * @property {import('./BuildError.js').BuildFailure[]} failures
 * @property {String[]} warnings
 */

/** @returns {BuildResult} */
function createBuildResult() {
  return {
    outputs: new Map(),
    failures: [],
    warnings: [],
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
    result.failures.push(...await describeFailures(source, e));
  }
}

/**
 * Collects console warnings of dependencies and project code, so repeated ones can be reported once.
 * @param {BuildResult} result
 * @param {() => Promise<void>} task
 */
async function collectWarnings(result, task) {
  let originalWarn = console.warn;
  console.warn = (...args) => {
    result.warnings.push(format(...args));
  };
  try {
    await task();
  } finally {
    console.warn = originalWarn;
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
  if (!fs.existsSync(CFG.static.sourceDir)) {
    // A project can only copy files.
    if (CFG.static.copy?.length) return [];
    throw new Error('Source folder not found: ' + CFG.static.sourceDir);
  }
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
      logLevel: 'silent',
      plugins: minify ? [minifyTemplates({ taggedOnly: true })] : [],
    });
    for (let warning of buildResult.warnings) {
      let location = getBundlerLocation(warning);
      console.warn(warning.text + (location ? ` (${formatLocation(location)})` : ''));
    }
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
 * @param {OutputFiles} outputs
 * @param {{ pdf?: Boolean }} [options]
 */
async function processEntry(entryPath, outputs, options = {}) {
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
  }

  indexSrc = minifyAsset(indexSrc, MIME_MAP[type], [entryPath, outPath]);

  if (type === 'pdf') {
    indexSrc = await htmlToPdf(String(indexSrc), endpointPdfOptions);
  }

  if (outputs.has(outPath)) {
    throw new Error('Output path conflict: ' + outPath);
  }

  checkDirExists(outPath);
  fs.writeFileSync(outPath, indexSrc);
  outputs.set(outPath, {
    size: Buffer.byteLength(indexSrc),
  });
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
 * @param {() => void} onEntryDone
 */
async function processEntries(entryPaths, result, onEntryDone) {
  await Promise.all(entryPaths.map(async (entryPath) => {
    await collectFailure(entryPath, result, () => processEntry(entryPath, result.outputs));
    onEntryDone();
  }));
}

/**
 * Builds regular entries in the current thread. Entry workers call this for their share.
 * @param {String[]} entryPaths
 * @param {() => void} onEntryDone
 * @returns {Promise<BuildResult>}
 */
export async function buildEntries(entryPaths, onEntryDone) {
  let result = createBuildResult();
  try {
    await collectWarnings(result, () => withProjectStructureCache(() => processEntries(entryPaths, result, onEntryDone)));
  } finally {
    await closeSsrSession();
  }
  return result;
}

/**
 * @param {BuildResult} result
 */
async function writeSitemap({ outputs }) {
  let sitemap = await generateSitemap([...outputs.keys()]);
  if (sitemap) {
    outputs.set(fmtPath(sitemap.outPath), {
      size: sitemap.size,
    });
  }
}

/**
 * @param {{ pdf?: Boolean }} options
 * @param {BuildResult} result
 * @param {BuildReport} report
 */
async function runBuild(options, result, report) {
  let entryArr = getStaticEntries();
  let regularEntries = entryArr.filter((entryPath) => !isPdfEntry(entryPath));
  let pdfEntries = options.pdf ? entryArr.filter(isPdfEntry) : [];
  let onEntryDone = () => report.entryDone();
  report.start(regularEntries.length + pdfEntries.length);

  let entryGroups = groupEntriesByOutput(regularEntries);
  let workerCount = Math.min(Math.floor(Number(CFG.static.workers) || 0), entryGroups.length);
  if (workerCount > 1) {
    for (let { outputs, failures, warnings } of await buildEntriesInWorkers(entryGroups, workerCount, onEntryDone)) {
      outputs.forEach((file, outPath) => result.outputs.set(outPath, file));
      result.failures.push(...failures);
      result.warnings.push(...warnings);
    }
  } else {
    await processEntries(regularEntries, result, onEntryDone);
  }

  try {
    for (let pdfEntry of pdfEntries) {
      await collectFailure(pdfEntry, result, () => processEntry(pdfEntry, result.outputs, { pdf: true }));
      onEntryDone();
    }
  } finally {
    await closePdfBrowser();
  }
  await collectFailure('static files', result, () => copyStaticFiles(result.outputs));
  await collectFailure('sitemap', result, () => writeSitemap(result));
}

/**
 * Builds everything it can, then throws a BuildError that lists the sources that failed.
 * @param {{ pdf?: Boolean }} [options]
 */
export async function build(options = {}) {
  assertConfig();
  let earlierFiles = readEarlierFiles();
  let result = createBuildResult();
  let report = new BuildReport();
  try {
    await collectWarnings(result, () => withProjectStructureCache(() => runBuild(options, result, report)));
  } finally {
    report.stop();
    report.printWarnings(result.warnings);
    await closeSsrSession();
  }
  if (result.failures.length) {
    throw new BuildError(result.failures, {
      fileCount: result.outputs.size,
      duration: report.duration,
    });
  }
  let deletedCount = 0;
  if (earlierFiles.size) {
    // Regular builds skip PDF entries, but their files are still current.
    let pdfPaths = getStaticEntries().filter(isPdfEntry).map((entryPath) => getOutputPath(entryPath, {
      pdf: true,
    }));
    deletedCount = deleteStaleFiles(earlierFiles, [...result.outputs.keys(), ...pdfPaths]);
  }
  report.printOutputs(result.outputs, deletedCount);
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
