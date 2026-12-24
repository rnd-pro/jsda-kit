/** @typedef {import('./buildFailures.js').BuildFailure} BuildFailure */

/**
 * @typedef {Object} FailureGroup
 * @property {String} message
 * @property {BuildFailure['location']} location
 * @property {String[]} sources
 */

const MAX_LISTED_SOURCES = 10;

/**
 * Failures with the same cause are reported once, because one broken shared module can fail many entries.
 * @param {BuildFailure[]} failures
 * @returns {FailureGroup[]}
 */
export function groupFailures(failures) {
  /** @type {Map<String, FailureGroup>} */
  let groups = new Map();
  for (let { source, message, location } of failures) {
    let key = JSON.stringify([message, location]);
    if (!groups.has(key)) {
      groups.set(key, {
        message: message.trim(),
        location,
        sources: [],
      });
    }
    groups.get(key).sources.push(source);
  }
  return [...groups.values()].map((group) => ({
    ...group,
    sources: [...new Set(group.sources)].sort(),
  }));
}

/**
 * @param {BuildFailure['location']} location
 * @returns {String}
 */
export function formatLocation({ file, line, column }) {
  return [file, line, column].filter(Boolean).join(':');
}

/**
 * @param {String[]} sources
 * @returns {String[]}
 */
export function listSources(sources) {
  let hiddenCount = sources.length - MAX_LISTED_SOURCES;
  return hiddenCount > 0
    ? [...sources.slice(0, MAX_LISTED_SOURCES), `and ${hiddenCount} more`]
    : sources;
}

/**
 * @param {BuildFailure[]} failures
 * @returns {String} For example "3 sources failed"
 */
export function countFailedSources(failures) {
  let { size } = new Set(failures.map(({ source }) => source));
  return `${size} ${size === 1 ? 'source' : 'sources'} failed`;
}

export class BuildError extends Error {

  /**
   * @param {BuildFailure[]} failures
   * @param {{ fileCount: Number, duration: Number }} stats
   */
  constructor(failures, stats) {
    let details = groupFailures(failures).map(({ message, location, sources }) => [
      message + (location ? ` (${formatLocation(location)})` : ''),
      ...listSources(sources).map((source) => '  ' + source),
    ].join('\n'));
    super(`${countFailedSources(failures)}\n\n${details.join('\n\n')}`);
    this.name = 'BuildError';
    this.failures = failures;
    this.stats = stats;
  }

}
