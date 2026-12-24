import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import CFG, { assertConfig, getSsrImports } from '../cfg/CFG.js';
import { Log } from './Log.js';
import { header } from './terminal/theme.js';

const REBUILD_DELAY_MS = 100;
const CFG_FILE = './project.cfg.js';

assertConfig();

let processor = fs.existsSync('./node_modules/jsda-kit/node/ci.js')
  ? './node_modules/jsda-kit/node/ci.js'
  : './node/ci.js';

let watchTimeout;
/** @type {import('child_process').ChildProcess} */
let cp;
let serveStarted = false;

let out = CFG.static.outputDir;
let port = CFG.static.port;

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

function startServe() {
  if (serveStarted) return;
  serveStarted = true;
  let serve = spawn('npx', ['-y', 'serve', out, '-l', String(port)], {
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });
  serve.stdout.on('data', (data) => {
    process.stdout.write(data);
  });
  serve.stderr.on('data', (data) => {
    process.stderr.write(data);
  });
  serve.on('error', (err) => {
    Log.err('Preview server:', err.message);
  });
  Log.info('Preview:', `http://localhost:${port}`);
}

/**
 * The build process reports its own errors.
 * @param {String} [changedPath] Empty for the first build
 */
function runBuild(changedPath = '') {
  cp = spawn('node', [processor], {
    stdio: 'inherit',
    env: {
      ...process.env,
      JSDA_WATCH_CHANGE: changedPath && path.relative(process.cwd(), changedPath),
    },
  });
  cp.on('exit', startServe);
}

/**
 * @param {String} changedPath
 */
function scheduleRebuild(changedPath) {
  if (outputDirs.some((dir) => changedPath === dir || isInside(changedPath, dir))) return;
  clearTimeout(watchTimeout);
  watchTimeout = setTimeout(() => {
    if (cp) {
      cp.kill();
      cp = null;
    }
    runBuild(changedPath);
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
