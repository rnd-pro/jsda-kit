import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import CFG, { assertConfig, getSsrImports } from '../cfg/CFG.js';
import { createPreviewServer } from '../server/previewServer.js';
import { Log } from './Log.js';
import { header } from './terminal/theme.js';

const REBUILD_DELAY_MS = 100;
const STOP_TIMEOUT_MS = 1000;
const CFG_FILE = './project.cfg.js';
const BUILD_SCRIPT = fileURLToPath(new URL('./ci.js', import.meta.url));

assertConfig();

let watchTimeout;

/** @type {import('child_process').ChildProcess | null} */
let runningBuild = null;

/** Change that arrived during a build. Its build starts when the running one has stopped, so only one writes files. */
let queuedChange = '';

/** @type {ReturnType<typeof createPreviewServer> | null} */
let preview = null;

let outputDirs = [
  CFG.static.outputDir,
  CFG.static.pdf?.outputDir,
].filter(Boolean).map((dir) => path.resolve(String(dir)));

/**
 * @param {String} filePath
 * @param {String} dirPath
 * @returns {Boolean}
 */
function isInside(filePath, dirPath) {
  let rel = path.relative(dirPath, filePath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Source locations whose changes trigger a rebuild. Nested duplicates are dropped.
 * @returns {String[]}
 */
function getWatchPaths() {
  let paths = [
    CFG.static.sourceDir,
    ...(fs.existsSync(CFG_FILE) ? [CFG_FILE] : []),
    ...getSsrImports(CFG).filter((imp) => !imp.includes('//')).map((imp) => path.dirname(imp)),
    ...(CFG.static.copy || []).map((rule) => rule.from),
    ...(CFG.static.watch || []),
  ].map((watchPath) => path.resolve(String(watchPath)));
  let unique = [...new Set(paths)];
  return unique.filter((watchPath) => !unique.some((other) => isInside(watchPath, other)));
}

/**
 * Pages stay as they are after a failed build.
 * @param {Boolean} isSuccessful
 */
function updatePreview(isSuccessful) {
  if (!preview) {
    preview = createPreviewServer({
      root: CFG.static.outputDir,
      host: CFG.static.host,
      port: CFG.static.port,
    });
  } else if (isSuccessful) {
    preview.reload();
  }
}

/**
 * The build process reports its own errors.
 * @param {String} [changedPath] Empty for the first build
 */
function runBuild(changedPath = '') {
  let build = spawn(process.execPath, [BUILD_SCRIPT], {
    stdio: 'inherit',
    env: {
      ...process.env,
      JSDA_WATCH_CHANGE: changedPath && path.relative(process.cwd(), changedPath),
    },
  });
  runningBuild = build;
  build.on('exit', (code) => {
    runningBuild = null;
    if (queuedChange) {
      let nextChange = queuedChange;
      queuedChange = '';
      runBuild(nextChange);
      return;
    }
    updatePreview(code === 0);
  });
}

/**
 * Project code that blocks the build process also blocks its signal handler, so the process is killed after a timeout.
 * @param {import('child_process').ChildProcess} build
 */
function stopBuild(build) {
  build.kill();
  let killTimeout = setTimeout(() => build.kill('SIGKILL'), STOP_TIMEOUT_MS);
  build.once('exit', () => clearTimeout(killTimeout));
}

/**
 * @param {String} changedPath
 */
function scheduleRebuild(changedPath) {
  if (outputDirs.some((dir) => changedPath === dir || isInside(changedPath, dir))) return;
  clearTimeout(watchTimeout);
  watchTimeout = setTimeout(() => {
    if (!runningBuild) {
      runBuild(changedPath);
      return;
    }
    if (!queuedChange) {
      stopBuild(runningBuild);
    }
    queuedChange = changedPath;
  }, REBUILD_DELAY_MS);
}

/**
 * Files are watched through their parent folder, so editors that save by replacing the file keep triggering rebuilds.
 * @param {String} watchPath
 * @returns {Boolean} false when the path does not exist
 */
function watchSource(watchPath) {
  if (!fs.existsSync(watchPath)) {
    Log.warn('SSG watch path not found:', watchPath);
    return false;
  }
  if (fs.statSync(watchPath).isDirectory()) {
    fs.watch(watchPath, {
      recursive: true,
    }, (event, fileName) => {
      scheduleRebuild(fileName ? path.join(watchPath, fileName) : watchPath);
    });
    return true;
  }
  let fileName = path.basename(watchPath);
  fs.watch(path.dirname(watchPath), (event, changedName) => {
    if (changedName === fileName) {
      scheduleRebuild(watchPath);
    }
  });
  return true;
}

let watchPaths = getWatchPaths().filter(watchSource);
if (CFG.log) {
  let watched = watchPaths.map((watchPath) => path.relative(process.cwd(), watchPath) || '.').join(', ');
  console.log(header('ssg', `watching ${watched}`));
}

runBuild();
