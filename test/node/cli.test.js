import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from '../../cli/parseArgs.js';

describe('parseArgs', () => {
  it('should parse command', () => {
    let { command, flags } = parseArgs(['serve']);
    assert.equal(command, 'serve');
    assert.deepEqual(flags, {});
  });

  it('should parse boolean flags', () => {
    let { command, flags } = parseArgs(['--help']);
    assert.equal(command, '');
    assert.equal(flags.help, true);
  });

  it('should parse key=value flags', () => {
    let { command, flags } = parseArgs(['serve', '--port=8080']);
    assert.equal(command, 'serve');
    assert.equal(flags.port, '8080');
  });

  it('should parse multiple flags', () => {
    let { command, flags } = parseArgs(['build', '--output=./public', '--help']);
    assert.equal(command, 'build');
    assert.equal(flags.output, './public');
    assert.equal(flags.help, true);
  });

  it('should parse --version flag', () => {
    let { flags } = parseArgs(['--version']);
    assert.equal(flags.version, true);
  });

  it('should handle empty args', () => {
    let { command, flags } = parseArgs([]);
    assert.equal(command, '');
    assert.deepEqual(flags, {});
  });

  it('should parse values after a space and short options', () => {
    assert.deepEqual(parseArgs(['build', '--output', './public']).flags, { output: './public' });
    assert.deepEqual(parseArgs(['--port', '8080', 'serve']), { command: 'serve', flags: { port: '8080' } });
    assert.equal(parseArgs(['-h']).flags.help, true);
    assert.equal(parseArgs(['-v']).flags.version, true);
  });

  it('should reject wrong usage with a readable message', () => {
    /** @type {[string[], RegExp][]} */
    let cases = [
      [['server'], /Unknown command "server"\. Did you mean "serve"\?/],
      [['constructor'], /Unknown command "constructor"\.\n/],
      [['serve', '--prot=1'], /Unknown option "--prot"\. Did you mean "--port"\?/],
      [['serve', '-p', '1'], /Unknown option "-p"/],
      [['build', '--output'], /"--output" needs a value/],
      [['build', '--output='], /"--output" needs a value/],
      [['build', '--output', '--help'], /"--output" needs a value/],
      [['serve', '--port=abc'], /"--port" needs a number/],
      [['serve', '--port=70000'], /"--port" needs a number/],
      [['build', '--port=1'], /"build" does not support "--port"/],
      [['build', './public'], /Unexpected argument "\.\/public"/],
    ];
    for (let [argv, message] of cases) {
      assert.throws(() => parseArgs(argv), message, argv.join(' '));
    }
  });
});
