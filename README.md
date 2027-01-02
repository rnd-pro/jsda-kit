[![npm version](https://img.shields.io/npm/v/jsda-kit)](https://www.npmjs.com/package/jsda-kit)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.15-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![ESM](https://img.shields.io/badge/ESM-only-F7DF1E?logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules)

# JSDA-Kit

<img src="https://rnd-pro.com/svg/jsda/index.svg" width="200" alt="JSDA">

**Any file of your site can be a JS module that exports a string.**

`index.html.js` becomes `index.html`, `index.css.js` becomes `index.css`, and the same works for SVG, Markdown, feeds and any other text. We call this JSDA, JavaScript Driven Assets. JSDA-Kit builds such modules into a static site or serves them on request, and renders [Symbiote.js](https://github.com/symbiotejs/symbiote.js) components on the server.

## From modules to a page

Here is a page with product cards. First, the template of a card. It is a module that exports a string:

```js
// src/product-card/template.js
import { html } from '@symbiotejs/symbiote/core/html.js';

export default html`
  <h2 ${{textContent: '@name'}}></h2>
  <data ${{textContent: '@price'}}></data>
  <button ${{onclick: 'addToCart'}}>Add to cart</button>
`;
```

The component adds only behavior:

```js
// src/product-card/logic.js
import Symbiote from '@symbiotejs/symbiote';
import template from './template.js';

class ProductCard extends Symbiote {
  isoMode = true;

  addToCart() {
    console.log('Added:', this.$['@name']);
  }
}

ProductCard.template = template;
ProductCard.reg('product-card');
```

The page is a module too, with ordinary imports and loops:

```js
// src/static/index.html.js
import products from '../products.js';

export const ssrImports = [
  './src/product-card/logic.js',
];

let cards = products.map((item) => /*html*/ `
  <product-card name="${item.name}" price="${item.price}"></product-card>
`);

export default /*html*/ `
<!DOCTYPE html>
<html>
<head>
  <title>Products</title>
</head>
<body>
  <h1>Products</h1>
  ${cards.join('')}
  <script type="module" src="./index.js"></script>
</body>
</html>
`;
```

This is a card in the built `dist/index.html`:

```html
<product-card name="Mechanical Keyboard" price="129.00">
  <h2 bind="textContent:@name;">Mechanical Keyboard</h2>
  <data bind="textContent:@price;">129.00</data>
  <button bind="onclick:addToCart;">Add to cart</button>
</product-card>
```

It is the template with the values filled in. The template refers to data and handlers by name, and the names stay in the HTML. So the component in the browser finds this markup and connects to it. It does not render the card a second time.

The build, the server and the browser import the same template file. The idea behind it is explained in [RAT + JSDA](https://rnd-pro.com/pulse/rat-plus-jsda/).

## Quick start

### With the project template

Run in an empty folder:

```bash
npx jsda-kit scaffold
npm install
npx jsda serve
```

You get a working site with static pages, server routes and components. This is its [live demo](https://rnd-pro.github.io/jsda-template/).

### From scratch

```bash
npm init -y
npm pkg set type=module
npm install jsda-kit @symbiotejs/symbiote
```

Add the three files from the example above, and three small ones:

```js
// src/products.js
export default [
  {
    name: 'Mechanical Keyboard',
    price: '129.00',
  },
  {
    name: 'Trackball',
    price: '89.00',
  },
];
```

```js
// src/static/index.js
import '../product-card/logic.js';
```

```js
// project.cfg.js
export default {
  ssr: {
    enabled: true,
  },
};
```

Then start the preview, which rebuilds the site after every change:

```bash
npx jsda ssg
```

`npx jsda build` makes the final version. The `dist` folder is ready for any static hosting.

## One source, many files

The same data as Markdown, for AI agents and for people who prefer plain text:

```js
// src/static/index.md.js
import products from '../products.js';

let rows = products.map((item) => `- ${item.name}: $${item.price}`);

export default `# Products

${rows.join('\n')}
`;
```

A module can also export a function, sync or async, and use top-level `await` to load data. Styles, SVG, feeds, `llms.txt` and [PDF documents](./docs/ssg.md#pdf-generation) are made in the same way.

## Components inside Markdown

A component is an HTML tag, and Markdown accepts HTML. So a card can stand in an ordinary `.md` file:

```md
# How to choose a keyboard

Start with the **switches**, then look at the layout.

<product-card name="Mechanical Keyboard" price="129.00">
</product-card>
```

The page converts the text, and the card is rendered together with the other components:

```js
import { md } from 'jsda-kit/node/md.js';

export const ssrImports = [
  './src/product-card/logic.js',
];

export default /*html*/ `
<!DOCTYPE html>
<html>
<body>
  ${await md('./src/article.md')}
  <script type="module" src="./index.js"></script>
</body>
</html>
`;
```

Keep the closing tag on its own line, so that Markdown treats the card as a block.

## What is inside

- [Static sites](./docs/ssg.md). Folders of the source become folders of the site. With a watcher, live reload, sitemap, PDF, copying of ready files and parallel builds.
- [Server](./docs/server.md). Routes are an object that maps addresses to modules. Add data to a page, choose a route by language or any other rule, or answer with your own `Response`. Responses are cached in memory by default.
- [Server rendering of components](./docs/ssr.md), for the whole site, for one page or from your own code. Works with and without Shadow DOM, and with a nonce for a strict Content Security Policy.
- Bundling with esbuild and minification of JS, CSS, HTML and SVG, including the templates inside the scripts.
- [Import maps](./docs/import-maps.md) for loading packages from a CDN, with the versions from your `package.json`.
- [Helpers](./docs/browser-utilities.md) for Markdown with code highlighting, data in templates, hashes and IndexedDB.
- [One configuration file](./docs/configuration.md). All settings have defaults, so change only what you need.

You choose the rendering for each component: only on the server, only in the browser, or both, with `isoMode`. All of them can share a page.

## Compared with Next.js

- **Components.** A Next.js component works in React. A custom element works in a static page, in Markdown, in React, in Vue or in a Django template.
- **Source files.** JSX has to be compiled before it runs. JSDA modules and Symbiote.js templates are standard JavaScript, and Node.js and the browser run them as they are.
- **Hydration.** React runs every client component again in the browser to attach its handlers. Symbiote.js finds the names in the ready HTML and connects to them.
- **Rendering.** In Next.js, `'use client'` marks a border between server and client modules. Here you choose for each component, and the files stay the same.
- **Other files.** Next.js has a separate convention for a sitemap, for `robots.txt` and for a route handler. Here each of them is a module that exports a string.
- **Script size.** The product page above loads 9 KB of scripts, gzipped, with Symbiote.js inside. The same page in Next.js loads 137 KB.
- **Install size.** `node_modules` for this page takes 42 MB. In Next.js it takes 329 MB.
- **CI efficiency.** A clean install for this page downloads 9.6 MB and takes 0.6 s, and the first build takes 0.8 s. In Next.js it is 93 MB, 2.3 s and 1.8 s.

The sizes and times were measured on 1 January 2027 with JSDA-Kit 1.11.1 and Next.js 16.5.3, on an Apple M4 Pro with an empty npm cache. You can [repeat the test](./docs/nextjs-comparison.md).

## The same page in Nuxt, SvelteKit and Astro

| | **JSDA-Kit** | **Next.js** | **Nuxt** | **SvelteKit** | **Astro** |
|---|---|---|---|---|---|
| **Source files** | Plain JS | JSX, compiled | `.vue`, compiled | `.svelte`, compiled | `.astro`, compiled |
| **Scripts** | 9 KB | 137 KB | 42 KB | 35 KB | 68 KB with React |
| **Install size** | 42 MB | 329 MB | 174 MB | 44 MB | 144 MB |
| **Download** | 9.6 MB | 93 MB | 52 MB | 17 MB | 49 MB |
| **Clean install** | 0.6 s | 2.3 s | 1.8 s | 0.7 s | 1.3 s |
| **First build** | 0.8 s | 1.8 s | 2.9 s | 1.5 s | 1.9 s |

Measured on 1 January 2027 on an Apple M4 Pro with an empty npm cache. Scripts are gzipped. With a plain script instead of a component, JSDA-Kit and Astro both need only 0.1 KB. The sizes and times of Astro are without React. The [code and commands](./docs/nextjs-comparison.md) of all five projects are in the docs.

## Content for AI agents

Models read and write HTML and Markdown well, and JSDA modules produce both. The names in the markup, such as `<product-card>` and `onclick:addToCart`, tell an agent what an object is and what can be done with it. The same pipeline can prepare `llms.txt`, prompts, JSONL records and other content for RAG. See [Content for AI Agents and RAG](./docs/ai-content.md).

### Agent skill

Install the [JSDA-Kit skill](./SKILL.md) in your project directory to help your coding agent with JSDA modules, configuration, static builds and the server:

```bash
npx skills add rnd-pro/jsda-kit --skill jsda-kit
```

The [skills CLI](https://skills.sh/docs/cli) lets you choose your coding agent. Add `--global` to install the skill for all projects.

## CLI

```
jsda <command> [options]

  serve               Start the server for dynamic pages
  build               Build static files
  build-pdf           Build static files and PDFs
  ssg                 Rebuild static files on changes and preview them
  ssg-pdf             The same, with PDFs
  scaffold            Create a project from the template

  --port <number>     Server port, 3000 by default
  --output <folder>   Output folder, ./dist by default
  --verbose           List every file of a large build
  -h, --help          Show this help
  -v, --version       Show the version number
```

## Learn more

- [Documentation](./docs/README.md)
- [Getting started](./docs/getting-started.md)
- [API reference](./docs/api-reference.md)
- [Symbiote.js](https://github.com/symbiotejs/symbiote.js): the component library used here
- [JSDA project template](https://github.com/rnd-pro/jsda-template)
- [JSDA manifest](https://github.com/rnd-pro/jsda): the concept and its conventions
- [Introduction to the JSDA stack](https://dev.to/foxeyes/jsda-kit-a-revolutionary-simple-approach-to-build-modern-web-1dip)
- [Cloud Images Toolkit](https://github.com/rnd-pro/cloud-images-toolkit): a separate tool for images on a CDN

Questions and ideas are welcome in [Symbiote.js Discussions](https://github.com/symbiotejs/symbiote.js/discussions).

---

MIT © [RND-PRO.com](https://rnd-pro.com)
