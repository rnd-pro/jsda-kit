import { build } from './build.js';
import { printError } from './terminal/printError.js';

const TERMINATED_EXIT_CODE = 143;

// Puppeteer only closes its browser on this signal, and then the interrupted build would report a failure.
process.once('SIGTERM', () => process.exit(TERMINATED_EXIT_CODE));

try {
  await build({
    pdf: process.env.JSDA_PDF === '1',
  });
  process.exit(0);
} catch (e) {
  await printError(e);
  process.exit(1);
}
