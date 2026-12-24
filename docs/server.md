# JSDA Server

The built-in HTTP server for development and production.

## Starting

```bash
npx jsda serve
npx jsda serve --port=8080
```

## Network Access

The server accepts connections only from the same machine by default. To open it from other devices or from outside a container, set the host:

```js
export default {
  dynamic: {
    host: '0.0.0.0',
  },
};
```

## Routes

Routes are defined in a mapping module (default: `./src/dynamic/routes.js`):

```js
// src/dynamic/routes.js
export default {
  '/': './src/dynamic/home.html.js',
  '/about/': './src/dynamic/about.html.js',
  '/api/data/': './src/dynamic/api-data.js',
};
```

### Not Found Page

Define a `/404/` route to show your own page for unknown addresses:

```js
export default {
  '/': './src/dynamic/home.html.js',
  '/404/': './src/dynamic/404.html.js',
};
```

The page is sent with status 404, also when `getRouteFn` returns `/404/`. Missing files, such as scripts and images, get a short plain text response.

## Route Processing Pipeline

```
Request → Route Lookup → Import Module → applyData() → wcSsr() → htmlMin() → Response
```

1. **Route resolution** — `getRouteFn(url, headers)` can dynamically remap routes
2. **Data injection** — `getDataFn(route, url, headers)` provides data for template tokens
3. **SSR** — custom elements are rendered via Symbiote.js SSR
4. **Minification** — HTML is minified before response

## Function Exports

A route or JSDA module can default-export a string, or a function (sync or async) that returns a string. Functions are called on every request that is not served from the response cache:

```js
// src/dynamic/status.json.js
export default async () => JSON.stringify({
  time: new Date().toISOString(),
});
```

With `dynamic.cache.inMemory: false`, a module is re-imported only after its file changes. Top-level code runs once per file version, so put per-request logic inside the exported function. Edits to imported dependencies still need a server restart.

## Static File Serving

Files in `baseDir` (default: `./src/`) are served directly with proper MIME types. Requests for paths outside `baseDir`, dotfiles (except the `.well-known` folder), and folders return 404. Everything else in `baseDir` is public, so keep secrets outside it.

`GET` and `HEAD` are supported. Other methods return 405, unless [`getResponseFn`](#custom-responses) answers them.

JavaScript files named `index.js` are bundled by esbuild on-the-fly with tagged template minification.

## Custom Data Provider

```js
export default {
  dynamic: {
    getDataFn: async (route, url, headers) => {
      // Return data for template token injection
      return {
        title: 'My Page',
        user: headers['x-user'] || 'Guest',
      };
    },
  },
};
```

## Custom Route Resolution

```js
export default {
  dynamic: {
    getRouteFn: async (url, headers) => {
      // Return a different route key based on conditions
      if (headers['accept-language']?.startsWith('ru')) {
        return '/ru/';
      }
      return ''; // empty = use original route
    },
  },
};
```

## Custom Responses

`getResponseFn` answers a request itself, for example to save data, sign a visitor in or redirect. It gets a standard [`Request`](https://developer.mozilla.org/en-US/docs/Web/API/Request) and returns a [`Response`](https://developer.mozilla.org/en-US/docs/Web/API/Response), or nothing to continue with files and routes:

```js
export default {
  dynamic: {
    getResponseFn: async (request) => {
      let { pathname } = new URL(request.url);
      if (pathname !== '/api/notes/') {
        return;
      }
      if (request.method === 'PUT') {
        await saveNotes(await request.json());
        return new Response(null, {
          status: 204,
        });
      }
      return Response.json(await readNotes());
    },
  },
};
```

- It runs first for every request and method, so its responses are never cached.
- The server does not check who sends a request. Before changing data, check the visitor's login and compare the host of the `Origin` header with the host of `request.url`, so that other sites cannot send requests for the visitor.
- `request.url` always starts with `http://`, also behind an HTTPS proxy.
- A body larger than `maxBodySize` (1 MiB by default) gets 413, and the function is not called.

## Response Caching

In-memory caching is enabled by default:

```js
export default {
  dynamic: {
    cache: {
      inMemory: true,
      exclude: ['/api/'],
    },
  },
};
```

Cache is keyed by URL (including query parameters). Only successful responses are cached, so errors and missing files are retried on the next request.

Exclude every address whose content depends on the visitor, for example pages behind a login. `exclude` takes exact paths, not folders: `/api/` also covers `/api` and `/api/?page=2`, but not `/api/users/`.
