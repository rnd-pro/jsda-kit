/**
 * @typedef {Object} BuildFailure
 * @property {String} source Entry path, or the build step that failed
 * @property {String} message
 */

const MAX_LISTED_SOURCES = 10;

/**
 * Failures with the same message are listed once, because one broken shared module can fail many entries.
 * @param {BuildFailure[]} failures
 * @returns {String}
 */
function formatFailures(failures) {
  /** @type {Map<String, String[]>} */
  let sourcesByMessage = new Map();
  for (let { source, message } of failures) {
    sourcesByMessage.set(message, [
      ...(sourcesByMessage.get(message) || []),
      source,
    ]);
  }
  return [...sourcesByMessage].map(([message, sources]) => {
    let listed = sources.sort().slice(0, MAX_LISTED_SOURCES);
    let hiddenCount = sources.length - listed.length;
    return [
      '  ' + message.trim().replaceAll('\n', '\n  '),
      ...listed.map((source) => '    ' + source),
      ...(hiddenCount ? [`    and ${hiddenCount} more`] : []),
    ].join('\n');
  }).join('\n\n');
}

export class BuildError extends Error {

  /**
   * @param {BuildFailure[]} failures
   */
  constructor(failures) {
    let sourceLabel = failures.length === 1 ? 'source' : 'sources';
    super(`${failures.length} ${sourceLabel} failed\n\n${formatFailures(failures)}\n`);
    this.name = 'BuildError';
    this.failures = failures;
  }

}
