import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { PAGE, createProject, createTmpRoot, removeTmpRoot, runCli } from './_cli.js';

describe('build output', {
  concurrency: 4,
}, () => {
  before(createTmpRoot);
  after(removeTmpRoot);

  it('lists failed entries when nothing was written for the sitemap', async () => {
    let dir = createProject({
      'project.cfg.js': `export default { sitemap: { enabled: true, baseUrl: 'https://example.com' } };\n`,
      'src/static/index.html.js': `throw new Error('page boom');\n`,
    });
    let { code, stderr } = await runCli(dir, ['build']);

    assert.equal(code, 1);
    assert.match(stderr, /page boom/);
  });

  it('lists only pages of the current build in the sitemap, with valid URLs', async () => {
    let dir = createProject({
      'project.cfg.js': `export default { sitemap: { enabled: true, baseUrl: 'https://example.com' } };\n`,
      'src/static/index.html.js': PAGE,
      'src/static/a & b #1/index.html.js': PAGE,
      'src/static/copy-raw/страница.html': 'raw',
      'dist/deleted/index.html': 'earlier build',
    });
    let { code } = await runCli(dir, ['build']);

    assert.equal(code, 0);
    let sitemap = fs.readFileSync(path.join(dir, 'dist/sitemap.xml'), 'utf8');
    assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => url), [
      'https://example.com/',
      'https://example.com/a%20&amp;%20b%20%231/',
      `https://example.com/raw/${encodeURI('страница')}.html`,
    ]);
  });

  it('deletes files of earlier builds only with static.clean and only after a successful build', async () => {
    let dir = createProject({
      'src/static/index.html.js': PAGE,
      'src/static/report.pdf.js': PAGE,
      'src/static/own/index.html.js': `import fs from 'fs';
        fs.writeFileSync('./dist/own-file.txt', 'written by the page');
        export default '<h1>own</h1>';`,
      'dist/deleted/deep/index.html': 'earlier build',
      'dist/report.pdf': 'from build-pdf',
      'dist/own-file.txt': 'earlier build',
      'dist/.git/HEAD': 'ref',
    });
    let writeConfig = (clean, entryPatterns = ['index.*.js', '*.pdf.js']) => {
      fs.writeFileSync(path.join(dir, 'project.cfg.js'), `export default ${JSON.stringify({
        static: {
          clean,
          entryPatterns,
        },
      })};\n`);
    };
    let exists = (name) => fs.existsSync(path.join(dir, 'dist', name));

    writeConfig(false);
    await runCli(dir, ['build']);
    assert.ok(exists('deleted/deep/index.html'));

    writeConfig(true);
    fs.writeFileSync(path.join(dir, 'src/static/index.html.js'), `throw new Error('page boom');\n`);
    assert.equal((await runCli(dir, ['build'])).code, 1);
    assert.ok(exists('deleted/deep/index.html'));

    fs.writeFileSync(path.join(dir, 'src/static/index.html.js'), PAGE);
    let { stdout } = await runCli(dir, ['build']);
    assert.match(stdout, /^DONE {2}2 files, .*, 1 file of earlier builds deleted$/m);
    assert.ok(!exists('deleted'));
    for (let name of [
      'index.html',
      'own/index.html',
      'own-file.txt',
      'report.pdf',
      '.git/HEAD',
    ]) {
      assert.ok(exists(name), name);
    }
  });

  it('refuses to clean a folder with project sources', async () => {
    for (let [outputDir, sourceDir] of [
      ['./', './src/static'],
      ['../', './src/static'],
      ['./src', './src/static'],
      ['./src/static/dist', './src/static'],
    ]) {
      let dir = createProject({
        'project.cfg.js': `export default { static: ${JSON.stringify({
          outputDir,
          sourceDir,
          clean: true,
        })} };\n`,
        'src/static/index.html.js': PAGE,
      });
      let { code, stderr } = await runCli(dir, ['build']);
      assert.equal(code, 1, outputDir);
      assert.match(stderr, /static\.clean needs an output folder/);
      assert.ok(fs.existsSync(path.join(dir, 'package.json')));
    }
  });

  it('fails without a source folder unless the project only copies files', async () => {
    let dir = createProject({
      'files/a.txt': 'a',
    });
    let empty = await runCli(dir, ['build']);
    assert.equal(empty.code, 1);
    assert.match(empty.stderr, /Source folder not found: \.\/src\/static/);

    fs.writeFileSync(path.join(dir, 'project.cfg.js'), `export default { static: { copy: [{ from: './files', to: './' }] } };\n`);
    let copy = await runCli(dir, ['build']);
    assert.equal(copy.code, 0);
    assert.equal(copy.stderr, '');
    assert.ok(fs.existsSync(path.join(dir, 'dist/a.txt')));
  });

  it('minifies SVG entries unless minify.svg is off', async () => {
    let dir = createProject({
      'src/static/index.svg.js': `export default '<svg>\\n  <!-- note -->\\n  <path/>\\n</svg>';\n`,
    });
    let read = () => fs.readFileSync(path.join(dir, 'dist/index.svg'), 'utf8');
    await runCli(dir, ['build']);
    assert.equal(read(), '<svg><path/></svg>');

    fs.writeFileSync(path.join(dir, 'project.cfg.js'), 'export default { minify: { svg: false } };\n');
    await runCli(dir, ['build']);
    assert.match(read(), /<!-- note -->/);
  });
});
