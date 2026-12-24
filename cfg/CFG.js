import fs from 'fs';
import { pathToFileURL } from 'url';
import pth from '../node/pth.js';

/**
 * @param {Object} target
 * @param {Object} source
 * @returns {Object}
 */
function deepMerge(target, source) {
  let result = { ...target };
  for (let key in source) {
    if (
      source[key] !== null
      && typeof source[key] === 'object'
      && !Array.isArray(source[key])
      && typeof result[key] === 'object'
      && result[key] !== null
      && !Array.isArray(result[key])
    ) {
      result[key] = deepMerge(result[key], source[key]);
    } else {
      result[key] = source[key];
    }
  }
  return result;
}

/** @type {JSDA_CFG} */
const defaults = {
  dynamic: {
    port: 3000,
    host: '127.0.0.1',
    routes: './src/dynamic/routes.js',
    cache: {
      inMemory: true,
      exclude: [],
    },
    getDataFn: async () => { return {} },
    getRouteFn: async () => '',
    getResponseFn: null,
    maxBodySize: 1048576,
    baseDir: './src/',
  },

  static: {
    outputDir: './dist',
    sourceDir: './src/static',
    port: 3001,
    host: '127.0.0.1',
    entryPatterns: ['index.js', 'index.*.js'],
    exclude: [],
    copy: [],
    watch: [],
    clean: false,
    workers: 0,
    pdf: {
      waitUntil: 'load',
      outputDir: '',
      launchOptions: {},
      options: {
        format: 'A4',
        printBackground: true,
        margin: {
          top: '16mm',
          right: '16mm',
          bottom: '16mm',
          left: '16mm',
        },
      },
    },
  },

  minify: {
    js: true,
    css: true,
    html: true,
    svg: true,
    exclude: [],
  },

  bundle: {
    js: true,
    css: true,
    exclude: [],
  },

  log: true,

  ssr: {
    enabled: false,
    imports: [],
    cspNonce: '',
  },

  importmap: {
    packageList: [],
    srcSchema: 'https://cdn.jsdelivr.net/npm/{pkg-name}/+esm',
    polyfills: false,
    preload: true,
  },

  markdown: {
    externalLinks: {
      enabled: true,
      target: '_blank',
      rel: 'noopener noreferrer',
      exclude: [],
    },
  },

  sitemap: {
    enabled: false,
    baseUrl: '',
    exclude: [],
    changefreq: '',
    priority: '',
    filename: 'sitemap.xml',
  },

}

/** @type {JSDA_CFG} */
let cfg = {...defaults};

/** @type {Error | null} */
let configError = null;

// Without project.cfg.js the defaults are used (zero-config mode)
let cfgPath = pth('project.cfg.js');
if (fs.existsSync(cfgPath)) {
  try {
    /** @type {JSDA_CFG} */
    let cfgObj = (await import(pathToFileURL(cfgPath).href)).default;
    cfg = deepMerge(defaults, cfgObj);
  } catch (e) {
    configError = new Error('Cannot load project.cfg.js: ' + (e?.message ?? e), {
      cause: e,
    });
  }
}

/**
 * Importing the configuration never throws, because tools that embed JSDA-Kit may run in a folder with an unrelated
 * or broken project.cfg.js. Commands that depend on the project configuration call this first.
 */
function assertConfig() {
  if (configError) throw configError;
}

if (process.env.JSDA_OUTPUT) {
  cfg.static.outputDir = process.env.JSDA_OUTPUT;
}

if (process.env.JSDA_PORT) {
  cfg.dynamic.port = Number(process.env.JSDA_PORT);
}

/**
 * @param {JSDA_CFG} c
 * @returns {boolean}
 */
function getSsrEnabled(c) {
  if (typeof c.ssr === 'boolean') return c.ssr;
  return !!c.ssr?.enabled;
}

/**
 * @param {JSDA_CFG} c
 * @returns {string[]}
 */
function getSsrImports(c) {
  if (typeof c.ssr === 'object' && c.ssr?.imports) return c.ssr.imports;
  return [];
}

/**
 * @param {JSDA_CFG} c
 * @returns {string}
 */
function getSsrNonce(c) {
  if (typeof c.ssr === 'object' && c.ssr?.cspNonce) return c.ssr.cspNonce;
  return '';
}

/**
 * @param {JSDA_CFG} c
 * @returns {boolean}
 */
function getSitemapEnabled(c) {
  if (typeof c.sitemap === 'boolean') return c.sitemap;
  return !!c.sitemap?.enabled;
}

/**
 * @param {JSDA_CFG} c
 * @returns {{ baseUrl: string, exclude: string[], changefreq: string, priority: string, filename: string }}
 */
function getSitemapConfig(c) {
  let d = /** @type {Required<Exclude<JSDA_CFG['sitemap'], boolean | undefined>>} */ (defaults.sitemap);
  if (typeof c.sitemap !== 'object' || !c.sitemap) return { ...d };
  /** @type {Partial<typeof d>} */
  let s = c.sitemap;
  return {
    baseUrl: s.baseUrl || d.baseUrl,
    exclude: s.exclude || d.exclude,
    changefreq: s.changefreq || d.changefreq,
    priority: s.priority || d.priority,
    filename: s.filename || d.filename,
  };
}

/**
 * @param {JSDA_CFG} c
 * @returns {Required<JSDA_CFG['markdown']>['externalLinks']}
 */
function getMarkdownExternalLinksConfig(c) {
  let d = defaults.markdown.externalLinks;
  let externalLinks = c.markdown?.externalLinks || {};
  return {
    enabled: externalLinks.enabled ?? d.enabled,
    target: externalLinks.target ?? d.target,
    rel: externalLinks.rel ?? d.rel,
    exclude: externalLinks.exclude || d.exclude,
  };
}

/**
 * @param {JSDA_CFG} c
 * @param {'js' | 'css' | 'html' | 'svg'} type
 * @param {String | String[]} [filePaths]
 * @returns {boolean}
 */
function isMinifyEnabled(c, type, filePaths = '') {
  if (!c.minify?.[type]) return false;
  let paths = Array.isArray(filePaths) ? filePaths : [filePaths];
  return !(c.minify.exclude || []).some((pattern) => paths.some((filePath) => filePath.includes(pattern)));
}

export { cfg, configError, assertConfig, defaults, deepMerge, getSsrEnabled, getSsrImports, getSsrNonce, getSitemapEnabled, getSitemapConfig, getMarkdownExternalLinksConfig, isMinifyEnabled };
export default cfg;
