# Comparison with Next.js, Nuxt, SvelteKit and Astro

The same static page in five frameworks: a heading and two product cards. Each card has a button that works in the browser. Every project contains only the packages that the page needs.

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
