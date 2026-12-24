import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import { once } from 'events';
import { pipeline } from 'stream';
import { Log } from '../node/Log.js';
import { LiveReload } from './LiveReload.js';
import MIME_TYPES from './MIME_TYPES.js';
import { getContentType } from './contentType.js';
import { getServerUrl } from './getServerUrl.js';
import { logRequest } from './requestLog.js';
import { decodePath, isDirectory, isFile, resolveRequestPath } from './resolveRequestPath.js';

const LAST_PORT = 65535;

/** @type {Object<string, string>} */
const PREVIEW_TYPES = {
  ...MIME_TYPES,
  avif: 'image/avif',
  md: 'text/markdown',
  txt: 'text/plain',
  webmanifest: 'application/manifest+json',
  woff: 'font/woff',
  woff2: 'font/woff2',
  xml: 'application/xml',
};

/**
 * macOS lets two servers share a port on different addresses. Then `localhost` can open the other one.
 * @param {Number} port
 * @returns {Promise<Boolean>}
 */
async function isPortBusy(port) {
  let socket = net.connect(port, 'localhost');
  try {
    await once(socket, 'connect');
    return true;
  } catch {
    return false;
  } finally {
    socket.destroy();
  }
}

/**
 * Finds the file the way static hostings do: `index.html` for folders and `about.html` for `/about`.
 * @param {String} filePath
 * @returns {String | null}
 */
function findFile(filePath) {
  let candidates = [
    filePath,
    path.join(filePath, 'index.html'),
    filePath + '.html',
  ];
  return candidates.find(isFile) || null;
}

/**
 * @typedef {Object} ByteRange
 * @property {Number} start
 * @property {Number} end Included, as in the header
 */

/**
 * Safari plays media only from servers that support ranges.
 * @param {String | undefined} rangeHeader
 * @param {Number} size
 * @returns {ByteRange | null} null when the whole file should be sent
 */
function parseRange(rangeHeader, size) {
  let [, first, last] = rangeHeader?.match(/^bytes=(\d*)-(\d*)$/) || [];
  if (!first && !last) return null;
  let start = first ? Number(first) : Math.max(size - Number(last), 0);
  let end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  return {
    start,
    end,
  };
}

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {String} filePath
 */
function sendFile(req, res, filePath) {
  let { size } = fs.statSync(filePath);
  let range = parseRange(req.headers.range, size);
  res.setHeader('Accept-Ranges', 'bytes');
  if (range && range.start > range.end) {
    res.writeHead(416, {
      'Content-Range': `bytes */${size}`,
    }).end();
    return;
  }
  if (range) {
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
  }
  res.setHeader('Content-Length', range ? range.end - range.start + 1 : size);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  // A failed read, for example of a file that a rebuild replaces, closes the connection.
  pipeline(fs.createReadStream(filePath, range || {}), res, () => {});
}

/**
 * Pages get the live reload script. HTML that scripts load with `fetch` or that is shown in frames stays as built.
 * @param {http.IncomingMessage} req
 * @returns {Boolean}
 */
function isPageRequest(req) {
  let destination = req.headers['sec-fetch-dest'];
  return !destination || destination === 'document';
}

/**
 * Serves a build output folder for development.
 * @param {Object} options
 * @param {String} options.root
 * @param {String} options.host
 * @param {Number} options.port The next free port is used when it is busy
 * @returns {{ server: http.Server, reload: () => void }}
 */
export function createPreviewServer({ root, host, port }) {
  let liveReload = new LiveReload();

  /**
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   * @param {String} filePath
   */
  let sendOutput = (req, res, filePath) => {
    let extension = path.extname(filePath).slice(1).toLowerCase();
    res.setHeader('Content-Type', getContentType(PREVIEW_TYPES[extension] || 'application/octet-stream'));
    if (extension === 'html' && isPageRequest(req)) {
      res.end(fs.readFileSync(filePath, 'utf8') + liveReload.scriptTag);
      return;
    }
    sendFile(req, res, filePath);
  };

  /**
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   */
  let handleRequest = (req, res) => {
    let startTime = performance.now();
    res.setHeader('Cache-Control', 'no-store');

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, {
        'Allow': 'GET, HEAD',
      }).end();
      return;
    }

    let [rawPath, ...query] = req.url.split('?');
    if (liveReload.handle(rawPath, res)) return;

    let urlPath = decodePath(rawPath);
    let filePath = urlPath && resolveRequestPath(urlPath, root);
    if (filePath && !rawPath.endsWith('/') && isDirectory(filePath)) {
      // Relative, so the address keeps its host and folders.
      res.writeHead(301, {
        'Location': [`./${rawPath.split('/').pop()}/`, ...query].join('?'),
      }).end();
      return;
    }

    let outputFile = filePath && findFile(filePath);
    if (outputFile) {
      sendOutput(req, res, outputFile);
      return;
    }

    res.statusCode = 404;
    let notFoundPage = path.join(root, '404.html');
    if (isFile(notFoundPage)) {
      sendOutput(req, res, notFoundPage);
    } else {
      res.setHeader('Content-Type', getContentType('text/plain'));
      res.end('404');
    }
    logRequest(req, 404, 'missing', performance.now() - startTime);
  };

  let server = http.createServer((req, res) => {
    try {
      handleRequest(req, res);
    } catch (err) {
      Log.err('Preview error:', req.url, err);
      res.statusCode = 500;
      res.end('PREVIEW ERROR');
    }
  });

  let listen = async () => {
    while (port < LAST_PORT && await isPortBusy(port)) port++;
    server.listen(port, host);
  };

  server.on('error', (err) => Log.err('Preview server:', err.message));
  server.on('listening', () => Log.info('Preview:', getServerUrl(server)));
  listen();

  return {
    server,
    reload: () => liveReload.reload(),
  };
}
