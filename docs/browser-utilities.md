# Browser Utilities

Isomorphic and browser-specific utilities available from `jsda-kit` and `jsda-kit/browser`.

## Isomorphic Utilities (`jsda-kit`)

In Node.js, including JSDA modules, import these helpers from `jsda-kit`. That entry also loads the Node.js minifiers, so in browser code import each helper from its own file:

```js
import { applyData } from 'jsda-kit/iso/applyData.js';
import { getHash } from 'jsda-kit/iso/getHash.js';
import { b64Src } from 'jsda-kit/iso/b64Src.js';
import { md2html } from 'jsda-kit/iso/md2html.js';
import { MIME_MAP } from 'jsda-kit/iso/MIME.js';
```

### `applyData(html, data, open?, close?)`

Replace template tokens in a string.

```js
import { applyData } from 'jsda-kit';

applyData('Hello, {[name]}!', { name: 'World' });
// → 'Hello, World!'

// Custom delimiters:
applyData('Hello, {{name}}!', { name: 'World' }, '{{', '}}');
```

### `getHash(str)`

Generate a SHA-1 hex hash of a string. In the browser it needs a secure page: HTTPS or `localhost`.

```js
import { getHash } from 'jsda-kit';

let hash = await getHash('my content');
```

### `b64Src(data, mimeType, encode?)`

Create a base64 data URI.

```js
import { b64Src } from 'jsda-kit';

let uri = b64Src(svgContent, 'image/svg+xml', true);
// → 'data:image/svg+xml;base64,...'
```

### `md2html(markdown)`

Convert Markdown to HTML with syntax highlighting and heading IDs. An ID contains the text of the heading in any alphabet, without markup; accented Latin letters are dropped. Repeated headings get a number: `setup`, `setup-1`.

```js
import { md2html } from 'jsda-kit';

let html = await md2html('# Hello\n\n```js\nlet x = 1;\n```');
```

### `MIME_MAP`

Map of file extensions to MIME types.

```js
import { MIME_MAP } from 'jsda-kit';

MIME_MAP.html  // → 'text/html'
MIME_MAP.js    // → 'text/javascript'
```

## Browser Utilities (`jsda-kit/browser`)

### `IDB`: IndexedDB Wrapper

Simple key-value store using IndexedDB. `IDB.open(dbName?, storeName?)` returns the same store object for the same names.

```js
import { IDB } from 'jsda-kit/browser';

let db = IDB.open('my-app');
let subscription = db.subscribe('key', (value) => {
  console.log(value);
});

await db.write('key', { data: 'value' });
let value = await db.read('key'); // null when there is no such key
let all = await db.getAll();
await db.delete('key');

subscription.remove();
```

Subscribers are also called when another tab of the same site changes the key.

### `b64Src(url, mimeType)`

Load a file and return it as a base64 data URI. The helper with the same name in `jsda-kit` converts a string instead.

```js
import { b64Src } from 'jsda-kit/browser';

let uri = await b64Src('/logo.png', 'image/png');
```
