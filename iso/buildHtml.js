import { applyData } from './applyData.js';
import { htmlMin } from '../node/htmlMin.js';

/**
 * 
 * @param {String} template 
 * @param {Object<string, string>} data 
 */
export function buildHtml(template, data) {
  return htmlMin(applyData(template, data));
}
