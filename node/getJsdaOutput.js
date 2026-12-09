/**
 * Reads a JSDA module's output: its default export, or the awaited result of calling it when it is a function.
 * @param {{ default?: any }} jsdaMdl
 * @returns {Promise<any>}
 */
export async function getJsdaOutput(jsdaMdl) {
  let output = jsdaMdl.default;
  return typeof output === 'function' ? await output() : output;
}
