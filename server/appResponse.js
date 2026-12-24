import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/**
 * @param {import('http').IncomingMessage} req
 * @param {Number} limit
 * @returns {Promise<Buffer<ArrayBuffer> | null>} Nothing when the body is larger than the limit
 */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > limit) {
      resolve(null);
      return;
    }
    /** @type {Buffer[]} */
    let chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        // The rest is still received but not kept, so the client can read the answer:
        chunks = [];
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/**
 * Standard form of a Node.js request
 * @param {import('http').IncomingMessage} req
 * @param {Number} maxBodySize
 * @returns {Promise<{ request?: Request, code?: Number, message?: String }>} Code and message of a rejected request
 */
export async function createRequest(req, maxBodySize) {
  // Not `new URL(req.url, base)`: it takes another host from a path such as `//example.com/`.
  let url = `http://${req.headers.host || 'localhost'}${req.url}`;
  if (!URL.canParse(url)) {
    return {
      code: 400,
      message: 'Malformed URL',
    };
  }
  /** @type {Buffer<ArrayBuffer> | null | undefined} */
  let body;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    body = await readBody(req, maxBodySize);
    if (!body) {
      return {
        code: 413,
        message: 'Request body is too large',
      };
    }
  }
  return {
    request: new Request(url, {
      method: req.method,
      headers: /** @type {Record<string, string>} */ (req.headers),
      body,
    }),
  };
}

/**
 * @param {import('http').ServerResponse} res
 * @param {Response} response
 */
export async function sendResponse(res, response) {
  if (!(response instanceof Response)) {
    throw new TypeError('dynamic.getResponseFn must return a Response or nothing. Type: ' + typeof response);
  }
  res.statusCode = response.status;
  res.statusMessage = response.statusText;
  for (let [name, value] of response.headers) {
    res.appendHeader(name, value);
  }
  if (!response.body || res.req.method === 'HEAD') {
    res.end();
    await response.body?.cancel();
    return;
  }
  try {
    await pipeline(Readable.fromWeb(/** @type {any} */ (response.body)), res);
  } catch (err) {
    // A visitor who leaves before the end is not an error:
    if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err;
  }
}
