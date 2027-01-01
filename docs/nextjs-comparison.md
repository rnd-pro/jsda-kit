# Comparison with Next.js

The same page, built with JSDA-Kit and with Next.js: a heading and two product cards. Each card has a button that works in the browser.

Results from 1 January 2027:

- **Scripts that the page loads, gzipped:** JSDA-Kit 9 KB in 1 file, Next.js 137 KB in 6 files.
- **Size of `node_modules`:** JSDA-Kit 42 MB, Next.js 329 MB.
- **Download for a clean install:** JSDA-Kit 9.6 MB, Next.js 93 MB.
- **Clean install:** JSDA-Kit 0.6 s, Next.js 2.3 s.
- **First build after a clean install:** JSDA-Kit 0.8 s, Next.js 1.8 s.

Versions: JSDA-Kit 1.11.1 with Symbiote.js 3.13.2, Next.js 16.5.3 with React 19.3.1, Node.js 26.10 and npm 12.2 on macOS (Apple M4 Pro). Both projects contain only the packages that the page needs. On other systems the size of `node_modules` is a little different, because some packages include programs for the current system.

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

## Size of node_modules

Run this in both projects to get the size of all files in bytes:

```bash
find node_modules -type f -exec cat {} + | wc -c
```

## Install and build in CI

A CI server usually starts without `node_modules` and without the output of the previous build. Run these commands in both projects, after the steps above have created `package-lock.json`.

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

Build the Next.js project:

```bash
rm -rf .next
time npx next build
```

The times above are medians of five runs, each with a new install and the first build after it. Later builds on the same machine are faster: 0.3 s and 1 s. The times depend on the computer and the connection, so compare both projects on the same machine.
