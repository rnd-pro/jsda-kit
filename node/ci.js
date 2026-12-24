import { build } from './build.js';
import { printError } from './terminal/printError.js';

try {
  await build({
    pdf: process.env.JSDA_PDF === '1',
  });
  process.exit(0);
} catch (e) {
  await printError(e);
  process.exit(1);
}
