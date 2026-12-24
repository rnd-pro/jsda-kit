import http from 'http';
import fs from 'fs';
import { pathToFileURL } from 'url';
import CFG, { configError, getSsrImports, getSsrNonce, isMinifyEnabled } from '../cfg/CFG.js';
import MIME_TYPES from './MIME_TYPES.js';
import { jsBuild, cssBuild } from './build-asset.js';
import { htmlMin } from '../node/htmlMin.js';
import { cssMin } from '../node/cssMin.js';
import pth from '../node/pth.js';
import { Log } from '../node/Log.js';
import { applyData } from '../iso/applyData.js';
import { wcSsr } from '../node/wcSsr.js';
import { getJsdaOutput } from '../node/getJsdaOutput.js';
import { header } from '../node/terminal/theme.js';
import { logRequest } from './requestLog.js';
import { resolveRequestPath } from './resolveRequestPath.js';

/** @type {Object<string, {type: string, content: string | Buffer}>} */
const cache = Object.create(null);

const encPart = '; charset=utf-8';

const LOCAL_ADDRESSES = [
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '::',
];

/**
 * @param {String} url
 * @returns {Boolean}
 */
function isCacheable(url) {
  return CFG.dynamic.cache.inMemory && !CFG.dynamic.cache.exclude.includes(url);
}

/**
 * Without the in-memory cache, a module is re-imported only after its file changes,
 * because Node keeps every imported module instance for the life of the process.
 * @param {String} filePath
 * @returns {String}
 */
function getModuleUrl(filePath) {
  let query = CFG.dynamic.cache.inMemory ? '' : '?' + fs.statSync(filePath).mtimeMs;
  return pathToFileURL(pth(filePath)).href + query;
}

/**
 * @param {String} filePath
 * @returns {Boolean}
 */
function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * @returns {Promise<Object<string, string>>}
 */
async function getRoutes() {
  if (!isFile(CFG.dynamic.routes)) {
    Log.warn('Routes file not found:', CFG.dynamic.routes);
    return {};
  }
  return (await import(pathToFileURL(pth(CFG.dynamic.routes)).href)).default;
}

/**
 * @param {String} urlPath
 * @returns {String | null} null when the path is not valid percent-encoding
 */
function decodePath(urlPath) {
  try {
    return decodeURIComponent(urlPath);
  } catch {
    return null;
  }
}

/**
 * @param {String} mimeType
 * @returns {Boolean}
 */
function isTextMime(mimeType) {
  return mimeType.startsWith('text/') || mimeType === 'application/json' || mimeType === 'image/svg+xml';
}

/**
 * @param {String} url
 * @returns {String}
 */
function getFileName(url) {
  return url
    .split('/')
    .pop()
    .split('?')[0]
    .toLowerCase();
}

/**
 * @param {String} url 
 * @returns {Boolean}
 */
function isJsda(url) {
  let fileName = getFileName(url);
  return Object.keys(MIME_TYPES).some((ext) => fileName.endsWith(`.${ext}.js`));
}

/**
 * 
 * @param {String} url 
 * @returns {String} - file extension
 */
function getExt(url) {
  let fileName = getFileName(url);
  if (isJsda(url)) {
    fileName = fileName.slice(0, -'.js'.length);
  }
  return fileName.split('.').pop().toLowerCase();
}

/**
 * 
 * @param {Object} jsdaMdl 
 * @param {String} routeKey 
 * @param {String} reqUrl 
 * @param {Object} reqHeaders 
 * @returns {Promise<String>} - HTML string
 */
