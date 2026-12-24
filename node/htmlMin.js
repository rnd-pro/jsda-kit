import { Buffer } from 'node:buffer';
import minifyHtml from '@minify-html/node';
import { cssMin } from './cssMin.js';

// The CSS minifier inside minify-html merges a property with its vendor-prefixed form and drops fallback values, so
// `<style>` elements go through `cssMin` instead. Comments and scripts are matched first, so a `<style>` written
// inside them stays as it is.
const STYLE_ELEMENT = /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script\s*>|(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi;

/** @param {String} html */
export function htmlMin(html) {
  let styled = html.replace(STYLE_ELEMENT, (match, open, css, close) => (open ? open + cssMin(css) + close : match));
  return minifyHtml.minify(Buffer.from(styled), {
    minify_css: false,
    minify_js: true,
    keep_comments: false,
    // Browsers ignore the closing tag of a custom element when `</p>` or `</li>` before it is missing
    keep_closing_tags: true,
  }).toString();
}
