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

/**
 * @param {String} tag
 * @returns {String[]} SSR imports with this component only
 */
function writeComponent(tag) {
  let filePath = path.join(tmpRoot, tag + '.js');
  fs.writeFileSync(filePath, COMPONENT_SOURCE.replace('session-badge', tag));
  return [
    './' + path.relative(process.cwd(), filePath),
  ];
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

  it('imports the components of every page once when pages are opened in turn', async () => {
    let otherImports = writeComponent('other-badge');
    for (let i = 0; i < 3; i++) {
      assert.match(await renderBadge(), /<span>Badge<\/span>/);
      assert.match(await wcSsr('<other-badge></other-badge>', {
        imports: otherImports,
      }), /<span>Badge<\/span>/);
    }
    assert.equal(globalThis.__jsdaSessionEvaluations, 2);
  });

  it('does not render components that only another page imports', async () => {
    let otherImports = writeComponent('other-badge');
    await renderBadge();
    let options = {
      imports: otherImports,
    };
    await wcSsr('<other-badge></other-badge>', options);

    assert.equal(await wcSsr('<session-badge></session-badge>', options), '<session-badge></session-badge>');
  });

  it('reopens only the session with the changed file', async () => {
    let options = {
      imports: writeComponent('other-badge'),
    };
    await renderBadge();
    await wcSsr('<other-badge></other-badge>', options);
    let later = new Date(Date.now() + 5000);
    fs.utimesSync(componentPath, later, later);

    await renderBadge();
    assert.equal(globalThis.__jsdaSessionEvaluations, 3);
    await wcSsr('<other-badge></other-badge>', options);
    assert.equal(globalThis.__jsdaSessionEvaluations, 3);
  });

  it('does not keep page data for the next visitor when pages are opened in turn', async () => {
    let options = {
      imports: [
        './node_modules/@symbiotejs/symbiote/html-app/index.js',
      ],
    };
    let renderName = (name) => wcSsr(`
      <sym-context ctx="VISITOR">
        <script type="application/json">{"name":"${name}"}</script>
        <b bind="textContent: name"></b>
      </sym-context>
    `, options);

    assert.match(await renderName('Ann'), />Ann<\/b>/);
    await renderBadge();
    assert.match(await renderName('Bob'), />Bob<\/b>/);
  });

  it('reuses list item classes when pages are opened in turn', async () => {
    let filePath = path.join(tmpRoot, 'session-list.js');
    fs.writeFileSync(filePath, `
      import Symbiote, { html } from '@symbiotejs/symbiote';

      class SessionList extends Symbiote {
        init$ = {
          items: [{ label: 'One' }],
        };
      }

      SessionList.template = html\`
        <ul itemize="items"><template><li>{{label}}</li></template></ul>
      \`;
      SessionList.reg('session-list');
    `);
    let renderList = () => wcSsr('<session-list></session-list>', {
      imports: [
        './' + path.relative(process.cwd(), filePath),
      ],
    });

    let list = await renderList();
    assert.match(list, /<sym-item-\d+.*One/);
    await renderBadge();
    assert.equal(await renderList(), list);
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
