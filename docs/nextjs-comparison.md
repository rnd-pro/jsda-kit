# Comparison with Next.js, Nuxt, SvelteKit and Astro

The same static page in five frameworks: a heading and two product cards. Each card has a button that works in the browser. Every project contains only the packages that the page needs.

For JSDA-Kit and Next.js there is also a [test with 1,000 pages](#1000-pages).

Results from 1 January 2027:

| | JSDA-Kit | Next.js | Nuxt | SvelteKit | Astro |
|---|---|---|---|---|---|
| Scripts with an interactive component, gzipped | 9 KB | 137 KB | 42 KB | 35 KB | 68 KB with React |
| Scripts with a plain script, gzipped | 0.1 KB | - | - | - | 0.1 KB |
| Size of `node_modules` | 42 MB | 329 MB | 174 MB | 44 MB | 144 MB |
| Download for a clean install | 9.6 MB | 93 MB | 52 MB | 17 MB | 49 MB |
| Clean install | 0.6 s | 2.3 s | 1.8 s | 0.7 s | 1.3 s |
| First build after a clean install | 0.8 s | 1.8 s | 2.9 s | 1.5 s | 1.9 s |

Only JSDA-Kit and Astro were tested with a plain script. The sizes and times of Astro are without React, and those of JSDA-Kit are with Symbiote.js.

Versions: JSDA-Kit 1.11.1 with Symbiote.js 3.13.2, Next.js 16.5.3 with React 19.3.1, Nuxt 4.7.1 with Vue 3.5.49, SvelteKit 3.7.1 with Svelte 5.64.0, Astro 7.5.8, Node.js 26.10 and npm 12.2 on macOS (Apple M4 Pro). On other systems the size of `node_modules` is a little different, because some packages include programs for the current system.

## JSDA-Kit

Create the project from the [README](../README.md#from-scratch) and build it:

```bash
npm install jsda-kit@1.11.1 @symbiotejs/symbiote@3.13.2
npx jsda build
```

The page loads one script, `dist/index.js`. This is its gzipped size in bytes:

```bash
gzip -c dist/index.js | wc -c
```

The same page works with a plain script too. Then it is one file, without a component and a config:

```js
// src/static/index.html.js
let products = [
  {
    name: 'Mechanical Keyboard',
    price: '129.00',
  },
  {
    name: 'Trackball',
    price: '89.00',
  },
];

let cards = products.map(({ name, price }) => /*html*/ `
  <div>
    <h2>${name}</h2>
    <data>${price}</data>
    <button data-name="${name}">Add to cart</button>
  </div>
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
  <script type="module">
    for (let button of document.querySelectorAll('button')) {
      button.addEventListener('click', () => {
        console.log('Added:', button.dataset.name);
      });
    }
  </script>
</body>
</html>
`;
```

## Next.js

Create these files in an empty folder:

```jsx
// app/layout.jsx
export const metadata = {
  title: 'Products',
};

export default function Layout({ children }) {
  return (
    <html>
      <body>{children}</body>
    </html>
  );
}
```

```jsx
// app/page.jsx
import ProductCard from './product-card';

let products = [
  {
    name: 'Mechanical Keyboard',
    price: '129.00',
  },
  {
    name: 'Trackball',
    price: '89.00',
  },
];

export default function Page() {
  return (
    <>
      <h1>Products</h1>
      {products.map((item) => (
        <ProductCard key={item.name} name={item.name} price={item.price} />
      ))}
    </>
  );
}
```

```jsx
// app/product-card.jsx
'use client';

export default function ProductCard({ name, price }) {
  return (
    <div>
      <h2>{name}</h2>
      <data>{price}</data>
      <button onClick={() => console.log('Added:', name)}>Add to cart</button>
    </div>
  );
}
```

```bash
npm init -y
npm pkg set type=module
npm install next@16.5.3 react@19.3.1 react-dom@19.3.1
npx next build
```

This command adds up the gzipped sizes of the scripts in the built page. It skips the script for old browsers, which modern browsers do not load:

```bash
grep -oE '<script[^>]+>' .next/server/app/index.html | grep -vi nomodule \
  | grep -oE 'static/[^"?]+\.js' | sort -u \
  | while read -r file; do gzip -c ".next/$file" | wc -c; done \
  | awk '{ size += $1 } END { print NR " files, " size " bytes" }'
```

You can also run `npx next start`, open the page and look at the scripts in the network panel of the browser.

## Nuxt

```js
// nuxt.config.js
export default defineNuxtConfig({
  compatibilityDate: '2027-01-01',
});
```

```vue
<!-- app/app.vue -->
<script setup>
useHead({
  title: 'Products',
});

let products = [
  {
    name: 'Mechanical Keyboard',
    price: '129.00',
  },
  {
    name: 'Trackball',
    price: '89.00',
  },
];
</script>

<template>
  <h1>Products</h1>
  <ProductCard v-for="item in products" :key="item.name" :name="item.name" :price="item.price" />
</template>
```

```vue
<!-- app/components/ProductCard.vue -->
<script setup>
let props = defineProps(['name', 'price']);

function addToCart() {
  console.log('Added:', props.name);
}
</script>

<template>
  <div>
    <h2>{{ name }}</h2>
    <data>{{ price }}</data>
    <button @click="addToCart">Add to cart</button>
  </div>
</template>
```

```bash
npm init -y
npm pkg set type=module
npm install nuxt@4.7.1 vue@3.5.49 vue-router@5.7.7
npx nuxt generate
```

The page is in `.output/public`.

## SvelteKit

```js
// vite.config.js
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';

export default {
  plugins: [
    sveltekit({
      adapter: adapter(),
    }),
  ],
};
```

```html
<!-- src/app.html -->
<!doctype html>
<html>
  <head>
    %sveltekit.head%
  </head>
  <body>
    <div>%sveltekit.body%</div>
  </body>
</html>
```

```js
// src/routes/+page.js
export const prerender = true;
```

```svelte
<!-- src/routes/+page.svelte -->
<script>
  import ProductCard from './ProductCard.svelte';

  let products = [
    {
      name: 'Mechanical Keyboard',
      price: '129.00',
    },
    {
      name: 'Trackball',
      price: '89.00',
    },
  ];
</script>

<svelte:head>
  <title>Products</title>
</svelte:head>

<h1>Products</h1>
{#each products as item (item.name)}
  <ProductCard name={item.name} price={item.price} />
{/each}
```

```svelte
<!-- src/routes/ProductCard.svelte -->
<script>
  let { name, price } = $props();

  function addToCart() {
    console.log('Added:', name);
  }
</script>

<div>
  <h2>{name}</h2>
  <data>{price}</data>
  <button onclick={addToCart}>Add to cart</button>
</div>
```

```bash
npm init -y
npm pkg set type=module
npm install @sveltejs/kit@3.7.1 @sveltejs/adapter-static@4.0.3 @sveltejs/vite-plugin-svelte@7.4.0 svelte@5.64.0 vite@8.4.6
npx vite build
```

The page is in `build`.

## Astro

`src/pages/index.astro`:

```astro
---
import ProductCard from '../components/ProductCard.astro';

let products = [
  {
    name: 'Mechanical Keyboard',
    price: '129.00',
  },
  {
    name: 'Trackball',
    price: '89.00',
  },
];
---
<!doctype html>
<html>
  <head>
    <title>Products</title>
  </head>
  <body>
    <h1>Products</h1>
    {products.map((item) => (
      <ProductCard name={item.name} price={item.price} />
    ))}
  </body>
</html>
```

`src/components/ProductCard.astro`:

```astro
---
let { name, price } = Astro.props;
---
<div>
  <h2>{name}</h2>
  <data>{price}</data>
  <button data-name={name}>Add to cart</button>
</div>

<script>
  for (let button of document.querySelectorAll('button')) {
    button.addEventListener('click', () => {
      console.log('Added:', button.dataset.name);
    });
  }
</script>
```

```bash
npm init -y
npm pkg set type=module
npm install astro@7.5.8
npx astro build
```

The page is in `dist`. The script of the button is a plain script without a component, and Astro puts it into the HTML.

For components with state in the browser, Astro connects UI frameworks. This is the page with a React component: take `product-card.jsx` from the Next.js project without `'use client'`, save it as `src/components/ProductCard.jsx`, import it in `index.astro` and add `client:load` to the tag:

```js
// astro.config.mjs
import react from '@astrojs/react';

export default {
  integrations: [
    react(),
  ],
};
```

```bash
npm install @astrojs/react@7.1.13 react@19.3.1 react-dom@19.3.1
npx astro build
```

## Scripts of the page

The results are the sum of the script files that Chromium loads for the page, each compressed with gzip. For Nuxt, SvelteKit and Astro with React, run this in the folder of the built page. It counts the files named in the HTML:

```bash
grep -owE '[^"=> (]+\.js' index.html | sort -u \
  | while read -r file; do gzip -c "./$file" | wc -c; done \
  | awk '{ size += $1 } END { print NR " files, " size " bytes" }'
```

## Size of node_modules

Run this in each project to get the size of all files in bytes:

```bash
find node_modules -type f -exec cat {} + | wc -c
```

## Install and build in CI

A CI server usually starts without `node_modules` and without the output of the previous build. Run these commands in each project, after the steps above have created `package-lock.json`.

Install the packages with an empty npm cache:

```bash
export CI=true
export npm_config_cache="$(mktemp -d)"
rm -rf node_modules
time npm ci --no-audit --no-fund
```

The cache now contains only the downloaded packages. This is their size in bytes:

```bash
find "$npm_config_cache/_cacache/content-v2" -type f -exec cat {} + | wc -c
```

Build the JSDA-Kit project:

```bash
rm -rf dist
time npx jsda build
```

Build the other projects:

```bash
# Next.js
rm -rf .next
time npx next build

# Nuxt
rm -rf .nuxt .output
time npx nuxt generate

# SvelteKit
rm -rf .svelte-kit build
time npx vite build

# Astro
rm -rf .astro dist
time npx astro build
```

The times above are medians of at least five runs, each with a new install and the first build after it. Later builds on the same machine are faster. The times depend on the computer and the connection, so compare the projects on the same machine.

## 1,000 pages

The same test for a bigger site. Every page has a heading and two product cards, and there are 1,000 of them. The table adds up the clean install and the first build:

| | JSDA-Kit | Next.js |
|---|---|---|
| One page, time | 1.4 s | 4.1 s |
| One page, CPU time | 1.4 s | 7.4 s |
| 1,000 pages, time | 1.6 s | 4.9 s |
| 1,000 pages, CPU time | 1.9 s | 13.1 s |
| 1,000 pages, size of the built site | 0.6 MB | 14.3 MB |

CPU time is the work of all processor cores together: `user` plus `sys` in the output of `time`. A computer with many cores hides a part of this work, and a small CI server does not.

Both projects get the same list of products. Save it as `src/products.js` in the JSDA-Kit project and as `app/products.js` in the Next.js project:

```js
export default Array.from({ length: 1000 }, (_, idx) => ({
  name: `Product ${idx + 1}`,
  price: `${idx + 10}.00`,
}));
```

### JSDA-Kit, 1,000 pages

Start with the JSDA-Kit project above. Delete `index.html.js` and `index.md.js` from `src/static`, and keep `index.js`. All pages share one function:

```js
// src/page.js
import products from './products.js';

export default (idx) => {
  let cards = [
    products[idx],
    products[(idx + 1) % products.length],
  ].map((item) => /*html*/ `
    <product-card name="${item.name}" price="${item.price}"></product-card>
  `);

  return /*html*/ `
<!DOCTYPE html>
<html>
<head>
  <title>${products[idx].name}</title>
</head>
<body>
  <h1>${products[idx].name}</h1>
  ${cards.join('')}
  <script type="module" src="../../index.js"></script>
</body>
</html>
`;
};
```

In JSDA-Kit one file is one page, so this script creates 1,000 small files:

```js
// create-pages.js
import fs from 'node:fs';
import products from './src/products.js';

products.forEach((_, idx) => {
  let folder = `./src/static/products/${idx}`;
  fs.mkdirSync(folder, {
    recursive: true,
  });
  fs.writeFileSync(`${folder}/index.html.js`, `import page from '../../../page.js';

export const ssrImports = [
  './src/product-card/logic.js',
];

export default page(${idx});
`);
});
```

```bash
node create-pages.js
npx jsda build
```

The pages are in `dist/products`.

### Next.js, 1,000 pages

Start with the Next.js project above and delete `app/page.jsx`. All pages come from one dynamic route:

```jsx
// app/products/[id]/page.jsx
import ProductCard from '../../product-card';
import products from '../../products';

export const dynamicParams = false;

export function generateStaticParams() {
  return products.map((_, idx) => ({
    id: String(idx),
  }));
}

export async function generateMetadata({ params }) {
  let { id } = await params;
  return {
    title: products[id].name,
  };
}

export default async function Page({ params }) {
  let idx = Number((await params).id);
  let items = [
    products[idx],
    products[(idx + 1) % products.length],
  ];
  return (
    <>
      <h1>{products[idx].name}</h1>
      {items.map((item) => (
        <ProductCard key={item.name} name={item.name} price={item.price} />
      ))}
    </>
  );
}
```

```js
// next.config.js
export default {
  output: 'export',
};
```

```bash
npx next build
```

The pages are in `out/products`.

### Measure

Use the commands from [Install and build in CI](#install-and-build-in-ci). For Next.js, delete `out` together with `.next` before each build. This is the size of the built site in bytes, with `dist` for JSDA-Kit and `out` for Next.js:

```bash
find dist -type f -exec cat {} + | wc -c
```

These times are also medians of at least five runs, measured on 1 and 2 January 2027 on the same computer.
