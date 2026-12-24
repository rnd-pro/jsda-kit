# Static Site Generation (SSG)

JSDA-Kit's SSG pipeline converts ESM modules into static assets.

## How It Works

1. Scans `sourceDir` for files matching configured `entryPatterns`
2. Imports each module and reads its default export (string or function returning string)
3. Applies SSR (if `ssr: true`) for HTML files containing custom elements
4. Applies minification based on output type
5. Writes results to `outputDir`

## File Naming Convention

```
src/static/index.html.js  →  dist/index.html
src/static/style.css.js   →  dist/style.css
src/static/icon.svg.js    →  dist/icon.svg
src/static/app/index.js   →  dist/app/index.js  (bundled by esbuild)
```

Files named `index.js` (without a second extension) are treated as JavaScript bundles and processed by esbuild.

By default, JSDA scans `['index.js', 'index.*.js']`. Add more patterns when you want non-index files to generate output:

```js
export default {
  static: {
    entryPatterns: [
      'index.js',
      'index.*.js',
      '*.html.js',
      '*.xml.js',
      '*.pdf.js',
    ],
  },
};
```

```txt
src/static/about.html.js -> dist/about.html
src/static/feed.xml.js   -> dist/feed.xml
```

## Excluding Source Files and Folders

Use `static.exclude` to keep matching source files or whole folders out of SSG processing:

```js
export default {
  static: {
    exclude: [
      'drafts',
      'pages/private/**',
      '**/*.draft.html.js',
    ],
  },
};
```

Patterns are relative to `sourceDir`. A pattern without `/` matches a file or folder name at any depth. A path pattern matches from the source root, and a matching folder excludes everything below it.

For zero-config exclusion, prefix a folder name with `exclude-`:

```txt
src/static/exclude-drafts/index.html.js         # skipped
src/static/pages/exclude-preview/index.html.js  # skipped
```

Excluded paths are not rendered and are not copied from `copy-*` folders. Explicit `static.copy` rules are not filtered.

## HTML Page Example

```js
// src/static/index.html.js
export const ssrImports = [
  './src/components/app-header.js'
];

export default /*html*/ `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>My Site</title>
  <link rel="stylesheet" href="/style.css">
</head>
<body>
  <app-header></app-header>
  <h1>Welcome</h1>
  <script type="module" src="/app/index.js"></script>
</body>
</html>
`;
```

## Dynamic Content with Functions

Default exports can be functions, sync or async, for dynamic generation:

```js
// src/static/sitemap.xml.js
export default function() {
  let pages = ['/about', '/contact', '/blog'];
  return /*html*/ `<?xml version="1.0"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(p => `<url><loc>https://example.com${p}</loc></url>`).join('\n')}
</urlset>`;
}
```

## Build Command

```bash
npx jsda build
npx jsda build --output=./public
npx jsda build-pdf
```

`build` skips `.pdf.js` entries. Use `build-pdf` to generate regular static output and PDFs.

## Parallel Builds

Large sites can spread regular entries across worker threads:

```js
import os from 'os';

export default {
  static: {
    workers: Math.min(8, os.availableParallelism()),
  },
};
```

Each worker has its own module graph and SSR session, so parallel builds pay off for large sites and cost memory per worker. As a rough guide, a 1,200-page site built about 2x faster with 8 workers and a 4,000-page site about 3x faster, while a site with about 100 pages gained little. Sitemap generation, static copies, and PDF entries run in the main thread.

- Module state is per worker. Values computed when a module loads, such as a build timestamp used for cache busting, can differ between pages built in different workers. Derive them from something stable, such as an environment variable set before the build or a content hash.
- Workers receive the current configuration, including programmatic changes, except `dynamic`, which they load from `project.cfg.js`. Other settings must not contain functions.

## Cleaning the Output

By default, files of deleted or renamed pages stay in `outputDir`. Turn on `static.clean` to delete them after every successful build:

```js
export default {
  static: {
    clean: true,
  },
};
```

These files are kept:

- files that the build or your page code wrote during this build;
- PDFs of current `.pdf.js` entries, also when a regular build skips them;
- dotfiles, so the folder can be a Git checkout.

Everything else in `outputDir` is deleted, including files that you added there by hand. Put such files into a `copy-*` folder or a `static.copy` rule. The build stops before it writes anything when `outputDir` contains the project or its sources. `static.pdf.outputDir` is not cleaned.

## SSG Watcher

For development, the watcher rebuilds on file changes and previews the output directory at `http://localhost:3001`. Open pages reload after every successful build:

```bash
npx jsda ssg
npx jsda ssg-pdf
```

`ssg` skips PDFs for fast development builds. `ssg-pdf` watches and rebuilds regular output plus PDF files.

