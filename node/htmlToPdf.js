import CFG from '../cfg/CFG.js';

/** @type {Promise<any> | null} */
let pdfBrowserPromise = null;
let importOptional = Function('specifier', 'return import(specifier)');

/**
 * @returns {Promise<any>}
 */
async function getPdfBrowser() {
  if (!pdfBrowserPromise) {
    pdfBrowserPromise = (async () => {
      try {
        let puppeteer = await importOptional('puppeteer');
        return await puppeteer.default.launch(CFG.static.pdf?.launchOptions || {});
      } catch (error) {
        pdfBrowserPromise = null;
        let code = error && typeof error === 'object' && 'code' in error
          ? /** @type {{ code?: string }} */ (error).code
          : '';
        if (code === 'ERR_MODULE_NOT_FOUND') {
          throw new Error('Puppeteer is required to generate PDF entries. Install it in your project with: npm install -D puppeteer');
        }
        throw error;
      }
    })();
  }
  return pdfBrowserPromise;
}

export async function closePdfBrowser() {
  if (!pdfBrowserPromise) return;
  let browserPromise = pdfBrowserPromise;
  pdfBrowserPromise = null;
  try {
    let browser = await browserPromise;
    await browser.close();
  } catch {
    // Preserve the original render/import failure.
  }
}

/**
 * @param {String} html
 * @param {Object} [endpointPdfOptions]
 * @returns {Promise<Buffer>}
 */
export async function htmlToPdf(html, endpointPdfOptions = {}) {
  let browser = await getPdfBrowser();
  let page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: CFG.static.pdf?.waitUntil || 'load' });
    let pdfOptions = {
      printBackground: true,
      ...(CFG.static.pdf?.options || {}),
      ...endpointPdfOptions,
    };
    return Buffer.from(await page.pdf(pdfOptions));
  } finally {
    await page.close();
  }
}
