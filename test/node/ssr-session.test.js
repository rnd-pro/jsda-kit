import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { wcSsr, closeSsrSession } from '../../node/wcSsr.js';

let tmpRoot;
let componentPath;
let imports;

const COMPONENT_SOURCE = `
import Symbiote, { html } from '@symbiotejs/symbiote';

globalThis.__jsdaSessionEvaluations = (globalThis.__jsdaSessionEvaluations || 0) + 1;

class SessionBadge extends Symbiote {
  init$ = {
    label: 'Badge',
  };
}

SessionBadge.template = html\`<span>{{label}}</span>\`;
SessionBadge.reg('session-badge');
`;

/**
 * @returns {Promise<String>}
 */
function renderBadge() {
  return wcSsr('<session-badge></session-badge>', {
    imports,
  });
}

describe('wcSsr session reuse', () => {
  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(process.cwd(), 'tmp-jsda-ssr-session-'));
    componentPath = path.join(tmpRoot, 'session-badge.js');
    fs.writeFileSync(componentPath, COMPONENT_SOURCE);
    imports = [
      './' + path.relative(process.cwd(), componentPath),
    ];
    globalThis.__jsdaSessionEvaluations = 0;
  });

  afterEach(async () => {
    await closeSsrSession();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('imports components once for repeated renders and hides DOM globals between them', async () => {
    assert.match(await renderBadge(), /<span>Badge<\/span>/);
    assert.equal(typeof globalThis.document, 'undefined');
    assert.equal(typeof globalThis.window, 'undefined');

    assert.match(await renderBadge(), /<span>Badge<\/span>/);
    assert.equal(globalThis.__jsdaSessionEvaluations, 1);
    assert.equal(typeof globalThis.customElements, 'undefined');
  });

  it('starts a new session after an imported file changes', async () => {
    await renderBadge();
    let later = new Date(Date.now() + 5000);
    fs.utimesSync(componentPath, later, later);

    assert.match(await renderBadge(), /<span>Badge<\/span>/);
    assert.equal(globalThis.__jsdaSessionEvaluations, 2);
  });

  it('renders again after the session is closed', async () => {
    await renderBadge();
    await closeSsrSession();

    assert.match(await renderBadge(), /<span>Badge<\/span>/);
    assert.equal(globalThis.__jsdaSessionEvaluations, 2);
  });

  it('evaluates a component once when a barrel and another component also import it', async () => {
    fs.writeFileSync(path.join(tmpRoot, 'wrapper.js'), `
      import './session-badge.js';
      export default 1;
    `);
    fs.writeFileSync(path.join(tmpRoot, 'barrel.js'), `
      export * from './session-badge.js';
      export * from './wrapper.js';
    `);
    imports = [
      './' + path.relative(process.cwd(), path.join(tmpRoot, 'barrel.js')),
    ];

    assert.match(await renderBadge(), /<span>Badge<\/span>/);
    assert.equal(globalThis.__jsdaSessionEvaluations, 1);

    await closeSsrSession();
    assert.match(await renderBadge(), /<span>Badge<\/span>/);
    assert.equal(globalThis.__jsdaSessionEvaluations, 2);
  });
});