Each change starts a full rebuild after a short debounce. The watcher tracks `static.sourceDir`, `project.cfg.js`, the folders of `ssr.imports` files, and `static.copy` sources. Add other folders that pages import from, such as shared layouts or styles, to `static.watch`:

```js
export default {
  static: {
    watch: [
      './src/lib',
      './src/common-styles',
    ],
  },
};
```

Changes inside the output directories are ignored. Restart the watcher after changing watch-related settings.

A change during a build stops that build and starts a new one. After a failed build, open pages stay as they are until the next successful one.

### Preview

The preview finds files the way static hostings do: `index.html` for folders, `about.html` for `/about`, and the `404.html` of the site for missing pages. Dotfiles are not served, except `.well-known`. When the port is busy, the next free one is used, and the terminal shows the address.

The live reload script is added only to pages opened in a browser tab, never to the files in the output directory. A Content Security Policy has to allow scripts from the same origin (`'self'`) for it to run.

The preview accepts connections only from the same machine by default. To open it from other devices, set the host:

```js
export default {
  static: {
    port: 3001,
    host: '0.0.0.0',
  },
};
```

## PDF Generation

PDF entries use the `.pdf.js` extension and are generated with Puppeteer by `jsda build-pdf` and `jsda ssg-pdf`.

```js
// src/static/reports/annual.pdf.js
export const pdfOptions = {
  format: 'A4',
  margin: {
    top: '16mm',
    right: '16mm',
    bottom: '16mm',
    left: '16mm',
  },
};

export default () => `
  <!doctype html>
  <html>
    <body>
      <h1>Annual Report</h1>
    </body>
  </html>
`;
```

Install Puppeteer in projects that generate PDFs:

```bash
npm install -D puppeteer
```

PDF defaults live under `static.pdf`:

```js
export default {
  static: {
    pdf: {
      waitUntil: 'load',
      outputDir: '',
      options: {
        format: 'A4',
        printBackground: true,
        margin: {
          top: '16mm',
          right: '16mm',
          bottom: '16mm',
          left: '16mm',
        },
      },
    },
  },
};
```

When `pdf.outputDir` is set, PDFs are written there instead of `outputDir`. This is useful for committing generated PDFs and letting CI copy them into `dist` without running Puppeteer.

## Static Copy

Use `static.copy` to copy committed files or folders into `outputDir`:

```js
export default {
  static: {
    copy: [
      { from: './generated/pdf', to: './pdf' },
      { from: './src/static-files', to: './' },
    ],
  },
};
```

For zero-config colocated assets, use folders under `sourceDir` whose name starts with `copy-`. The prefix is stripped in the output path:

```txt
src/static/copy-assets/favicon.ico            -> dist/assets/favicon.ico
src/static/reports/copy-pdf/annual-report.pdf -> dist/reports/pdf/annual-report.pdf
```

Files inside `copy-*` folders are copied as raw files and are not processed as JSDA entries.

## Tagged Template Minification

During bundling, `html` and `css` tagged template literals are automatically minified using `esbuild-minify-templates`. Untagged templates are left untouched.

To exclude a specific template:

```js
/*! minify-templates-ignore */
let preserved = html`
  keep   this   spacing
`;
```

## Sitemap Generation

The build pipeline can automatically generate a `sitemap.xml` from the HTML pages of the current build, including copied ones. Pages left in the output directory by earlier builds are not listed. File and folder names are encoded to form valid URLs.

### Configuration

Enable in `project.cfg.js`:

```js
export default {
  static: {
    sourceDir: './src/static',
    outputDir: './dist',
  },
  sitemap: {
    enabled: true,
    baseUrl: 'https://example.com',
  },
};
```

Full options:

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `enabled` | `boolean` | `false` | Enable sitemap generation |
| `baseUrl` | `string` | `''` | **Required.** Site origin for absolute URLs |
| `exclude` | `string[]` | `[]` | URL path substrings to exclude |
| `changefreq` | `string` | `''` | Default change frequency for all entries |
| `priority` | `string` | `''` | Default priority for all entries |
| `filename` | `string` | `'sitemap.xml'` | Output filename |

Shorthand: `sitemap: true` enables with defaults (you still need `baseUrl` set separately, or it will warn and skip).

### Path Normalization

Output paths are normalized for clean URLs:

```
dist/index.html         → https://example.com/
dist/about/index.html   → https://example.com/about/
dist/404.html           → https://example.com/404.html
```

### Exclusions

Paths are filtered by substring matching against the normalized URL path:

```js
sitemap: {
  enabled: true,
  baseUrl: 'https://example.com',
  exclude: ['/admin/', '/internal/'],
},
```

### `lastmod`

Each `<url>` entry includes a `<lastmod>` date derived from the output file's modification time.
