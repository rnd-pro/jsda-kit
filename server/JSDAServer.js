import http from 'http';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import CFG, { configError, getSsrImports, getSsrNonce } from '../cfg/CFG.js';
import MIME_TYPES from './MIME_TYPES.js';
import { jsBuild, cssBuild } from './build-asset.js';
import { minifyAsset } from '../node/minifyAsset.js';
import pth from '../node/pth.js';
import { Log } from '../node/Log.js';
import { applyData } from '../iso/applyData.js';
import { wcSsr } from '../node/wcSsr.js';
import { getJsdaOutput } from '../node/getJsdaOutput.js';
import { header } from '../node/terminal/theme.js';
import { logRequest } from './requestLog.js';
import { decodePath, isFile, resolveRequestPath } from './resolveRequestPath.js';
import { getContentType, isTextMime } from './contentType.js';
import { getServerUrl } from './getServerUrl.js';
import { createRequest, sendResponse } from './appResponse.js';

const NOT_FOUND_ROUTE = '/404/';

/** @type {Object<string, {type: string, content: string | Buffer}>} */
const cache = Object.create(null);

/**
 * One form for all spellings of a path that lead to the same page or file
 * @param {String} url
 * @returns {String}
 */
function normalizeCachePath(url) {
  let urlPath = url.split('?')[0];
  return path.posix.join('/', decodePath(urlPath) ?? urlPath, '/').toLowerCase();
}

/**
 * @param {String} url
 * @returns {Boolean}
 */
function isCacheable(url) {
  if (!CFG.dynamic.cache.inMemory) return false;
  let cachePath = normalizeCachePath(url);
  return !CFG.dynamic.cache.exclude.some((excluded) => normalizeCachePath(excluded) === cachePath);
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
  return minifyAsset(html, 'text/html', [reqUrl, routeKey]);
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
    res.setHeader('Content-Type', getContentType(type));
    res.end(content);
    logRequest(req, code, note, performance.now() - startTime);
  };

  // `OPTIONS *` has no path, and the standard Request does not support TRACE:
  if (CFG.dynamic.getResponseFn && req.url.startsWith('/') && req.method !== 'TRACE') {
    let { request, code, message } = await createRequest(req, CFG.dynamic.maxBodySize);
    if (!request) {
      res.setHeader('Connection', 'close');
      respond('text/plain', message, 'rejected', code);
      return;
    }
    let response = await CFG.dynamic.getResponseFn(request);
    if (response) {
      await sendResponse(res, response);
      logRequest(req, response.status, 'answered', performance.now() - startTime);
      return;
    }
  }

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

  let filePath = isAssetRequest ? resolveRequestPath(urlPath, CFG.dynamic.baseDir) : null;

  if (filePath && isFile(filePath)) {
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
            respond(mimeType, minifyAsset(fileTxt, mimeType, [req.url, filePath]), 'built');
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
    respond(mimeType, minifyAsset(fileContent.toString(), mimeType, [req.url, filePath]), 'file');
    return;
  }

  // Process pre-defined server routes. Their names can look like files, for example `/feed.xml/`:
  let reqPath = req.url.split('?')[0];
  reqPath.endsWith('/') || (reqPath += '/');
  let serverRoutes = isAssetRequest && !isFile(CFG.dynamic.routes) ? {} : await getRoutes();
  let isKnownRoute = !!serverRoutes[reqPath];
  if (isKnownRoute || (!isAssetRequest && serverRoutes[NOT_FOUND_ROUTE])) {
    try {
      let routeKey = isKnownRoute
        ? (await CFG.dynamic.getRouteFn(req.url, req.headers)) || reqPath
        : NOT_FOUND_ROUTE;
      let routeMdl = await import(getModuleUrl(serverRoutes[routeKey]));
      let html = await processHtmlPipeline(routeMdl, routeKey, req.url, req.headers);
      if (routeKey === NOT_FOUND_ROUTE) {
        respond('text/html', html, 'missing', 404);
      } else {
        respond('text/html', html, 'rendered');
      }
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
          'Content-Type': getContentType('text/plain'),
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
    if (CFG.log) {
      console.log(header('serve', getServerUrl(JSDAServer)));
    }
  });

  return JSDAServer;
}
