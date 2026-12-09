import esbuild from 'esbuild';

/**
 * Minifies CSS with esbuild, which keeps every declaration: a vendor-prefixed property next to its standard form and
 * fallback values before a newer syntax both stay. CSS that esbuild cannot parse is returned as is.
 * @param {String} css
 */
export function cssMin(css) {
  try {
    return esbuild.transformSync(css, {
      loader: 'css',
      minify: true,
    }).code.trimEnd();
  } catch {
    return css;
  }
}