async function processHtmlPipeline(jsdaMdl, routeKey, reqUrl, reqHeaders) {
  let html = await getJsdaOutput(jsdaMdl);
  if (typeof html !== 'string') {
    throw new Error('JSDA HTML module must export a string or a function returning a string as default. Type: ' + typeof html + ', Keys: ' + Object.keys(jsdaMdl).join(', '));
  }
  let ssrImports = jsdaMdl.ssrImports ? jsdaMdl.ssrImports.map(imp => {
    return imp.startsWith('/') ? pth(CFG.dynamic.baseDir + imp.slice(1)) : imp;
  }) : [];
  let data = (await CFG.dynamic.getDataFn(routeKey, reqUrl, reqHeaders)) || {};
  html = applyData(html, data);
  let imports = [...getSsrImports(CFG), ...ssrImports];
  let nonce = getSsrNonce(CFG);
  let ssrOptions = nonce ? { nonce } : {};
  html = await wcSsr(html, { imports, ssrOptions });
  return isMinifyEnabled(CFG, 'html', [reqUrl, routeKey]) ? htmlMin(html) : html;
}

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 */
async function handleRequest(req, res) {
  let startTime = performance.now();

  /**
   * @param {String} type
   * @param {String | Buffer} content
   * @param {String} note How the response was made, for the log
   * @param {Number} [code]
   */
  let respond = (type, content, note, code = 200) => {
    if (code === 200 && isCacheable(req.url)) {
      cache[req.url] = { type, content };
    }
    res.statusCode = code;
    res.setHeader('Content-Type', isTextMime(type) ? type + encPart : type);
    res.end(content);
    logRequest(req, code, note, performance.now() - startTime);
  };

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD, OPTIONS');
    respond('text/plain', 'Unsupported request method: ' + req.method, 'rejected', 405);
    return;
  }

  if (isCacheable(req.url) && cache[req.url]) {
    respond(cache[req.url].type, cache[req.url].content, 'cached');
    return;
  }

  let urlPath = decodePath(req.url.split('?')[0]);
  if (urlPath === null) {
    respond('text/plain', 'Malformed URL', 'rejected', 400);
    return;
  }

  let fileName = getFileName(urlPath);
  let isAssetRequest = Object.keys(MIME_TYPES).some((ext) => fileName.includes('.' + ext));

  if (isAssetRequest) {
    let filePath = resolveRequestPath(urlPath, CFG.dynamic.baseDir);
    if (!filePath || !isFile(filePath)) {
      respond('text/plain', '404', 'missing', 404);
      return;
    }

    if (fileName === 'index.js') {
      // Handle JS bundles:
      try {
        respond('text/javascript', await jsBuild(filePath), 'bundled');
      } catch (err) {
        Log.err('JS build error:', err);
        respond('text/plain', 'JS ASSET BUILD ERROR', 'failed', 500);
      }
      return;
    } else if (fileName === 'index.css') { 
      // Handle CSS bundles:
      try {
        respond('text/css', cssBuild(filePath), 'bundled');
      } catch (err) {
        Log.err('CSS build error:', err);
        respond('text/plain', 'CSS ASSET BUILD ERROR', 'failed', 500);
      }
      return;
    } else if (isJsda(urlPath)) {
      // Handle any JSDA:
      try {
        let fileExt = getExt(urlPath);
        let jsdaMdl = await import(getModuleUrl(filePath));
        
        let mimeType = MIME_TYPES[fileExt];
        if (mimeType === 'text/html') {
          let routeKey = req.url.split('?')[0];
          let html = await processHtmlPipeline(jsdaMdl, routeKey, req.url, req.headers);
          respond(mimeType, html, 'rendered');
        } else {
          let fileTxt = await getJsdaOutput(jsdaMdl);
          if (typeof fileTxt === 'string') {
            if (mimeType === 'text/css' && isMinifyEnabled(CFG, 'css', [req.url, filePath])) {
              fileTxt = cssMin(fileTxt);
            }
            respond(mimeType, fileTxt, 'built');
          } else {
            Log.err('JSDA IMPORT ERROR: ', req.url + ' > ' + filePath);
            respond('text/plain', 'JSDA IMPORT ERROR', 'failed', 500);
          }
        }
      } catch (err) {
        Log.err('JSDA File error:', err, filePath);
        respond('text/plain', 'JSDA FILE ERROR', 'failed', 500);
      }
      return;
    }

    // Handle other static files:
    let mimeType = MIME_TYPES[getExt(urlPath)] || 'application/octet-stream';
    let fileContent = fs.readFileSync(filePath);
    if (!isTextMime(mimeType)) {
      respond(mimeType, fileContent, 'file');
      return;
    }
    let fileTxt = fileContent.toString();
    if (mimeType === 'text/html' && isMinifyEnabled(CFG, 'html', [req.url, filePath])) {
      fileTxt = htmlMin(fileTxt);
    }
    if (mimeType === 'text/css' && isMinifyEnabled(CFG, 'css', [req.url, filePath])) {
      fileTxt = cssMin(fileTxt);
    }
    respond(mimeType, fileTxt, 'file');
    return;
  }

  // Process pre-defined server routes:
  let reqPath = req.url.split('?')[0];
  reqPath.endsWith('/') || (reqPath += '/');
  let serverRoutes = await getRoutes();
  if (serverRoutes[reqPath]) {
    try {
      let routeKey = (await CFG.dynamic.getRouteFn(req.url, req.headers)) || reqPath;
      let routeMdl = await import(getModuleUrl(serverRoutes[routeKey]));
      let html = await processHtmlPipeline(routeMdl, routeKey, req.url, req.headers);
      respond('text/html', html, 'rendered');
    } catch (err) {
      Log.err('Route error:', err);
      respond('text/plain', 'JSDA ROUTE ERROR', 'failed', 500);
    }
  } else {
    respond('text/plain', '404', 'missing', 404);
  }
}

/**
 * @param {Object} [options]
 * @param {Number | import('net').ListenOptions} [options.port] Port, or full listen options that replace `host` too
 * @param {String} [options.host]
 * @param {Boolean} [options.cache]
 */
export function createServer(options = {}) {
  if (configError) {
    Log.err('JSDA server:', configError.message + ' Using the default configuration.');
  }

  // Override CFG with options
  if (options.cache !== undefined) {
    CFG.dynamic.cache.inMemory = options.cache;
  }
  if (options.port !== undefined) {
    CFG.dynamic.port = /** @type {Number} */ (options.port);
  }
  if (options.host !== undefined) {
    CFG.dynamic.host = options.host;
  }

  const JSDAServer = http.createServer(async (req, res) => {
    try {
      await handleRequest(req, res);
    } catch (err) {
      Log.err('Request error:', req.url, err);
      if (!res.headersSent) {
        res.writeHead(500, {
          'Content-Type': 'text/plain' + encPart,
        });
      }
      res.end('JSDA SERVER ERROR');
    }
  });

  let listenOptions = typeof options.port === 'object'
    ? options.port
    : {
      port: CFG.dynamic.port,
      host: CFG.dynamic.host,
    };

  JSDAServer.listen(listenOptions, () => {
    let { address, port } = /** @type {import('net').AddressInfo} */ (JSDAServer.address());
    let hostName = LOCAL_ADDRESSES.includes(address) ? 'localhost' : address;
    if (CFG.log) {
      console.log(header('serve', `http://${hostName}:${port}`));
    }
  });

  return JSDAServer;
}
