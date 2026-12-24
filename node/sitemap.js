import fs from 'fs';
import path from 'path';
import CFG, { getSitemapEnabled, getSitemapConfig } from '../cfg/CFG.js';
import { escapeMarkup } from '../iso/escapeMarkup.js';
import { Log } from './Log.js';
import { checkDirExists } from './checkDirExists.js';

/**
 * @param {String} urlPath
 * @returns {String}
 */
function normalizePath(urlPath) {
  if (urlPath.endsWith('/index.html')) {
    return urlPath.slice(0, -'index.html'.length);
  }
  return urlPath;
}

/**
 * @param {String} urlPath
 * @param {String[]} exclude
 * @returns {boolean}
 */
function isExcluded(urlPath, exclude) {
  return exclude.some((pattern) => urlPath.includes(pattern));
}

/**
 * @param {String} urlPath Path of file and folder names
 * @returns {String}
 */
function encodePath(urlPath) {
  return encodeURI(urlPath).replace(/[?#]/g, encodeURIComponent);
}

/**
 * @param {String} filePath
 * @returns {String}
 */
function getLastmod(filePath) {
  let stat = fs.statSync(filePath);
  return stat.mtime.toISOString().split('T')[0];
}

/**
 * @typedef {Object} SitemapEntry
 * @property {String} loc
 * @property {String} lastmod
 * @property {String} [changefreq]
 * @property {String} [priority]
 */

/**
 * @param {SitemapEntry[]} entries
 * @returns {String}
 */
export function buildSitemapXml(entries) {
  let urls = entries.map((e) => {
    let parts = [`    <loc>${escapeMarkup(e.loc)}</loc>`];
    if (e.lastmod) parts.push(`    <lastmod>${escapeMarkup(e.lastmod)}</lastmod>`);
    if (e.changefreq) parts.push(`    <changefreq>${escapeMarkup(e.changefreq)}</changefreq>`);
    if (e.priority) parts.push(`    <priority>${escapeMarkup(e.priority)}</priority>`);
    return `  <url>\n${parts.join('\n')}\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

/**
 * @param {String[]} outputPaths Files written by the build
 * @returns {Promise<{ outPath: String, size: Number } | null>} null when the sitemap is off or not configured
 */
export async function generateSitemap(outputPaths) {
  if (!getSitemapEnabled(CFG)) return null;

  let smCfg = getSitemapConfig(CFG);

  if (!smCfg.baseUrl) {
    Log.warn('Sitemap:', 'baseUrl is not set, skipping sitemap generation');
    return null;
  }

  let baseUrl = smCfg.baseUrl.replace(/\/+$/, '');
  let outputDir = CFG.static.outputDir;
  let htmlPaths = outputPaths
    .filter((filePath) => filePath.endsWith('.html'))
    .map((filePath) => '/' + path.relative(outputDir, filePath).split(path.sep).join('/'));

  /** @type {SitemapEntry[]} */
  let entries = [];

  for (let urlPath of htmlPaths) {
    let normalized = normalizePath(urlPath);
    if (isExcluded(normalized, smCfg.exclude)) continue;

    let filePath = path.join(outputDir, urlPath);
    let entry = {
      loc: baseUrl + encodePath(normalized),
      lastmod: getLastmod(filePath),
    };
    if (smCfg.changefreq) entry.changefreq = smCfg.changefreq;
    if (smCfg.priority) entry.priority = smCfg.priority;
    entries.push(entry);
  }

  entries.sort((a, b) => a.loc.localeCompare(b.loc));

  let xml = buildSitemapXml(entries);
  let outPath = path.join(outputDir, smCfg.filename);
  checkDirExists(outPath);
  fs.writeFileSync(outPath, xml);
  return {
    outPath,
    size: Buffer.byteLength(xml),
  };
}

export { normalizePath, isExcluded };
