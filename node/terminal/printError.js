import { configError } from '../../cfg/CFG.js';
import { BuildError, countFailedSources, formatLocation, groupFailures, listSources } from '../BuildError.js';
import { describeFailures } from '../buildFailures.js';
import { codeFrame } from './codeFrame.js';
import { countFiles, formatTime, paint, tagLine } from './theme.js';

const INDENT = '   ';

/**
 * @param {ReturnType<typeof groupFailures>[0]} group
 * @param {NodeJS.WriteStream} stream
 * @returns {String}
 */
function formatGroup({ message, location, sources }, stream) {
  let isOnlySource = sources.length === 1 && (!location || location.file === sources[0]);
  let title = location ? formatLocation(location) : sources[0];
  let frame = location ? codeFrame(location, stream) : [];
  return [
    tagLine('FAIL', 'red', title, stream),
    '',
    ...(frame.length ? [...frame, ''] : []),
    INDENT + message.replaceAll('\n', '\n' + INDENT),
    '',
    ...(isOnlySource ? [] : [
      INDENT + paint('dim', 'Failed because of it:', stream),
      ...listSources(sources).map((source) => INDENT + '  ' + source),
      '',
    ]),
  ].join('\n');
}

/**
 * @param {import('../buildFailures.js').BuildFailure[]} failures
 * @param {String[]} [summary]
 */
function printFailures(failures, summary = []) {
  console.error([
    ...groupFailures(failures).map((group) => formatGroup(group, process.stderr)),
    ...summary.map((line) => INDENT + paint('dim', line, process.stderr) + '\n'),
  ].join('\n'));
}

/**
 * Reports an error that stops a command.
 * @param {any} error
 */
export async function printError(error) {
  if (error instanceof BuildError) {
    let { failures, stats } = error;
    printFailures(failures, [
      `${countFailedSources(failures)}, ${countFiles(stats.fileCount)} written in ${formatTime(stats.duration)}`,
    ]);
  } else if (error === configError) {
    printFailures(await describeFailures('project.cfg.js', error));
  } else {
    console.error(tagLine('FAIL', 'red', error.message, process.stderr));
  }
}
