import { readFileSync, statSync } from 'fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'url';
import { SSR } from '@symbiotejs/symbiote/node/SSR.js';
import { Log } from './Log.js';
import pth from './pth.js';

let ssrImportId = 0;

/**
 * @typedef {Object} WcSsrOptions
 * @property {Object<string, string>} [data] Data to inject before SSR
 * @property {string} [openToken] Token open delimiter (default: '{[')
 * @property {string} [closeToken] Token close delimiter (default: ']}')
 * @property {string[]} [imports] Component module paths to import for SSR
 * @property {{ nonce?: string }} [ssrOptions] Options passed to SSR.processHtml
 * @property {boolean} [strict] Throw when a component import or the render fails, instead of a warning and HTML as is
 */

/**
 * @typedef {Object} SsrModule
 * @property {string} url
 * @property {string} failureMessage
 * @property {string} failureTarget
 */

/**
 * @typedef {Object} SsrFailure
 * @property {string} title
 * @property {string} target
 * @property {string} modulePath
 * @property {any} error
 */

/**
 * One SSR environment with its imported components, reused while the imported files stay unchanged.
 * Its globals (document, window, and others) are present only during a render.
 * @typedef {Object} SsrSession
 * @property {string} key
 * @property {SsrFailure[]} importFailures
 * @property {PropertyKey[]} globalNames Globals added by SSR.init()
 * @property {Map<PropertyKey, PropertyDescriptor>} suspendedGlobals
 */

/** @type {SsrSession | null} */
let session = null;

/**
 * Resolves component modules in import order. Barrel files contribute their relative
 * re-exports and imports first, so `.reg()` calls run against the session's DOM.
 *
 * @param {string[]} imports
 * @returns {{ modules: SsrModule[], failures: SsrFailure[] }}
 */
function resolveSsrModules(imports) {
  /** @type {SsrModule[]} */
  let modules = [];
  /** @type {SsrFailure[]} */
  let failures = [];
  for (let imp of imports) {
    let fileUrl = pth(imp, true);
    /** @type {string} */
    let source;
    try {
      source = readFileSync(fileURLToPath(fileUrl), 'utf8');
    } catch (e) {
      failures.push({
        title: '[WC SSR] Cannot read import:',
        target: imp,
        modulePath: imp,
        error: e,
      });
      continue;
    }

    // Detect barrel-style re-exports only (not local imports for own use):
    let barrelSpecifiers = new Set();
    let match;

    // 1) `export ... from './path'` — re-export patterns
    let exportFromRe = /^\s*export\s+.*?from\s+['"](\.[^'"]+)['"]/gm;
    while ((match = exportFromRe.exec(source)) !== null) {
      barrelSpecifiers.add(match[1]);
    }

    // 2) Side-effect: `import './path'` (no binding, no `from` keyword)
    let sideEffectRe = /^\s*import\s+['"](\.[^'"]+)['"]/gm;
    while ((match = sideEffectRe.exec(source)) !== null) {
      barrelSpecifiers.add(match[1]);
    }

    // 3) `import <bindings> from './path'` — import-then-export barrels & multi-line imports
    let importFromRe = /\bfrom\s+['"](\.[^'"]+)['"]/gm;
    while ((match = importFromRe.exec(source)) !== null) {
      barrelSpecifiers.add(match[1]);
    }

    for (let specifier of barrelSpecifiers) {
      modules.push({
        url: new URL(specifier, fileUrl).href,
        failureMessage: '[WC SSR] Failed to import re-export:',
        failureTarget: specifier,
      });
    }

    // Always import the file itself — it may define its own components
    // alongside barrel re-exports
    modules.push({
      url: fileUrl,
      failureMessage: '[WC SSR] Failed to import:',
      failureTarget: imp,
    });
  }
  return {
    modules,
    failures,
  };
}

/**
 * @param {SsrModule[]} modules
 * @returns {string}
 */
function getSessionKey(modules) {
  return modules.map(({ url }) => {
    let stat = statSync(fileURLToPath(url), {
      throwIfNoEntry: false,
    });
    return url + '@' + (stat?.mtimeMs ?? 0);
  }).join('\n');
}

/**
 * Cache-busting gives each session fresh module instances that register in its own registry. When session modules
 * import each other, the hook points them to the same instances, so a component is not registered twice.
 * @param {SsrModule[]} modules
 * @returns {Promise<SsrFailure[]>}
 */
async function importSsrModules(modules) {
  let importQuery = '?ssr=' + ++ssrImportId;
  let sessionUrls = new Set(modules.map(({ url }) => url));
  let hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      let resolved = nextResolve(specifier, context);
      return context.parentURL?.endsWith(importQuery) && sessionUrls.has(resolved.url)
        ? {
          ...resolved,
          url: resolved.url + importQuery,
        }
        : resolved;
    },
  });
  /** @type {SsrFailure[]} */
  let failures = [];
  try {
    for (let { url, failureMessage, failureTarget } of modules) {
      try {
        await import(url + importQuery);
      } catch (e) {
        failures.push({
          title: failureMessage,
          target: failureTarget,
          modulePath: fileURLToPath(url),
          error: e,
        });
      }
    }
  } finally {
    hooks.deregister();
  }
  return failures;
}

