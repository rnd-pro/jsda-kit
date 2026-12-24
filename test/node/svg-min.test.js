import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { svgMin } from '../../node/svgMin.js';

describe('svgMin', () => {
  it('removes comments and spaces between tags and keeps everything else', () => {
    let svg = '<svg viewBox="0 0 9 9">\n  <!-- a\n  b -->\n  <title>My  icon</title>\n  <linearGradient id="g"/>\n  <path d="M 0 0\n L 1 1"/>\n</svg>\n';
    assert.equal(svgMin(svg), '<svg viewBox="0 0 9 9"><title>My  icon</title><linearGradient id="g"/><path d="M 0 0\n L 1 1"/></svg>');
  });

  it('does not change images where spaces can be visible', () => {
    for (let content of [
      '<text><tspan>a</tspan> <tspan>b</tspan></text>',
      '<foreignObject> <p>a</p> </foreignObject>',
      '<style><![CDATA[ a > b {} ]]></style>',
      '<g xml:space="preserve"> <g/> </g>',
    ]) {
      let svg = `<svg>\n${content}\n</svg>\n`;
      assert.equal(svgMin(svg), svg);
    }
  });
});
