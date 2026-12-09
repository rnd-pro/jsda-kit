import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cssMin } from '../../node/cssMin.js';

describe('cssMin', () => {
  it('should minify CSS', () => {
    let input = `
      body {
        color: red;
        background: blue;
      }
    `;
    let result = cssMin(input);
    assert.ok(result.length < input.length);
    assert.ok(result.includes('color'));
  });

  it('should handle empty input', () => {
    let result = cssMin('');
    assert.equal(result, '');
  });

  it('should keep a standard property next to its vendor-prefixed form', () => {
    assert.equal(
      cssMin('a { backdrop-filter: blur(1px); -webkit-backdrop-filter: blur(1px); }'),
      'a{backdrop-filter:blur(1px);-webkit-backdrop-filter:blur(1px)}',
    );
  });

  it('should keep fallback values', () => {
    assert.equal(
      cssMin('a { color: red; color: color(display-p3 1 0 0); }'),
      'a{color:red;color:color(display-p3 1 0 0)}',
    );
  });
});