/**
 * @param {SsrFailure[]} failures
 */
function warnAboutFailures(failures) {
  failures.forEach(({ title, target, error }) => Log.warn(title, target, error?.message ?? error));
}

/**
 * @param {SsrFailure[]} failures
 */
function throwOnFailures(failures) {
  if (!failures.length) return;
  let errors = failures.map(({ target, modulePath, error }) => {
    let message = `Cannot load ${target} for SSR: ${error?.message ?? error}`;
    return Object.assign(new Error(message, { cause: error }), {
      modulePath,
    });
  });
  throw new AggregateError(errors, errors.map(({ message }) => message).join('\n'));
}

function suspendSessionGlobals() {
  for (let name of session.globalNames) {
    let descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    if (descriptor) {
      session.suspendedGlobals.set(name, descriptor);
      Reflect.deleteProperty(globalThis, name);
    }
  }
}

function resumeSessionGlobals() {
  for (let [name, descriptor] of session.suspendedGlobals) {
    Object.defineProperty(globalThis, name, descriptor);
  }
  session.suspendedGlobals.clear();
}

/**
 * Leaves the new session's globals in place for the render that follows.
 * @param {string} key
 * @param {SsrModule[]} modules
 */
async function openSession(key, modules) {
  closeSession();
  let globalsBefore = new Set(Reflect.ownKeys(globalThis));
  await SSR.init();
  session = {
    key,
    importFailures: [],
    globalNames: Reflect.ownKeys(globalThis).filter((name) => !globalsBefore.has(name)),
    suspendedGlobals: new Map(),
  };
  session.importFailures = await importSsrModules(modules);
}

/**
 * Expects the session's globals to be suspended.
 */
function closeSession() {
  if (!session) return;
  session = null;
  SSR.destroy();
}

/** @type {Promise<void>} */
let _ssrLock = Promise.resolve();

/**
 * Serializes SSR work — SSR.init/processHtml/destroy use shared global state.
 * @template T
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
async function withSsrLock(task) {
  /** @type {() => void} */
  let unlock = () => {};
  let prev = _ssrLock;
  _ssrLock = new Promise((resolve) => { unlock = resolve; });
  await prev;
  try {
    return await task();
  } finally {
    unlock();
  }
}

/**
 * @param {String} html
 * @param {string[]} imports
 * @param {{ nonce?: string }} ssrOptions
 * @param {boolean} strict
 * @returns {Promise<String>}
 */
async function renderInSession(html, imports, ssrOptions, strict) {
  let { modules, failures } = resolveSsrModules(imports);
  let key = getSessionKey(modules);
  try {
    if (session?.key === key) {
      resumeSessionGlobals();
    } else {
      await openSession(key, modules);
      strict || warnAboutFailures(session.importFailures);
    }
    if (strict) {
      throwOnFailures([
        ...failures,
        ...session.importFailures,
      ]);
    } else {
      warnAboutFailures(failures);
    }
    return await SSR.processHtml(html, ssrOptions);
  } finally {
    if (session) {
      suspendSessionGlobals();
    } else {
      SSR.destroy();
    }
  }
}

/**
 * Render HTML with Web Component SSR using Symbiote.js SSR engine.
 * Injects data tokens first, then processes custom elements via SSR.processHtml().
 * Calls with the same imports reuse one SSR session until an imported file changes.
 * Call closeSsrSession() before using SSR.init()/SSR.destroy() directly in the same process.
 *
 * @param {String} html HTML with Custom Elements to render
 * @param {WcSsrOptions} [options]
 * @returns {Promise<String>} Rendered HTML string
 */
export async function wcSsr(html, options = {}) {
  let {
    data = {},
    openToken = '{[',
    closeToken = ']}',
    imports = [],
    ssrOptions = {},
    strict = false,
  } = options;

  // Pre-pass: inject data tokens
  for (let key in data) {
    html = html.replaceAll(openToken + key + closeToken, data[key]);
  }

  // Check if there are any custom elements to process
  if (!/\<[a-z]+-[\w-]+/.test(html)) {
    return html;
  }

  return withSsrLock(async () => {
    try {
      if (imports.length) {
        return await renderInSession(html, imports, ssrOptions, strict);
      }
      closeSession();
      return await SSR.processHtml(html, ssrOptions);
    } catch (e) {
      if (strict) throw e;
      Log.warn('[WC SSR] SSR processing failed:', e.message);
      return html;
    }
  });
}

/**
 * Releases the reused SSR session and its DOM.
 * @returns {Promise<void>}
 */
export function closeSsrSession() {
  return withSsrLock(async () => {
    closeSession();
  });
}

export { SSR };
