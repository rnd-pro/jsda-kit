import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { htmlMin } from '../../node/htmlMin.js';

describe('htmlMin', () => {
  it('should minify HTML', () => {
    let result = htmlMin('<div>  <p>  hello  </p>  </div>');
    assert.ok(result.length <= '<div>  <p>  hello  </p>  </div>'.length);
    assert.ok(result.includes('hello'));
  });

  it('should strip comments', () => {
    let result = htmlMin('<!-- comment --><p>text</p>');
    assert.ok(!result.includes('comment'));
    assert.ok(result.includes('text'));
  });

  it('should handle empty input', () => {
    let result = htmlMin('');
    assert.equal(result, '');
  });

  it('should keep a standard property next to its vendor-prefixed form in style elements', () => {
    let result = htmlMin('<style>a { backdrop-filter: blur(1px); -webkit-backdrop-filter: blur(1px); }</style><p>text</p>');
    assert.ok(result.includes('<style>a{backdrop-filter:blur(1px);-webkit-backdrop-filter:blur(1px)}</style>'));
  });

  it('should keep a standard property next to its vendor-prefixed form in style attributes', () => {
    let result = htmlMin('<p style="backdrop-filter: blur(1px); -webkit-backdrop-filter: blur(1px)">text</p>');
    assert.ok(result.includes('backdrop-filter: blur(1px); -webkit-backdrop-filter: blur(1px)'));
  });

  it('should keep closing tags that end the content of a custom element', () => {
    let html = '<my-card><p>One</p></my-card><ul><my-item><li>Two</li></my-item></ul>';
    assert.equal(htmlMin(html), html);
  });

  it('should leave style elements inside scripts as they are', () => {
    let result = htmlMin('<script>console.log("<style>a { color: red }</style>");</script>');
    assert.ok(result.includes('<style>a { color: red }</style>'));
  });
});
